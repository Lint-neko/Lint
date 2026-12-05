import {
  BaseError,
  UserRejectedRequestError,
  createWalletClient,
  custom,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { arbitrum, base, mainnet, optimism, unichain } from "viem/chains";
import type { ChainKey } from "@/lib/chains";
import { challengeText, offeringText } from "@/lib/challenge";
import type { DepositRow } from "@/lib/ledger";
import type { ScanItem } from "@/lib/scan";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

const CHAIN_BY_KEY: Record<ChainKey, Chain> = { ethereum: mainnet, base, arbitrum, optimism, unichain };

export interface AccountView {
  address: string;
  creditUsd: number;
  spentUsd: number;
  balanceUsd: number;
  prompts: number;
}

export type FeedEvent =
  | { type: "chain"; chain: ChainKey; status: "switching" | "confirm" | "confirming" | "sign" }
  | { type: "credited"; chain: ChainKey; txHash: Hex; deposits: DepositRow[]; account: AccountView }
  | { type: "fortune"; chain: ChainKey; fortune: string | null; valueUsd: number; poolUsd: number }
  | { type: "failed"; chain: ChainKey; message: string };

export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

function describe(err: unknown): string {
  if (err instanceof UserRejectedRequestError || (err instanceof BaseError && err.walk((e) => e instanceof UserRejectedRequestError))) {
    return "You declined in your wallet.";
  }
  if (err instanceof BaseError) return err.shortMessage;
  return err instanceof Error ? err.message : String(err);
}

export async function claim(chain: ChainKey, txHash: string): Promise<{ deposits: DepositRow[]; account: AccountView }> {
  const res = await fetch("/api/deposits", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chain, txHash }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Lint could not check that deposit.");
  return body;
}

/** Proves wallet ownership with a signature and gets an API key. The key is shown once. */
export async function requestKey(account: Address): Promise<{ key: string; hint: string }> {
  if (!window.ethereum) throw new Error("No browser wallet found.");
  const wallet = createWalletClient({ account, transport: custom(window.ethereum) });
  const issuedAt = new Date().toISOString();
  let signature: Hex;
  try {
    signature = await wallet.signMessage({ account, message: challengeText(account, issuedAt) });
  } catch (err) {
    throw new Error(describe(err));
  }
  const res = await fetch("/api/keys", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: account, issuedAt, signature }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Lint could not issue a key.");
  return body;
}

/** Asks the browser wallet for its account. Throws if there is no wallet or the user declines. */
export async function connectWallet(): Promise<Address> {
  if (!window.ethereum) throw new Error("No browser wallet found.");
  const wallet = createWalletClient({ transport: custom(window.ethereum) });
  const [account] = await wallet.requestAddresses();
  return getAddress(account);
}

/**
 * Sends every accepted item to Lint, one batch per chain, and claims each transaction as it lands.
 * Wallets that support batched calls (EIP-5792) confirm once per chain; others confirm each transfer.
 */
export function feedLeftovers(
  account: Address,
  items: ScanItem[],
  depositAddress: Address,
  onEvent: (event: FeedEvent) => void,
): Promise<void> {
  const accepted = items.filter((i) => i.verdict === "accept" && i.sendRaw);
  return sendToLint(account, accepted, depositAddress, onEvent, async (chain, txHash) => {
    const { deposits, account: view } = await claim(chain, txHash);
    onEvent({ type: "credited", chain, txHash, deposits, account: view });
  });
}

/**
 * Drops offerable crumbs in the offering box: send them to Lint, sign that they are a gift, and the
 * agent answers with a fortune. The crumbs' value goes to the student pool, not to the giver.
 */
export function offerCrumbs(
  account: Address,
  items: ScanItem[],
  depositAddress: Address,
  onEvent: (event: FeedEvent) => void,
): Promise<void> {
  const crumbs = items.filter((i) => i.offerable && i.sendRaw);
  const wallet = createWalletClient({ account, transport: custom(window.ethereum!) });
  return sendToLint(account, crumbs, depositAddress, onEvent, async (chain, txHash) => {
    onEvent({ type: "chain", chain, status: "sign" });
    const signature = await wallet.signMessage({ account, message: offeringText(chain, txHash) });
    const res = await fetch("/api/offerings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chain, txHash, signature }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? "Lint could not take that offering.");
    onEvent({ type: "fortune", chain, fortune: body.fortune, valueUsd: body.valueUsd, poolUsd: body.pool.balanceUsd });
  });
}

/** Sends items to Lint, one batch per chain, then hands each landed transaction to `settle`. */
async function sendToLint(
  account: Address,
  items: ScanItem[],
  depositAddress: Address,
  onEvent: (event: FeedEvent) => void,
  settle: (chain: ChainKey, txHash: Hex) => Promise<void>,
): Promise<void> {
  if (!window.ethereum) throw new Error("No browser wallet found.");
  const wallet = createWalletClient({ account, transport: custom(window.ethereum) });

  const byChain = new Map<ChainKey, ScanItem[]>();
  for (const item of items) {
    if (!item.sendRaw) continue;
    byChain.set(item.chain, [...(byChain.get(item.chain) ?? []), item]);
  }

  for (const [chainKey, chainItems] of byChain) {
    const chain = CHAIN_BY_KEY[chainKey];
    try {
      onEvent({ type: "chain", chain: chainKey, status: "switching" });
      try {
        await wallet.switchChain({ id: chain.id });
      } catch {
        await wallet.addChain({ chain });
        await wallet.switchChain({ id: chain.id });
      }

      // Tokens first, ETH last: the ETH amount already leaves a reserve for every fee on this chain.
      const ordered = [...chainItems].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "native" ? 1 : -1));
      const calls = ordered.map((item) =>
        item.kind === "native"
          ? { to: depositAddress, value: BigInt(item.sendRaw!) }
          : {
              to: item.token!,
              data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [depositAddress, BigInt(item.sendRaw!)] }),
            },
      );

      onEvent({ type: "chain", chain: chainKey, status: "confirm" });
      const { id } = await wallet.sendCalls({ chain, calls, experimental_fallback: true });
      onEvent({ type: "chain", chain: chainKey, status: "confirming" });
      const status = await wallet.waitForCallsStatus({ id, timeout: 180_000 });
      if (status.status !== "success") throw new Error("The transfer did not go through.");

      const hashes = [...new Set((status.receipts ?? []).map((r) => r.transactionHash))];
      for (const txHash of hashes) await settle(chainKey, txHash);
    } catch (err) {
      onEvent({ type: "failed", chain: chainKey, message: describe(err) });
    }
  }
}
