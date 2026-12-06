import { NextResponse, type NextRequest } from "next/server";
import { STUDENT_POOL } from "@/lib/db";
import { issueOperatorKey } from "@/lib/keys";
import { balanceOf } from "@/lib/ledger";

export const runtime = "nodejs";

/**
 * Issues a key that spends the student pool, for handing to a student group. The pool has no wallet
 * to sign with, so this needs the operator token in LINT_AGENT_TOKEN.
 */
export async function POST(request: NextRequest) {
  const token = process.env.LINT_AGENT_TOKEN;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || given !== token) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  return NextResponse.json({ ...(await issueOperatorKey(STUDENT_POOL)), pool: await balanceOf(STUDENT_POOL) });
}
