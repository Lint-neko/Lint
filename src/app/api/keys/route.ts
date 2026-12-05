import { NextResponse, type NextRequest } from "next/server";
import { KeyError, issueKey } from "@/lib/keys";

export const runtime = "nodejs";

/** Issue an API key: { address, issuedAt, signature } where signature signs challengeText(address, issuedAt). */
export async function POST(request: NextRequest) {
  let body: { address?: unknown; issuedAt?: unknown; signature?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send JSON with address, issuedAt and signature." }, { status: 400 });
  }
  const { address, issuedAt, signature } = body;
  if (typeof address !== "string" || typeof issuedAt !== "string" || typeof signature !== "string") {
    return NextResponse.json({ error: "Send JSON with address, issuedAt and signature." }, { status: 400 });
  }
  try {
    return NextResponse.json(await issueKey(address, issuedAt, signature));
  } catch (err) {
    if (err instanceof KeyError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("key issue failed", err);
    return NextResponse.json({ error: "Could not issue a key. Try again in a moment." }, { status: 502 });
  }
}
