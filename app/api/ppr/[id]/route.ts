import { NextResponse } from "next/server";
import { deletePpr } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  deletePpr(id);
  return NextResponse.json({ ok: true });
}
