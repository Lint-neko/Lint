import { NextResponse, type NextRequest } from "next/server";
import { isAddress } from "viem";
import { CRANK_EVERY, CRANK_TIERS, CrankError, crankStatus, turnCrank } from "@/lib/crank";
import { balanceOf } from "@/lib/ledger";
import { activeModel, usdPerPrompt } from "@/lib/policy";

export const runtime = "nodejs";

const odds = { every: CRANK_EVERY, tiers: CRANK_TIERS };

/** How many free cranks an address has, and the published odds. */
export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address")?.trim() ?? "";
  if (!isAddress(address)) return NextResponse.json({ error: "Enter a wallet address (0x…)." }, { status: 400 });
  return NextResponse.json({ ...(await crankStatus(address)), odds });
}

/**
 * Turns one earned crank: { address }. Anyone may turn it, but the bonus can only ever go to the
 * address that earned it, so there is nothing to gain by turning someone else's.
 */
export async function POST(request: NextRequest) {
  let body: { address?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    // fall through to the address check
  }
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!isAddress(address)) return NextResponse.json({ error: "Send JSON with an address." }, { status: 400 });
  try {
    const crank = await turnCrank(address);
    const [balance, status] = await Promise.all([balanceOf(address), crankStatus(address)]);
    const perPrompt = usdPerPrompt(activeModel());
    return NextResponse.json({
      crank,
      bonusPrompts: Math.floor(crank.bonus_usd / perPrompt),
      account: { address: address.toLowerCase(), ...balance, prompts: Math.floor(balance.balanceUsd / perPrompt) },
      status,
    });
  } catch (err) {
    if (err instanceof CrankError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("crank failed", err);
    return NextResponse.json({ error: "The crank jammed. Try again." }, { status: 500 });
  }
}
