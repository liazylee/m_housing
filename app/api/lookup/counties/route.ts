import { NextResponse } from "next/server";
import { getNationalCounties } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getNationalCounties());
}
