import { NextResponse, type NextRequest } from "next/server";
import { isAddress } from "viem";
import { balanceOf, depositsFor } from "@/lib/ledger";
import { MODELS, activeModel, usdPerPrompt } from "@/lib/policy";

export const runtime = "nodejs";

/** Public view of an address's credit: deposits are on-chain anyway. */
export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address")?.trim() ?? "";
  if (!isAddress(address)) {
    return NextResponse.json({ error: "Enter a wallet address (0x…)." }, { status: 400 });
  }
  const [balance, deposits] = await Promise.all([balanceOf(address), depositsFor(address)]);
  const model = activeModel();
  return NextResponse.json({
    address: address.toLowerCase(),
    ...balance,
    prompts: Math.floor(balance.balanceUsd / usdPerPrompt(model)),
    model: MODELS[model].label,
    deposits,
  });
}
