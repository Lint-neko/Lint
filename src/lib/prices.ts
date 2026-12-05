/** Prices come from DefiLlama's free API. Lint only uses prices DefiLlama marks as confident. */
const PRICE_URL = "https://coins.llama.fi/prices/current/";
const MIN_CONFIDENCE = 0.9;
const BATCH = 80;

export const ETH_PRICE_KEY = "coingecko:ethereum";

export interface Price {
  usd: number;
  confidence: number;
}

/** Keys look like `base:0xabc...` or `coingecko:ethereum`. Returns only confident prices. */
export async function getPrices(keys: string[]): Promise<Map<string, Price>> {
  const unique = [...new Set(keys.map((k) => k.toLowerCase()))];
  const out = new Map<string, Price>();
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += BATCH) batches.push(unique.slice(i, i + BATCH));

  await Promise.all(
    batches.map(async (batch) => {
      const res = await fetch(PRICE_URL + batch.join(","), { cache: "no-store" });
      if (!res.ok) throw new Error(`DefiLlama returned HTTP ${res.status}`);
      const body = (await res.json()) as { coins: Record<string, { price?: number; confidence?: number }> };
      for (const [key, value] of Object.entries(body.coins ?? {})) {
        const confidence = value.confidence ?? 0;
        if (typeof value.price === "number" && value.price > 0 && confidence >= MIN_CONFIDENCE) {
          out.set(key.toLowerCase(), { usd: value.price, confidence });
        }
      }
    }),
  );
  return out;
}
