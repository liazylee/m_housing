import { NextResponse } from "next/server";
import { getStreetRevisions } from "@/lib/services/StreetService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Change history of one street profile (newest first).
export async function GET(request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const { selectKey } = await context.params;
  const limit = Number(new URL(request.url).searchParams.get("limit") ?? 20);
  return NextResponse.json(getStreetRevisions(selectKey, limit));
}
