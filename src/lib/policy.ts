/**
 * The rules Lint's agent applies to every balance it finds. Every number here is a business
 * choice, kept in one place so it can be changed and shown to users.
 */
export const POLICY = {
  /** Below this a balance is a crumb: too small to credit. */
  minItemUsd: 0.05,
  /** At or above this a balance looks like money in use, not a leftover. */
  maxLeftoverUsd: 25,
  /** If moving a balance costs more than this share of its value, Lint advises against it. */
  maxFeeShare: 0.25,
  /** Lint's cut. Lower for ETH and stablecoins, which it can resell with little risk. */
  cut: { lowRisk: 0.05, other: 0.1 },
  /** A single transfer worth more than this is held for return instead of credited. */
  maxDepositUsd: 50,
} as const;

const LOW_RISK_SYMBOLS = new Set(["ETH", "WETH", "USDC", "USDC.E", "USDBC", "USDT", "USDT0", "DAI", "USDS", "PYUSD", "GHO"]);

export function cutFor(symbol: string): number {
  return LOW_RISK_SYMBOLS.has(symbol.toUpperCase()) ? POLICY.cut.lowRisk : POLICY.cut.other;
}

/**
 * Anthropic list prices in USD per million tokens, from the Claude API reference
 * (price table cached 6 Oct 2026). Haiku 5.5's rate applies to prompts up to 100K tokens.
 */
export const MODELS = {
  "claude-opus-5-5": { label: "Claude Opus 5.5", inputPerMTok: 4, outputPerMTok: 20 },
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5", inputPerMTok: 2, outputPerMTok: 10 },
  "claude-haiku-5-5": { label: "Claude Haiku 5.5", inputPerMTok: 0.1, outputPerMTok: 0.5 },
} as const;

export type ModelId = keyof typeof MODELS;
export const PRICES_AS_OF = "2026-10-06";

/** What one "prompt" means when Lint converts dollars into prompts for display. */
export const PROMPT_SHAPE = { inputTokens: 1_000, outputTokens: 500 } as const;

export function activeModel(): ModelId {
  const fromEnv = process.env.LINT_MODEL;
  return fromEnv && fromEnv in MODELS ? (fromEnv as ModelId) : "claude-opus-5-5";
}

export function usdPerPrompt(model: ModelId): number {
  const m = MODELS[model];
  return (PROMPT_SHAPE.inputTokens * m.inputPerMTok + PROMPT_SHAPE.outputTokens * m.outputPerMTok) / 1_000_000;
}
