import {
  BaseError,
  ExecutionRevertedError,
  encodeFunctionData,
  erc20Abi,
  formatEther,
  formatUnits,
  getAddress,
  isAddress,
  type Address,
  type PublicClient,
} from "viem";
import { normalize } from "viem/ens";
import { CHAINS, getClient, type ChainInfo, type ChainKey } from "./chains";
import { depositAddress } from "./config";
import { MODELS, POLICY, PRICES_AS_OF, PROMPT_SHAPE, activeModel, cutFor, usdPerPrompt, type ModelId } from "./policy";
import { ETH_PRICE_KEY, getPrices, type Price } from "./prices";
import { getListedTokens, type ListedToken } from "./tokenlist";
import { quoteSale } from "./uniswap";

const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
/** Used as the transfer target in fee estimates until Lint's own deposit address is configured. */
const PLACEHOLDER_TARGET: Address = "0x000000000000000000000000000000000000dEaD";
const GAS_PRICE_ORACLE: Address = "0x420000000000000000000000000000000000000F";
const gasPriceOracleAbi = [
  {
    type: "function",
    name: "getL1FeeUpperBound",
    stateMutability: "view",
    inputs: [{ name: "_unsignedTxSize", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

/** Unsigned RLP-encoded sizes of a plain ETH send and an ERC-20 transfer, rounded up. */
const TX_BYTES = { native: 120n, token: 190n };
const NATIVE_TRANSFER_GAS = 21_000n;
const TOKEN_TRANSFER_GAS_FALLBACK = 65_000n;

export type Verdict = "accept" | "stuck" | "no_buyer" | "fees_eat_it" | "crumb" | "no_price" | "in_use";

export interface ScanItem {
  chain: ChainKey;
  chainName: string;
  kind: "native" | "token";
  symbol: string;
  name: string;
  token: Address | null;
  logoURI: string | null;
  amount: string;
  /** Balance in base units. */
  raw: string;
  decimals: number;
  usd: number | null;
  sendCostUsd: number | null;
  /** What Uniswap would pay for it in USDC, when quoted. */
  saleUsd: number | null;
  /** Uniswap's price impact for selling it, in percent. */
  priceImpact: number | null;
  /** Whether the credit comes from a Uniswap quote or the market reference price. */
  pricedBy: "uniswap" | "reference" | null;
  /** Estimated fee in wei to send this item to Lint. */
  feeWei: string | null;
  /** For accepted items: exactly how much to send, in base units. ETH keeps a reserve for fees. */
  sendRaw: string | null;
  /** A crumb too small to credit but cheap enough to move into the offering box for students. */
  offerable: boolean;
  /** True when the fee is an estimate (always, until the deposit address is configured). */
  costEstimated: boolean;
  verdict: Verdict;
  reason: string;
  creditUsd: number;
  prompts: number;
}

export interface ChainStatus {
  key: ChainKey;
  name: string;
  ok: boolean;
  error?: string;
  /** Listed tokens whose balance could not be read, even after a retry. */
  unreadTokens?: number;
}

export interface ScanResult {
  address: Address;
  ensName: string | null;
  /** Where leftovers are sent. Null until Lint's wallet is configured. */
  depositAddress: Address | null;
  scannedAt: string;
  chains: ChainStatus[];
  items: ScanItem[];
  summary: {
    found: number;
    accepted: number;
    creditUsd: number;
    prompts: number;
    /** Crumbs that can go in the offering box, and what they are worth together. */
    offerable: number;
    offerableUsd: number;
    byVerdict: Record<Verdict, number>;
  };
  assumptions: {
    model: ModelId;
    modelLabel: string;
    usdPerPrompt: number;
    promptShape: typeof PROMPT_SHAPE;
    modelPricesAsOf: string;
    ethUsd: number;
    depositAddressConfigured: boolean;
    tokenUniverse: string;
    policy: typeof POLICY;
  };
}

interface Holding {
  info: ChainInfo;
  kind: "native" | "token";
  token: ListedToken | null;
  symbol: string;
  name: string;
  decimals: number;
  raw: bigint;
  priceKey: string;
}

interface ChainRead {
  info: ChainInfo;
  client: PublicClient;
  nativeWei: bigint;
  gasPrice: bigint;
  holdings: Holding[];
  unreadTokens: number;
  /** L1 data fee in wei for an ETH send and a token transfer, on OP-stack chains only. */
  l1Fee: { native: bigint; token: bigint } | null;
}

/**
 * Reads balanceOf for many tokens. When a batch times out, viem marks every call in it as
 * failed, which would look like empty balances, so failed reads are retried once in small batches.
 */
async function readTokenBalances(client: PublicClient, tokens: ListedToken[], owner: Address): Promise<(bigint | null)[]> {
  const read = (list: ListedToken[], batchSize: number) =>
    client.multicall({
      contracts: list.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [owner] as const })),
      allowFailure: true,
      batchSize,
      multicallAddress: MULTICALL3,
    });

  const first = await read(tokens, 16_000);
  const out = first.map((r) => (r.status === "success" && typeof r.result === "bigint" ? r.result : null));
  const failed = out.flatMap((v, i) => (v === null ? [i] : []));
  if (failed.length === 0) return out;

  const retry = await read(failed.map((i) => tokens[i]), 2_000);
  retry.forEach((r, j) => {
    if (r.status === "success" && typeof r.result === "bigint") out[failed[j]] = r.result;
  });
  return out;
}

export class InputError extends Error {}

export async function resolveInput(input: string): Promise<{ address: Address; ensName: string | null }> {
  const trimmed = input.trim();
  const mainnet = getClient("ethereum");
  if (isAddress(trimmed)) {
    const address = getAddress(trimmed);
    const ensName = await mainnet.getEnsName({ address }).catch(() => null);
    return { address, ensName };
  }
  if (/^0x[0-9a-f]{40}$/i.test(trimmed)) {
    throw new InputError("That address's capitalisation doesn't match its checksum. Check it for a typo, or paste it in all lowercase.");
  }
  if (/^[^\s]+\.[a-z]+$/i.test(trimmed)) {
    let name: string;
    try {
      name = normalize(trimmed);
    } catch {
      throw new InputError(`"${trimmed}" is not a valid ENS name.`);
    }
    const address = await mainnet.getEnsAddress({ name });
    if (!address) throw new InputError(`${name} does not point to an address.`);
    return { address, ensName: name };
  }
  throw new InputError("Enter a wallet address (0x…) or an ENS name.");
}

async function readChain(info: ChainInfo, address: Address): Promise<ChainRead> {
  const client = getClient(info.key);
  const tokens = await getListedTokens(info.chain.id);
  const [nativeWei, gasPrice, balances] = await Promise.all([
    client.getBalance({ address }),
    client.getGasPrice(),
    readTokenBalances(client, tokens, address),
  ]);

  const holdings: Holding[] = [];
  if (nativeWei > 0n) {
    holdings.push({ info, kind: "native", token: null, symbol: "ETH", name: "Ether", decimals: 18, raw: nativeWei, priceKey: ETH_PRICE_KEY });
  }
  balances.forEach((raw, i) => {
    if (raw === null || raw === 0n) return;
    const token = tokens[i];
    holdings.push({
      info,
      kind: "token",
      token,
      symbol: token.symbol,
      name: token.name,
      decimals: token.decimals,
      raw,
      priceKey: `${info.llamaPrefix}:${token.address.toLowerCase()}`,
    });
  });
  const unreadTokens = balances.filter((b) => b === null).length;
  const l1Fee = info.opStack && holdings.length > 0 ? await readL1Fees(client) : null;
  return { info, client, nativeWei, gasPrice, holdings, unreadTokens, l1Fee };
}

/** What it costs, in wei, to send this holding to Lint, and whether a test transfer reverts. */
async function sendCost(read: ChainRead, from: Address, holding: Holding, target: Address): Promise<{ wei: bigint; reverts: boolean }> {
  const { client, info, gasPrice } = read;
  let gas: bigint;
  let reverts = false;

  if (holding.kind === "native") {
    // Arbitrum folds its L1 cost into the gas estimate, so ask the node; elsewhere a send is 21,000 gas.
    gas = info.key === "arbitrum"
      ? await client.estimateGas({ account: from, to: target, value: 0n }).catch(() => NATIVE_TRANSFER_GAS)
      : NATIVE_TRANSFER_GAS;
  } else {
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [target, holding.raw] });
    try {
      gas = await client.estimateGas({ account: from, to: holding.token!.address, data });
    } catch (err) {
      reverts = err instanceof BaseError && Boolean(err.walk((e) => e instanceof ExecutionRevertedError));
      gas = TOKEN_TRANSFER_GAS_FALLBACK;
    }
  }

  let wei = gas * gasPrice;
  if (read.l1Fee) wei += holding.kind === "native" ? read.l1Fee.native : read.l1Fee.token;
  return { wei, reverts };
}

