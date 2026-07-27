import { NextResponse } from "next/server";
import { refreshPprThrottled } from "@/lib/services/PprRefreshService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Downloads the latest monthly PPR CSVs and imports them. User-triggered;
// TTL-throttled, and the lock keeps two python importers from fighting over
// the SQLite file.
export async function POST(request: Request) {
  const url = new URL(request.url);
  try {
    const result = await refreshPprThrottled(url.searchParams.get("force") === "true");
    if (result.status === "refreshed") {
      return NextResponse.json({ status: result.status, updatedAt: result.updatedAt, ...result.summary });
    }
    return NextResponse.json(result, { status: result.status === "inProgress" ? 202 : 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "PPR refresh failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
