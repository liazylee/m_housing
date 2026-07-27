import { NextResponse } from "next/server";
import { getMarketSnapshot, refreshMarketDataThrottled } from "@/lib/services/MarketService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  return NextResponse.json(getMarketSnapshot(url.searchParams.get("area") ?? undefined));
}

// Fetches the CSO tables and replaces the cached extract (all areas).
// User-triggered; TTL-throttled and lock-guarded server-side, so many users
// cost at most one external fetch per TTL window.
export async function POST(request: Request) {
  const url = new URL(request.url);
  try {
    const force = url.searchParams.get("force") === "true";
    const result = await refreshMarketDataThrottled(url.searchParams.get("area") ?? undefined, force);
    return NextResponse.json(
      { ...result.snapshot, refreshStatus: result.status },
      { status: result.status === "inProgress" ? 202 : 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "CSO refresh failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