/** OP-stack L1 data fee for our two transfer sizes. It depends only on size, so read it once per chain. */
async function readL1Fees(client: PublicClient): Promise<{ native: bigint; token: bigint }> {
  const read = (bytes: bigint) =>
    client.readContract({ address: GAS_PRICE_ORACLE, abi: gasPriceOracleAbi, functionName: "getL1FeeUpperBound", args: [bytes] });
  const [native, token] = await Promise.all([read(TX_BYTES.native), read(TX_BYTES.token)]);
  return { native, token };
}

/** Runs `fn` over `items` with at most `limit` in flight, so a big wallet doesn't flood the RPC. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Fee estimates run this many at a time per chain; free RPC plans cap requests per second. */
const JUDGE_CONCURRENCY = 4;

export function formatUsd(value: number): string {
  if (value <= 0) return "$0";
  if (value >= 0.01) return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${Number(value.toPrecision(1))}`;
}

function formatAmount(raw: bigint, decimals: number): string {
  const n = Number(formatUnits(raw, decimals));
  if (n === 0) return "0";
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return Number(n.toPrecision(6)).toString();
}

const VERDICT_ORDER: Verdict[] = ["accept", "stuck", "no_buyer", "fees_eat_it", "crumb", "no_price", "in_use"];

export async function scanWallet(input: string): Promise<ScanResult> {
  const { address, ensName } = await resolveInput(input);
  const target = depositAddress() ?? PLACEHOLDER_TARGET;
  const model = activeModel();
  const perPrompt = usdPerPrompt(model);

  const settled = await Promise.allSettled(CHAINS.map((info) => readChain(info, address)));
  const chains: ChainStatus[] = [];
  const reads: ChainRead[] = [];
  settled.forEach((s, i) => {
    const info = CHAINS[i];
    if (s.status === "fulfilled") {
      reads.push(s.value);
      chains.push({ key: info.key, name: info.name, ok: true, unreadTokens: s.value.unreadTokens });
    } else {
      const message = s.reason instanceof BaseError ? s.reason.shortMessage : String(s.reason?.message ?? s.reason);
      chains.push({ key: info.key, name: info.name, ok: false, error: message });
    }
  });

  const holdings = reads.flatMap((r) => r.holdings);
  const prices = await getPrices([ETH_PRICE_KEY, ...holdings.map((h) => h.priceKey)]);
  const ethPrice = prices.get(ETH_PRICE_KEY);
  if (!ethPrice) throw new Error("Could not get a reliable ETH price, so fees cannot be valued.");

  const items: ScanItem[] = [];
  for (const read of reads) {
    const chainItems = await mapLimit(read.holdings, JUDGE_CONCURRENCY, (h) =>
      judge(read, h, prices.get(h.priceKey.toLowerCase()), ethPrice, address, target, perPrompt),
    );
    settleNative(chainItems, perPrompt, ethPrice.usd);
    items.push(...chainItems);
  }

  items.sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || (b.usd ?? 0) - (a.usd ?? 0));

  const byVerdict = Object.fromEntries(VERDICT_ORDER.map((v) => [v, 0])) as Record<Verdict, number>;
  for (const item of items) byVerdict[item.verdict]++;
  const accepted = items.filter((i) => i.verdict === "accept");
  const creditUsd = accepted.reduce((sum, i) => sum + i.creditUsd, 0);
  const offerable = items.filter((i) => i.offerable);

  return {
    address,
    ensName,
    depositAddress: depositAddress(),
    scannedAt: new Date().toISOString(),
    chains,
    items,
    summary: {
      found: items.length - byVerdict.in_use,
      accepted: accepted.length,
      creditUsd,
      prompts: Math.floor(creditUsd / perPrompt),
      offerable: offerable.length,
      offerableUsd: offerable.reduce((sum, i) => sum + (i.usd ?? 0), 0),
      byVerdict,
    },
    assumptions: {
      model,
      modelLabel: MODELS[model].label,
      usdPerPrompt: perPrompt,
      promptShape: PROMPT_SHAPE,
      modelPricesAsOf: PRICES_AS_OF,
      ethUsd: ethPrice.usd,
      depositAddressConfigured: depositAddress() !== null,
      tokenUniverse: "ETH plus every token on Uniswap's default token list with a confident DefiLlama price",
      policy: POLICY,
    },
  };
}

async function judge(
  read: ChainRead,
  holding: Holding,
  price: Price | undefined,
  ethPrice: Price,
  from: Address,
  target: Address,
  perPrompt: number,
): Promise<ScanItem> {
  const { info } = read;
  const base = {
    chain: info.key,
    chainName: info.name,
    kind: holding.kind,
    symbol: holding.symbol,
    name: holding.name,
    token: holding.token?.address ?? null,
    logoURI: holding.token?.logoURI ?? null,
    amount: formatAmount(holding.raw, holding.decimals),
    raw: holding.raw.toString(),
    decimals: holding.decimals,
    sendCostUsd: null,
    feeWei: null,
    sendRaw: null,
    saleUsd: null,
    priceImpact: null,
    pricedBy: null,
    offerable: false,
    costEstimated: true,
    creditUsd: 0,
    prompts: 0,
  };

  if (!price) {
    return { ...base, usd: null, verdict: "no_price", reason: "No reliable market price, so Lint won't put a value on it." };
  }
  const usd = Number(formatUnits(holding.raw, holding.decimals)) * price.usd;
  if (usd >= POLICY.maxLeftoverUsd) {
    return { ...base, usd, verdict: "in_use", reason: `Worth ${formatUsd(usd)}: that looks like money you use, not a leftover.` };
  }
  if (usd < POLICY.minItemUsd) {
    // Too small to credit, but if it is cheap to move it can go in the offering box for students.
    // The fee is estimated from this chain's live gas price, without another request per crumb.
    if (holding.kind === "token" && usd >= POLICY.minOfferingUsd) {
      const feeWei = TOKEN_TRANSFER_GAS_FALLBACK * read.gasPrice + (read.l1Fee?.token ?? 0n);
      const feeUsd = Number(formatEther(feeWei)) * ethPrice.usd;
      if (feeUsd < POLICY.maxFeeShare * usd && read.nativeWei >= feeWei) {
        return {
          ...base,
          usd,
          sendCostUsd: feeUsd,
          feeWei: feeWei.toString(),
          sendRaw: holding.raw.toString(),
          offerable: true,
          verdict: "crumb",
          reason: `Worth ${formatUsd(usd)}: too small to credit, but cheap to move, so it can go in the offering box for students.`,
        };
      }
    }
    return { ...base, usd, verdict: "crumb", reason: `Worth ${formatUsd(usd)}: a crumb, too small to credit.` };
  }

  const cost = await sendCost(read, from, holding, target);
  const sendCostUsd = Number(formatEther(cost.wei)) * ethPrice.usd;
  const withCost = { ...base, usd, sendCostUsd, feeWei: cost.wei.toString() };

  if (cost.reverts) {
    return { ...withCost, verdict: "stuck", reason: "A test transfer of this token fails, so it can't be moved." };
  }
  if (holding.kind === "token" && read.nativeWei < cost.wei) {
    return {
      ...withCost,
      verdict: "stuck",
      reason: `Stuck: there's no ETH on ${info.name} to pay the ${formatUsd(sendCostUsd)} fee to move it.`,
    };
  }
  if (sendCostUsd > POLICY.maxFeeShare * usd) {
    return {
      ...withCost,
      verdict: "fees_eat_it",
      reason: `Not worth moving: the fee is ${formatUsd(sendCostUsd)} of its ${formatUsd(usd)}.`,
    };
  }

  const cut = cutFor(holding.symbol);
  const pct = Math.round(cut * 100);

  if (holding.kind === "token") {
    // Lint will have to sell this on Uniswap, so Uniswap's quote decides what it is worth.
    const quote = await quoteSale(info.key, holding.token!.address, holding.raw, target);
    if (quote.kind === "no_route") {
      return { ...withCost, verdict: "no_buyer", reason: "Uniswap has no route to sell it, so Lint can't take it." };
    }
    if (quote.kind === "quote") {
      const withQuote = { ...withCost, saleUsd: quote.outUsd, priceImpact: quote.priceImpact, pricedBy: "uniswap" as const };
      if (quote.priceImpact > POLICY.maxPriceImpactPct) {
        return {
          ...withQuote,
          verdict: "no_buyer",
          reason: `Selling it on Uniswap would move the price ${quote.priceImpact}%. The market is too thin for Lint.`,
        };
      }
      const saleUsd = quote.outUsd - quote.gasFeeUsd;
      if (saleUsd < POLICY.minItemUsd) {
        return { ...withQuote, verdict: "crumb", reason: `After Uniswap's swap fee it sells for ${formatUsd(Math.max(saleUsd, 0))}, a crumb.` };
      }
      const creditUsd = saleUsd * (1 - cut);
      const prompts = Math.floor(creditUsd / perPrompt);
      return {
        ...withQuote,
        verdict: "accept",
        sendRaw: holding.raw.toString(),
        creditUsd,
        prompts,
        reason: `Uniswap pays ${formatUsd(quote.outUsd)} for it. Lint credits ${formatUsd(creditUsd)} after the swap fee and its ${pct}% cut, about ${prompts.toLocaleString("en-US")} prompts.`,
      };
    }
    // Uniswap could not answer right now: fall back to the reference price and say so.
  }

  const creditUsd = usd * (1 - cut);
  const prompts = Math.floor(creditUsd / perPrompt);
  const priced = holding.kind === "token" ? " (Uniswap quote unavailable, priced at the market reference)" : "";
  return {
    ...withCost,
    pricedBy: "reference" as const,
    verdict: "accept",
    sendRaw: holding.kind === "token" ? holding.raw.toString() : null, // ETH is settled per chain below
    creditUsd,
    prompts,
    reason: `Lint takes it: ${formatUsd(creditUsd)} after its ${pct}% cut, about ${prompts.toLocaleString("en-US")} prompts${priced}.`,
  };
}

