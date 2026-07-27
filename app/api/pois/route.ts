import { NextResponse } from "next/server";
import { createPoi, getPois } from "@/lib/services/PoiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getPois());
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const result = await createPoi(body);
  if (!result.ok) {
    return NextResponse.json({ error: result.code }, { status: result.code === "geocode_failed" ? 422 : 400 });
  }
  return NextResponse.json(result.poi);
}
