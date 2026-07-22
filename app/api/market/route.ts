import { NextResponse } from "next/server";
import { getMarketSnapshot, refreshMarketData } from "@/lib/services/MarketService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  return NextResponse.json(getMarketSnapshot(url.searchParams.get("area") ?? undefined));
}

// Fetches the CSO tables and replaces the cached extract (all areas).
// User-triggered.
export async function POST(request: Request) {
  const url = new URL(request.url);
  try {
    return NextResponse.json(await refreshMarketData(url.searchParams.get("area") ?? undefined));
  } catch (error) {
    const message = error instanceof Error ? error.message : "CSO refresh failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
