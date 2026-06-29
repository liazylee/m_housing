import { NextResponse } from "next/server";
import { getAppState } from "@/lib/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getAppState());
}
