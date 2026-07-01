import { NextResponse } from "next/server";
import { getLastBackupAt } from "@/lib/services/SettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ lastBackupAt: getLastBackupAt() });
}
