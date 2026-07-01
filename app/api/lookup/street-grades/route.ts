import { NextResponse } from "next/server";
import { lookupStreetGrades } from "@/lib/services/LookupService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(lookupStreetGrades());
}
