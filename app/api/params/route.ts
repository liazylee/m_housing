import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { getGeneralParams, saveGeneralParams } from "@/lib/services/SettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(getGeneralParams(userId));
}

export async function PUT(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const params = await request.json();
  saveGeneralParams(userId, params);
  return NextResponse.json(params);
}
