import { NextResponse, type NextRequest } from "next/server";
import { AgentError, runAgent } from "@/lib/agent/run";
import { CHAINS, type ChainKey } from "@/lib/chains";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Runs Lint's agent on one chain: { chain, dryRun }. Selling moves real money, so this needs the
 * operator token in LINT_AGENT_TOKEN.
 */
export async function POST(request: NextRequest) {
  const token = process.env.LINT_AGENT_TOKEN;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || given !== token) return NextResponse.json({ error: "Not allowed." }, { status: 401 });

  let body: { chain?: unknown; dryRun?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    // an empty body means a dry run on Base
  }
  const chain = (typeof body.chain === "string" ? body.chain : "base") as ChainKey;
  if (!CHAINS.some((c) => c.key === chain)) return NextResponse.json({ error: `Unknown chain "${chain}".` }, { status: 400 });
  const dryRun = body.dryRun !== false;

  try {
    return NextResponse.json(await runAgent(chain, { dryRun }));
  } catch (err) {
    if (err instanceof AgentError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("agent run failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "The agent run failed." }, { status: 500 });
  }
}
