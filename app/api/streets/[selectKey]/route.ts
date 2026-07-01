import { NextResponse } from "next/server";
import { deleteStreet } from "@/lib/services/StreetService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const { selectKey } = await context.params;
  deleteStreet(selectKey);
  return NextResponse.json({ ok: true });
}
