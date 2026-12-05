import { formatUnits, getAddress, type Address } from "viem";
import type { ChainKey } from "./chains";

const API = "https://trade-api.gateway.uniswap.org/v1";

/** Native USDC on each chain, from Uniswap's default token list. Lint values everything in it. */
export const USDC: Record<ChainKey, Address> = {
  ethereum: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  base: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  arbitrum: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  optimism: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
  unichain: "0x078D782b760474a361dDA0AF3839290b0EF57AD6",
};
export const USDC_DECIMALS = 6;

export const CHAIN_ID: Record<ChainKey, number> = { ethereum: 1, base: 8453, arbitrum: 42161, optimism: 10, unichain: 130 };

export type SaleQuote =
  /** Uniswap will buy it: what it pays in USDC, what the swap costs, and how far it moves the price. */
  | { kind: "quote"; outUsd: number; gasFeeUsd: number; priceImpact: number; routing: string; route: string | null }
  /** Uniswap has no route for this token and amount. */
  | { kind: "no_route"; detail: string }
  /** The API could not answer right now (rate limit, outage, no key). Says nothing about the token. */
  | { kind: "unavailable"; detail: string };

// The API allows 6 requests a second per key. Space out when requests start (5 a second),
// but let them run at the same time; waiting for each to finish made scans slow.
const MIN_GAP_MS = 200;
let nextStart = 0;
async function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const start = Math.max(now, nextStart);
  nextStart = start + MIN_GAP_MS;
  if (start > now) await new Promise((r) => setTimeout(r, start - now));
  return fn();
}

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; quote: SaleQuote }>();

/** Asks Uniswap what it would pay, in USDC, for `amountRaw` of a token sold by `swapper`. */
export async function quoteSale(chain: ChainKey, token: Address, amountRaw: bigint, swapper: Address): Promise<SaleQuote> {
  const key = process.env.UNISWAP_API_KEY;
  if (!key) return { kind: "unavailable", detail: "No Uniswap API key configured." };
  if (getAddress(token) === USDC[chain]) {
    return { kind: "quote", outUsd: Number(formatUnits(amountRaw, USDC_DECIMALS)), gasFeeUsd: 0, priceImpact: 0, routing: "NONE", route: null };
  }

  const cacheKey = `${chain}:${token.toLowerCase()}:${amountRaw}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.quote;

  const quote = await throttled(async (): Promise<SaleQuote> => {
    let res: Response;
    try {
      res = await fetch(`${API}/quote`, {
        method: "POST",
        headers: { "x-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          type: "EXACT_INPUT",
          amount: amountRaw.toString(),
          tokenInChainId: CHAIN_ID[chain],
          tokenOutChainId: CHAIN_ID[chain],
          tokenIn: token,
          tokenOut: USDC[chain],
          swapper,
          routingPreference: "BEST_PRICE",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      return { kind: "unavailable", detail: err instanceof Error ? err.message : String(err) };
    }
    const body = (await res.json().catch(() => ({}))) as {
      routing?: string;
      quote?: { output?: { amount?: string }; gasFeeUSD?: string; priceImpact?: number; routeString?: string };
      errorCode?: string;
      detail?: string;
    };
    if (res.ok && body.quote?.output?.amount) {
      return {
        kind: "quote",
        outUsd: Number(formatUnits(BigInt(body.quote.output.amount), USDC_DECIMALS)),
        gasFeeUsd: Number(body.quote.gasFeeUSD ?? 0),
        priceImpact: Number(body.quote.priceImpact ?? 0),
        routing: body.routing ?? "UNKNOWN",
        route: body.quote.routeString ?? null,
      };
    }
    const detail = body.detail ?? body.errorCode ?? `HTTP ${res.status}`;
    // 404 and quote errors mean Uniswap looked and found no way to sell it.
    if (res.status === 404 || /no.?route|no quotes|QuoteAmountTooLow|UnsupportedToken/i.test(`${body.errorCode} ${body.detail}`)) {
      return { kind: "no_route", detail };
    }
    return { kind: "unavailable", detail };
  });

  if (quote.kind !== "unavailable") cache.set(cacheKey, { at: Date.now(), quote });
  return quote;
}
