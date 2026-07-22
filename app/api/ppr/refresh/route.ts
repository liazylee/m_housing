import { NextResponse } from "next/server";
import { refreshPprFromDownloads } from "@/lib/services/PprRefreshService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Downloads the latest monthly PPR CSVs and imports them. User-triggered.
export async function POST() {
  try {
    return NextResponse.json(await refreshPprFromDownloads());
  } catch (error) {
    const message = error instanceof Error ? error.message : "PPR refresh failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
