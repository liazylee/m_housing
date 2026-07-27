import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { getBuyerSetting, saveBuyerSetting } from "@/lib/services/SettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(getBuyerSetting(userId));
}

export async function PUT(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const setting = await request.json();
  saveBuyerSetting(userId, setting);
  return NextResponse.json(setting);
}
