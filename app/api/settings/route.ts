import { NextResponse } from "next/server";
import { getBuyerSetting, saveBuyerSetting } from "@/lib/services/SettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getBuyerSetting());
}

export async function PUT(request: Request) {
  const setting = await request.json();
  saveBuyerSetting(setting);
  return NextResponse.json(setting);
}
