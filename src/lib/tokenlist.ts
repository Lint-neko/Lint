import type { Address } from "viem";

export interface ListedToken {
  chainId: number;
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
}

/** Uniswap's default token list: the tokens Lint is willing to consider at all. */
const TOKEN_LIST_URL = "https://tokens.uniswap.org";
const TTL_MS = 6 * 60 * 60 * 1000;

let cache: { at: number; tokens: ListedToken[] } | null = null;
let inflight: Promise<ListedToken[]> | null = null;

async function load(): Promise<ListedToken[]> {
  const res = await fetch(TOKEN_LIST_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`Uniswap token list returned HTTP ${res.status}`);
  const body = (await res.json()) as { tokens: ListedToken[] };
  return body.tokens;
}

export async function getListedTokens(chainId: number): Promise<ListedToken[]> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    inflight ??= load().finally(() => {
      inflight = null;
    });
    cache = { at: Date.now(), tokens: await inflight };
  }
  return cache.tokens.filter((t) => t.chainId === chainId);
}
