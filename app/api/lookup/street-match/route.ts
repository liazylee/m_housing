import { NextResponse } from "next/server";
import { matchStreetByAddress } from "@/lib/services/LookupService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const address = url.searchParams.get("address") ?? "";
  return NextResponse.json(matchStreetByAddress(address));
}
