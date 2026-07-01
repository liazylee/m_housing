import { NextResponse } from "next/server";
import { lookupStreets } from "@/lib/services/LookupService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const limit = Number(url.searchParams.get("limit") ?? 10);
  return NextResponse.json(lookupStreets(query, limit));
}
