import { NextResponse } from "next/server";
import { getGeneralParams, saveGeneralParams } from "@/lib/services/SettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getGeneralParams());
}

export async function PUT(request: Request) {
  const params = await request.json();
  saveGeneralParams(params);
  return NextResponse.json(params);
}
