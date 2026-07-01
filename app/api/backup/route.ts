import { NextResponse } from "next/server";
import { exportBackup, importBackup } from "@/lib/services/BackupService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(exportBackup());
}

export async function POST(request: Request) {
  const { backup, mode } = await request.json();
  importBackup(backup, mode === "replace" ? "replace" : "merge");
  return NextResponse.json({ ok: true });
}
