import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { exportBackup, importBackup } from "@/lib/services/BackupService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(exportBackup(userId));
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { backup, mode } = await request.json();
  importBackup(userId, backup, mode === "replace" ? "replace" : "merge");
  return NextResponse.json({ ok: true });
}
