import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth-helpers";
import { deletePpr, PprServiceError } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shared data: only the owner account may delete a sale record.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "owner") return NextResponse.json({ error: "owner only" }, { status: 403 });
  const { id } = await context.params;
  try {
    deletePpr(id, user.id);
  } catch (error) {
    if (error instanceof PprServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
  return NextResponse.json({ ok: true });
}
