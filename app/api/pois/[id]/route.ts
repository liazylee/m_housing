import { NextResponse } from "next/server";
import { deletePoi, updatePoi } from "@/lib/services/PoiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const result = updatePoi(id, body);
  if (!result.ok) {
    return NextResponse.json({ error: result.code }, { status: result.code === "not_found" ? 404 : 400 });
  }
  return NextResponse.json(result.poi);
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!deletePoi(id)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
