import { createPublicClient, createWalletClient, http, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { chainInfo, sendingRpcUrl, type ChainKey } from "../chains";
import { depositAddress } from "../config";

let account: PrivateKeyAccount | null = null;

/** Reads through the same single RPC the agent sends through, so receipts come from where the transaction went. */
export function agentReader(chain: ChainKey): PublicClient {
  return createPublicClient({
    chain: chainInfo(chain).chain,
    transport: http(sendingRpcUrl(chain), { timeout: 30_000, retryCount: 3, retryDelay: 500 }),
  }) as PublicClient;
}

/** Lint's own signing account. Its address must match LINT_DEPOSIT_ADDRESS. */
export function agentAccount(): PrivateKeyAccount {
  if (account) return account;
  const key = process.env.LINT_PRIVATE_KEY;
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("LINT_PRIVATE_KEY is not set.");
  const candidate = privateKeyToAccount(key as `0x${string}`);
  if (candidate.address !== depositAddress()) {
    throw new Error("LINT_PRIVATE_KEY does not match LINT_DEPOSIT_ADDRESS.");
  }
  account = candidate;
  return account;
}

/** Sends through exactly one RPC, so a signed transaction only ever goes where it is pointed. */
export function agentWallet(chain: ChainKey): WalletClient {
  return createWalletClient({
    account: agentAccount(),
    chain: chainInfo(chain).chain,
    transport: http(sendingRpcUrl(chain), { timeout: 30_000, retryCount: 2 }),
  });
}
