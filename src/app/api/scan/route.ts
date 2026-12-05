import { NextResponse, type NextRequest } from "next/server";
import { InputError, scanWallet, type ScanResult } from "@/lib/scan";

export const runtime = "nodejs";
export const maxDuration = 60;

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; result: ScanResult }>();

export async function GET(request: NextRequest) {
  const input = request.nextUrl.searchParams.get("address")?.trim() ?? "";
  if (!input) {
    return NextResponse.json({ error: "Enter a wallet address (0x…) or an ENS name." }, { status: 400 });
  }

  const key = input.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return NextResponse.json(hit.result);
  }

  try {
    const result = await scanWallet(input);
    cache.set(key, { at: Date.now(), result });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof InputError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("scan failed", err);
    return NextResponse.json({ error: "The scan failed. Try again in a moment." }, { status: 502 });
  }
}
