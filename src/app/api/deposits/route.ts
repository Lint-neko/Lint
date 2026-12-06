import { NextResponse, type NextRequest } from "next/server";
import { DepositError, claimDeposit } from "@/lib/deposits";
import { balanceOf } from "@/lib/ledger";
import { activeModel, usdPerPrompt } from "@/lib/policy";

export const runtime = "nodejs";
export const maxDuration = 90;

/** Claim a deposit: { chain, txHash }. Lint reads the transaction on-chain and credits what reached it. */
export async function POST(request: NextRequest) {
  let body: { chain?: unknown; txHash?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send JSON with chain and txHash." }, { status: 400 });
  }
  if (typeof body.chain !== "string" || typeof body.txHash !== "string") {
    return NextResponse.json({ error: "Send JSON with chain and txHash." }, { status: 400 });
  }

  try {
    const deposits = await claimDeposit(body.chain, body.txHash.trim());
    const from = deposits[0].from_address;
    const balance = await balanceOf(from);
    return NextResponse.json({
      deposits,
      account: { address: from, ...balance, prompts: Math.floor(balance.balanceUsd / usdPerPrompt(activeModel())) },
    });
  } catch (err) {
    if (err instanceof DepositError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("deposit claim failed", err);
    return NextResponse.json({ error: "Could not check that deposit. Try again in a moment." }, { status: 502 });
  }
}
