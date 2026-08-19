import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { deletePoi, updatePoi } from "@/lib/services/PoiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const result = updatePoi(id, body, userId);
  if (!result.ok) {
    return NextResponse.json({ error: result.code }, { status: result.code === "not_found" ? 404 : 400 });
  }
  return NextResponse.json(result.poi);
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await context.params;
  if (!deletePoi(id, userId)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
