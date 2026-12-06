import Groq from "groq-sdk";
import { NextResponse } from "next/server";
import { lookupKey } from "./keys";

let client: Groq | null = null;

/** Lint's own Groq client, or null when the server has no Groq key configured. */
export function groq(): Groq | null {
  if (!process.env.GROQ_API_KEY) return null;
  client ??= new Groq({ apiKey: process.env.GROQ_API_KEY });
  return client;
}

/** Errors in the shape OpenAI-compatible clients expect. */
export function apiError(status: number, type: string, message: string) {
  return NextResponse.json({ error: { message, type, code: null } }, { status });
}

/** Turns an upstream failure into a response the caller can act on. */
export function upstreamError(err: unknown) {
  if (err instanceof Groq.APIError && (err.status === 401 || err.status === 403)) {
    // Lint's own Groq key failed. Saying "authentication error" would make callers blame their key.
    console.error("Groq rejected Lint's key", err.status);
    return apiError(503, "server_error", "Lint's AI service could not sign in to Groq. The problem is on Lint's side, not your key.");
  }
  if (err instanceof Groq.APIError && typeof err.status === "number") {
    const body = err.error as { error?: { type?: string; message?: string } } | { type?: string; message?: string } | undefined;
    const inner = body && "error" in body && body.error ? body.error : (body as { type?: string; message?: string } | undefined);
    return apiError(err.status, inner?.type ?? "api_error", inner?.message ?? err.message);
  }
  console.error("upstream call failed", err);
  return apiError(502, "server_error", "Lint could not reach the model. Try again in a moment.");
}

/** Reads a Lint key from `Authorization: Bearer` (what OpenAI clients send) or `x-api-key`. */
export function authenticate(headers: Headers): Promise<{ id: number; address: string } | null> {
  const raw = headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? headers.get("x-api-key") ?? "";
  return lookupKey(raw.trim());
}
