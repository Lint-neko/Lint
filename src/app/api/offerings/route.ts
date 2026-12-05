import { NextResponse, type NextRequest } from "next/server";
import { DepositError } from "@/lib/deposits";
import { OfferingError, makeOffering } from "@/lib/offerings";

export const runtime = "nodejs";
export const maxDuration = 90;

/** Put a transaction's crumbs in the offering box: { chain, txHash, signature } signed by the sender. */
export async function POST(request: NextRequest) {
  let body: { chain?: unknown; txHash?: unknown; signature?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send JSON with chain, txHash and signature." }, { status: 400 });
  }
  const { chain, txHash, signature } = body;
  if (typeof chain !== "string" || typeof txHash !== "string" || typeof signature !== "string") {
    return NextResponse.json({ error: "Send JSON with chain, txHash and signature." }, { status: 400 });
  }
  try {
    return NextResponse.json(await makeOffering(chain, txHash.trim(), signature));
  } catch (err) {
    if (err instanceof OfferingError || err instanceof DepositError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("offering failed", err);
    return NextResponse.json({ error: "Could not take that offering. Try again in a moment." }, { status: 502 });
  }
}