/** Gas prices can move between the scan and the send, so ETH keeps twice the estimated fees. */
const FEE_RESERVE_MULTIPLIER = 2n;

/**
 * ETH on a chain is sent last and must also pay for that chain's token transfers. Decide how
 * much ETH to send after keeping a reserve for every fee, and credit only that.
 */
function settleNative(chainItems: ScanItem[], perPrompt: number, ethUsd: number) {
  const native = chainItems.find((i) => i.kind === "native" && i.verdict === "accept");
  if (!native || native.feeWei === null) return;
  // The ETH also keeps enough for this chain's offerable crumbs, so the offering box still works after feeding.
  const tokenFeesWei = chainItems
    .filter((i) => i.kind === "token" && (i.verdict === "accept" || i.offerable))
    .reduce((sum, i) => sum + BigInt(i.feeWei ?? "0"), 0n);
  const reserveWei = (BigInt(native.feeWei) + tokenFeesWei) * FEE_RESERVE_MULTIPLIER;
  const sendWei = BigInt(native.raw) - reserveWei;
  const reserveUsd = Number(formatEther(reserveWei)) * ethUsd;
  const sendUsd = sendWei > 0n ? Number(formatEther(sendWei)) * ethUsd : 0;

  if (sendUsd < POLICY.minItemUsd) {
    Object.assign(native, {
      verdict: "crumb" as const,
      creditUsd: 0,
      prompts: 0,
      reason: `After keeping ${formatUsd(reserveUsd)} for fees, the ETH left is too small to credit.`,
    });
    return;
  }
  const cut = cutFor("ETH");
  native.sendRaw = sendWei.toString();
  native.creditUsd = sendUsd * (1 - cut);
  native.prompts = Math.floor(native.creditUsd / perPrompt);
  native.reason = `Lint takes it, keeping ${formatUsd(reserveUsd)} behind for fees: ${formatUsd(native.creditUsd)} after its ${Math.round(cut * 100)}% cut, about ${native.prompts.toLocaleString("en-US")} prompts.`;
}
