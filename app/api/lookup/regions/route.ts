import { NextResponse } from "next/server";
import { lookupRegions } from "@/lib/services/LookupService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(lookupRegions());
}
