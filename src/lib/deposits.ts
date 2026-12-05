import {
  BaseError,
  WaitForTransactionReceiptTimeoutError,
  decodeEventLog,
  erc20Abi,
  formatUnits,
  getAddress,
  isHash,
  type Hash,
} from "viem";
import { CHAINS, getClient, type ChainKey } from "./chains";
import { depositAddress } from "./config";
import { recordDeposit, type DepositRow, type NewDeposit } from "./ledger";
import { POLICY, cutFor } from "./policy";
import { ETH_PRICE_KEY, getPrices } from "./prices";
import { getListedTokens } from "./tokenlist";
import { quoteSale } from "./uniswap";

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** Blocks to wait before crediting. Ethereum gets one extra block of safety. */
const CONFIRMATIONS: Record<ChainKey, number> = { ethereum: 2, base: 1, arbitrum: 1, optimism: 1, unichain: 1 };

export class DepositError extends Error {}

interface Incoming {
  logIndex: number;
  from: string;
  asset: "native" | `0x${string}`;
  raw: bigint;
}

export interface ClaimOptions {
  /** Credit someone other than the sender (the student pool, for an offering). */
  beneficiary?: string;
  /** Override Lint's cut (offerings are taken at no cut). */
  cut?: number;
  /** Only accept transfers from this address; anything else in the transaction is an error. */
  onlyFrom?: string;
}

/**
 * Credits everything a transaction sent to Lint's address: a plain ETH send and any ERC-20
 * transfers. Safe to call repeatedly; each transfer is recorded once.
 */
export async function claimDeposit(chainKey: string, txHash: string, options: ClaimOptions = {}): Promise<DepositRow[]> {
  const info = CHAINS.find((c) => c.key === chainKey);
  if (!info) throw new DepositError(`Unknown chain "${chainKey}".`);
  if (!isHash(txHash)) throw new DepositError("That is not a transaction hash.");
  const lint = depositAddress();
  if (!lint) throw new DepositError("Lint's deposit address is not set up yet.");

  const client = getClient(info.key);

  // A hash from another chain never appears here; fail fast instead of waiting for a receipt.
  let tx = null;
  for (let attempt = 0; attempt < 5 && !tx; attempt++) {
    tx = await client.getTransaction({ hash: txHash as Hash }).catch(() => null);
    if (!tx) await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  if (!tx) throw new DepositError(`Could not find that transaction on ${info.name}. Check the chain.`);

  let receipt;
  try {
    receipt = await client.waitForTransactionReceipt({
      hash: txHash as Hash,
      confirmations: CONFIRMATIONS[info.key],
      timeout: 60_000,
    });
  } catch (err) {
    if (err instanceof WaitForTransactionReceiptTimeoutError) {
      throw new DepositError("The transaction is not confirmed yet. Try again in a minute.");
    }
    if (err instanceof BaseError) throw new DepositError(`Could not find that transaction on ${info.name}.`);
    throw err;
  }
  if (receipt.status !== "success") throw new DepositError("That transaction failed on-chain, so nothing arrived.");

  const incoming: Incoming[] = [];
  if (tx.to && getAddress(tx.to) === lint && tx.value > 0n) {
    incoming.push({ logIndex: -1, from: tx.from, asset: "native", raw: tx.value });
  }
  for (const log of receipt.logs) {
    if (log.topics[0] !== TRANSFER_TOPIC || log.topics.length !== 3) continue;
    const decoded = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
    if (decoded.eventName !== "Transfer" || getAddress(decoded.args.to) !== lint) continue;
    incoming.push({ logIndex: log.logIndex, from: decoded.args.from, asset: getAddress(log.address), raw: decoded.args.value });
  }
  if (incoming.length === 0) {
    throw new DepositError("Nothing in that transaction was sent to Lint's address.");
  }
  if (options.onlyFrom && incoming.some((i) => getAddress(i.from) !== getAddress(options.onlyFrom!))) {
    throw new DepositError("Some of those transfers came from a different address than the one that signed.");
  }

  const listed = new Map((await getListedTokens(info.chain.id)).map((t) => [getAddress(t.address), t]));
  const priceKey = (i: Incoming) => (i.asset === "native" ? ETH_PRICE_KEY : `${info.llamaPrefix}:${i.asset.toLowerCase()}`);
  const prices = await getPrices(incoming.map(priceKey));

  return Promise.all(incoming.map(async (i) => {
    const token = i.asset === "native" ? null : listed.get(i.asset);
    const base: Omit<NewDeposit, "status" | "note" | "price_usd" | "value_usd" | "cut" | "credit_usd"> = {
      chain: info.key,
      tx_hash: txHash,
      log_index: i.logIndex,
      from_address: i.from,
      asset: i.asset,
      symbol: i.asset === "native" ? "ETH" : (token?.symbol ?? "UNKNOWN"),
      decimals: i.asset === "native" ? 18 : (token?.decimals ?? 18),
      amount_raw: i.raw.toString(),
      block_number: Number(receipt.blockNumber),
      beneficiary: options.beneficiary ?? i.from,
    };
    const unpriced = { price_usd: null, value_usd: null, cut: null, credit_usd: 0 };

    if (i.asset !== "native" && !token) {
      return recordDeposit({ ...base, ...unpriced, status: "held", note: "Not on Uniswap's token list, so Lint can't value it. Held for return." });
    }
    const amount = Number(formatUnits(i.raw, base.decimals));
    let unitPrice: number;
    let value: number;
    let note: string | null = null;

    // Tokens are worth what Uniswap will pay for them, since that is where Lint sells them.
    const quote = i.asset === "native" ? null : await quoteSale(info.key, i.asset, i.raw, lint);
    if (quote?.kind === "no_route") {
      return recordDeposit({ ...base, ...unpriced, status: "held", note: "Uniswap has no route to sell it. Held for return." });
    }
    if (quote?.kind === "quote") {
      value = Math.max(quote.outUsd - quote.gasFeeUsd, 0);
      unitPrice = amount > 0 ? quote.outUsd / amount : 0;
      note = "Priced by a Uniswap quote.";
    } else {
      const price = prices.get(priceKey(i).toLowerCase());
      if (!price) {
        return recordDeposit({ ...base, ...unpriced, status: "held", note: "No reliable price right now. Held for return." });
      }
      unitPrice = price.usd;
      value = amount * price.usd;
      if (quote) note = "Uniswap quote unavailable, priced at the market reference.";
    }

    if (value > POLICY.maxDepositUsd) {
      return recordDeposit({
        ...base,
        price_usd: unitPrice,
        value_usd: value,
        cut: null,
        credit_usd: 0,
        status: "held",
        note: `Worth more than the $${POLICY.maxDepositUsd} Lint buys in one transfer. Held for return.`,
      });
    }
    const cut = options.cut ?? cutFor(base.symbol);
    return recordDeposit({
      ...base,
      price_usd: unitPrice,
      value_usd: value,
      cut,
      credit_usd: value * (1 - cut),
      status: "credited",
      note,
    });
  }));
}
