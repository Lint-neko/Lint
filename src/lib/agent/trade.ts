import { erc20Abi, formatUnits, getAddress, parseEventLogs, type Address, type Hex, type TransactionReceipt } from "viem";
import { chainInfo, type ChainKey } from "../chains";
import { CHAIN_ID, USDC, USDC_DECIMALS } from "../uniswap";
import { agentAccount, agentReader, agentWallet } from "./wallet";

const API = "https://trade-api.gateway.uniswap.org/v1";

export class TradeError extends Error {}

interface TxRequest {
  to: Address;
  from: Address;
  data: Hex;
  value: string;
  gasLimit?: string;
  chainId: number;
}

interface Permit {
  domain: Record<string, unknown>;
  types: Record<string, { name: string; type: string }[]>;
  values: Record<string, unknown>;
}

export interface Sale {
  chain: ChainKey;
  token: Address;
  amountRaw: bigint;
  usdcOut: number;
  gasWei: bigint;
  txHash: Hex;
  approvalTxHash: Hex | null;
  route: string | null;
}

async function api<T>(path: string, body: unknown): Promise<T> {
  const key = process.env.UNISWAP_API_KEY;
  if (!key) throw new TradeError("No Uniswap API key configured.");
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "x-api-key": key, "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { errorCode?: string; detail?: string };
  if (!res.ok) throw new TradeError(`Uniswap ${path}: ${json.errorCode ?? res.status} ${json.detail ?? ""}`.trim());
  return json;
}

/** Gas actually paid for a transaction, including the L1 data fee on OP-stack chains. */
function feeOf(receipt: TransactionReceipt): bigint {
  const l1Fee = (receipt as TransactionReceipt & { l1Fee?: bigint | null }).l1Fee ?? 0n;
  return receipt.gasUsed * receipt.effectiveGasPrice + l1Fee;
}

async function send(chain: ChainKey, tx: TxRequest): Promise<TransactionReceipt> {
  const hash = await agentWallet(chain).sendTransaction({
    account: agentAccount(),
    chain: chainInfo(chain).chain,
    to: getAddress(tx.to),
    data: tx.data,
    value: BigInt(tx.value ?? "0"),
    ...(tx.gasLimit ? { gas: BigInt(tx.gasLimit) } : {}),
  });
  const receipt = await agentReader(chain).waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== "success") throw new TradeError(`Transaction ${hash} reverted.`);
  return receipt;
}

/** The struct being signed is the one no other type refers to (for Permit2 that is PermitSingle). */
function primaryTypeOf(types: Permit["types"]): string {
  const names = Object.keys(types).filter((n) => n !== "EIP712Domain");
  const referenced = new Set(names.flatMap((n) => types[n].map((f) => f.type.replace(/\[\]$/, ""))));
  const primary = names.find((n) => !referenced.has(n));
  if (!primary) throw new TradeError("Could not tell which permit type to sign.");
  return primary;
}

/**
 * Sells `amountRaw` of a token for USDC through the Uniswap API: approve Permit2 if needed, quote
 * (Uniswap pools only, so the swap is a plain transaction), sign the permit, build and send the swap,
 * then read from the receipt how much USDC actually arrived.
 */
export async function sellForUsdc(chain: ChainKey, token: Address, amountRaw: bigint): Promise<Sale> {
  const lint = agentAccount().address;
  const chainId = CHAIN_ID[chain];
  let gasWei = 0n;
  let approvalTxHash: Hex | null = null;

  const approval = await api<{ approval: TxRequest | null; cancel: TxRequest | null }>("/check_approval", {
    walletAddress: lint,
    token,
    amount: amountRaw.toString(),
    chainId,
  });
  if (approval.cancel) gasWei += feeOf(await send(chain, approval.cancel));
  if (approval.approval) {
    const receipt = await send(chain, approval.approval);
    gasWei += feeOf(receipt);
    approvalTxHash = receipt.transactionHash;
  }

  const quoted = await api<{ routing: string; quote: { routeString?: string } & Record<string, unknown>; permitData: Permit | null }>(
    "/quote",
    {
      type: "EXACT_INPUT",
      amount: amountRaw.toString(),
      tokenInChainId: chainId,
      tokenOutChainId: chainId,
      tokenIn: token,
      tokenOut: USDC[chain],
      swapper: lint,
      protocols: ["V2", "V3", "V4"],
      routingPreference: "BEST_PRICE",
    },
  );
  if (quoted.routing !== "CLASSIC") throw new TradeError(`Expected a plain Uniswap swap, got ${quoted.routing}.`);

  let signature: Hex | undefined;
  if (quoted.permitData) {
    const { domain, types, values } = quoted.permitData;
    const { EIP712Domain: _omit, ...structs } = types;
    signature = await agentAccount().signTypedData({
      domain: domain as Parameters<ReturnType<typeof agentAccount>["signTypedData"]>[0]["domain"],
      types: structs,
      primaryType: primaryTypeOf(structs),
      message: values,
    });
  }

  const built = await api<{ swap: TxRequest }>("/swap", {
    quote: quoted.quote,
    ...(quoted.permitData ? { signature, permitData: quoted.permitData } : {}),
    simulateTransaction: false,
  });
  const receipt = await send(chain, built.swap);
  gasWei += feeOf(receipt);

  const usdcRaw = parseEventLogs({ abi: erc20Abi, logs: receipt.logs, eventName: "Transfer" })
    .filter((log) => getAddress(log.address) === USDC[chain] && getAddress(log.args.to) === lint)
    .reduce((sum, log) => sum + log.args.value, 0n);

  return {
    chain,
    token,
    amountRaw,
    usdcOut: Number(formatUnits(usdcRaw, USDC_DECIMALS)),
    gasWei,
    txHash: receipt.transactionHash,
    approvalTxHash,
    route: quoted.quote.routeString ?? null,
  };
}
