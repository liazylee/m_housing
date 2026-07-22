import { NextResponse } from "next/server";
import { getPprYearlyStats } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") ?? "athlone";
  return NextResponse.json(getPprYearlyStats(scope));
}
