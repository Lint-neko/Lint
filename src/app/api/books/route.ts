import { NextResponse } from "next/server";
import { books } from "@/lib/books";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lint's books, public: what the agent earned, what it spent, and every sale it made. */
export async function GET() {
  return NextResponse.json(await books());
}
