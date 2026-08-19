import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { createPoi, getPois } from "@/lib/services/PoiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POIs are private per user.
export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(getPois(userId));
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const result = await createPoi(body, userId);
  if (!result.ok) {
    return NextResponse.json({ error: result.code }, { status: result.code === "geocode_failed" ? 422 : 400 });
  }
  return NextResponse.json(result.poi);
}
