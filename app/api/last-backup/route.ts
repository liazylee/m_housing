import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { getLastBackupAt } from "@/lib/services/SettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ lastBackupAt: getLastBackupAt(userId) });
}
