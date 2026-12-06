import type Groq from "groq-sdk";
import type {
  ChatCompletionChunk,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
} from "groq-sdk/resources/chat/completions";
import type { CompletionUsage } from "groq-sdk/resources/completions";
import { NextResponse, type NextRequest } from "next/server";
import { depositAddress } from "@/lib/config";
import { apiError, authenticate, groq, upstreamError } from "@/lib/groq";
import { balanceOf } from "@/lib/ledger";
import { recordUsage } from "@/lib/metering";
import { MODELS, isSupportedModel } from "@/lib/policy";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * 402 with refill instructions an agent can follow on its own: scan its wallet, send what Lint
 * accepts to the deposit address, claim each transaction, then retry.
 */
function outOfCredit(request: NextRequest, address: string, balanceUsd: number, message: string) {
  const origin = request.nextUrl.origin;
  return NextResponse.json(
    {
      error: { message, type: "insufficient_quota", code: null },
      lint: {
        balanceUsd,
        refill: {
          depositAddress: depositAddress(),
          scan: `${origin}/api/scan?address=${address}`,
          claim: { method: "POST", url: `${origin}/api/deposits`, body: { chain: "<chain>", txHash: "<hash>" } },
          steps: [
            "GET the scan URL. Items with verdict 'accept' are what Lint will take; sendRaw is the exact amount.",
            "Send each accepted item to depositAddress on its chain: tokens with transfer(), ETH last.",
            "POST each transaction hash to the claim URL. Your balance updates once it is confirmed.",
            "Retry the request.",
          ],
        },
      },
    },
    { status: 402 },
  );
}

/** Opens a stream and waits for its first chunk, so a rejected request fails before we answer. */
async function openStream(ai: Groq, params: ChatCompletionCreateParamsStreaming) {
  const stream = await ai.chat.completions.create(params);
  const chunks = stream[Symbol.asyncIterator]();
  const first = await chunks.next();
  return { stream, chunks, first };
}

/**
 * An OpenAI-compatible chat endpoint paid for by leftovers. Requests are forwarded to Groq with
 * the official SDK, and every response is metered from the usage Groq reports, at list price.
 */
export async function POST(request: NextRequest) {
  const account = await authenticate(request.headers);
  if (!account) return apiError(401, "invalid_api_key", "Unknown or revoked Lint key.");

  const ai = groq();
  if (!ai) return apiError(503, "server_error", "Lint's AI service is not configured on this server.");

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_request_error", "The body must be JSON.");
  }

  const model = body.model;
  if (!isSupportedModel(model)) {
    return apiError(400, "invalid_request_error", `Lint serves these models: ${Object.keys(MODELS).join(", ")}.`);
  }
  // Groq's built-in browser search and code interpreter are billed per use, which Lint can't meter yet.
  const tools = Array.isArray(body.tools) ? (body.tools as { type?: unknown }[]) : [];
  if (tools.some((t) => t?.type !== "function")) {
    return apiError(400, "invalid_request_error", "Only function tools are supported. Built-in tools are billed per use, which Lint can't meter yet.");
  }

  const { balanceUsd } = await balanceOf(account.address);
  if (balanceUsd <= 0) {
    return outOfCredit(request, account.address, balanceUsd, "Your Lint balance is empty. Feed it more leftovers.");
  }
  const requested = [body.max_completion_tokens, body.max_tokens].find((v) => typeof v === "number") as number | undefined;
  const maxTokens = requested ?? MODELS[model].maxCompletionTokens;
  const worstOutput = (maxTokens * MODELS[model].outputPerMTok) / 1_000_000;
  if (worstOutput > balanceUsd) {
    return outOfCredit(
      request,
      account.address,
      balanceUsd,
      `This request could produce ${maxTokens} tokens, up to $${worstOutput.toFixed(4)} on ${MODELS[model].label}, and your balance is $${balanceUsd.toFixed(4)}. Set a lower max_completion_tokens or feed more leftovers.`,
    );
  }

  const { stream: wantsStream, ...params } = body;

  if (wantsStream !== true) {
    try {
      const completion = await ai.chat.completions.create({
        ...(params as unknown as ChatCompletionCreateParamsNonStreaming),
        stream: false,
      });
      const usage = completion.usage;
      if (!usage) console.error("Groq returned no usage for", completion.id);
      // Groq has already answered; a failure to write the bill is logged rather than thrown away.
      const cost = usage
        ? await recordUsage(account.address, account.id, model, usage).catch((err) => {
            console.error("could not bill", completion.id, err);
            return 0;
          })
        : 0;
      return Response.json(completion, { headers: { "x-lint-cost-usd": cost.toFixed(6) } });
    } catch (err) {
      return upstreamError(err);
    }
  }

  let opened: Awaited<ReturnType<typeof openStream>>;
  try {
    opened = await openStream(ai, { ...(params as unknown as ChatCompletionCreateParamsStreaming), stream: true });
  } catch (err) {
    return upstreamError(err);
  }
  const { stream, chunks, first } = opened;

  const encoder = new TextEncoder();
  const sse = (data: unknown) => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
  const out = new ReadableStream<Uint8Array>({
    async start(controller) {
      let billed = false;
      const bill = async (chunk: ChatCompletionChunk) => {
        // Groq reports a streamed completion's usage on its last chunk.
        const usage = chunk.x_groq?.usage ?? (chunk as { usage?: CompletionUsage | null }).usage;
        if (usage && !billed) {
          billed = true;
          await recordUsage(account.address, account.id, model, usage).catch((err) =>
            console.error("could not bill a streamed response", err),
          );
        }
      };
      try {
        for (let next = first; !next.done; next = await chunks.next()) {
          await bill(next.value);
          controller.enqueue(sse(next.value));
        }
        if (!billed) console.error("Groq stream ended without usage; this response was not billed");
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (err) {
        const message = err instanceof Error ? err.message : "The stream failed.";
        controller.enqueue(sse({ error: { message, type: "server_error", code: null } }));
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream.controller.abort();
    },
  });
  return new Response(out, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } });
}
