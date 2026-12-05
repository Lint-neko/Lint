/**
 * The rules Lint's agent applies to every balance it finds. Every number here is a business
 * choice, kept in one place so it can be changed and shown to users.
 */
export const POLICY = {
  /** Below this a balance is a crumb: too small to credit. */
  minItemUsd: 0.05,
  /** A crumb worth at least this, and cheap to move, can go in the offering box for students. */
  minOfferingUsd: 0.005,
  /** At or above this a balance looks like money in use, not a leftover. */
  maxLeftoverUsd: 25,
  /** If moving a balance costs more than this share of its value, Lint advises against it. */
  maxFeeShare: 0.25,
  /** Lint's cut. Lower for ETH and stablecoins, which it can resell with little risk. */
  cut: { lowRisk: 0.05, other: 0.1 },
  /** A single transfer worth more than this is held for return instead of credited. */
  maxDepositUsd: 50,
  /** If selling a token on Uniswap would move its price more than this (percent), Lint won't buy it. */
  maxPriceImpactPct: 5,
} as const;

/** When Lint's agent sells what it has pooled. Rules decide what may be sold; the model may only hold back. */
export const AGENT = {
  /** Don't sell a pile worth less than this; wait for more to pool. */
  minSaleUsd: 0.5,
  /** Don't sell if Uniswap's swap fee is more than this share of the proceeds. */
  maxGasShare: 0.1,
  /** Don't sell if it would move the price more than this (percent). */
  maxImpactPct: 3,
  /** The model the agent thinks with, paid from its own earnings. */
  model: "openai/gpt-oss-20b",
} as const;

const LOW_RISK_SYMBOLS = new Set(["ETH", "WETH", "USDC", "USDC.E", "USDBC", "USDT", "USDT0", "DAI", "USDS", "PYUSD", "GHO"]);

export function cutFor(symbol: string): number {
  return LOW_RISK_SYMBOLS.has(symbol.toUpperCase()) ? POLICY.cut.lowRisk : POLICY.cut.other;
}

/**
 * Groq list prices in USD per million tokens, from Groq's models page (5 Dec 2026). These are
 * the only chat models there with a public price and production status; Groq's Llama models
 * are "Contact Sales". Groq charges half price for cached input tokens on both.
 */
export const MODELS = {
  "openai/gpt-oss-120b": { label: "GPT-OSS 120B on Groq", inputPerMTok: 0.33, outputPerMTok: 0.71, maxCompletionTokens: 65_536 },
  "openai/gpt-oss-20b": { label: "GPT-OSS 20B on Groq", inputPerMTok: 0.17, outputPerMTok: 0.36, maxCompletionTokens: 65_536 },
} as const;

export const CACHED_INPUT_DISCOUNT = 0.5;

export function isSupportedModel(model: unknown): model is ModelId {
  return typeof model === "string" && model in MODELS;
}

export type ModelId = keyof typeof MODELS;
export const PRICES_AS_OF = "2026-12-05";

/**
 * What one "prompt" means when Lint converts dollars into prompts for display. GPT-OSS models
 * reason before answering and reasoning counts as output, so real prompts can cost more.
 */
export const PROMPT_SHAPE = { inputTokens: 1_000, outputTokens: 500 } as const;

export function activeModel(): ModelId {
  const fromEnv = process.env.LINT_MODEL;
  return fromEnv && fromEnv in MODELS ? (fromEnv as ModelId) : "openai/gpt-oss-120b";
}

export function usdPerPrompt(model: ModelId): number {
  const m = MODELS[model];
  return (PROMPT_SHAPE.inputTokens * m.inputPerMTok + PROMPT_SHAPE.outputTokens * m.outputPerMTok) / 1_000_000;
}
