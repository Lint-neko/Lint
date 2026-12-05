import type { CompletionUsage } from "groq-sdk/resources/completions";
import { getDb } from "./db";
import { CACHED_INPUT_DISCOUNT, MODELS, type ModelId } from "./policy";

/** What a response cost at Groq's list price, from the usage Groq reported. */
export function costOf(model: ModelId, usage: CompletionUsage): number {
  const m = MODELS[model];
  const cached = Math.min(usage.prompt_tokens_details?.cached_tokens ?? 0, usage.prompt_tokens);
  const uncached = usage.prompt_tokens - cached;
  const usd =
    uncached * m.inputPerMTok +
    cached * m.inputPerMTok * (1 - CACHED_INPUT_DISCOUNT) +
    usage.completion_tokens * m.outputPerMTok; // reasoning tokens are part of completion_tokens
  return usd / 1_000_000;
}

export function recordUsage(address: string, keyId: number, model: ModelId, usage: CompletionUsage): number {
  const cost = costOf(model, usage);
  getDb()
    .prepare(
      `INSERT INTO usage (address, key_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      address.toLowerCase(),
      keyId,
      model,
      usage.prompt_tokens,
      usage.completion_tokens,
      usage.prompt_tokens_details?.cached_tokens ?? 0,
      0,
      cost,
    );
  return cost;
}
