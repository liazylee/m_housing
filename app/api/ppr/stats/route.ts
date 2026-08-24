import { NextResponse } from "next/server";
import { getPprYearlyStats } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  // national | county:<Name> | town:<County>/<Town> | street:<key> | eircode:<RoutingKey>
  const scope = url.searchParams.get("scope") ?? "national";
  return NextResponse.json(getPprYearlyStats(scope));
}
