import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { deleteListing } from "@/lib/services/ListingService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await context.params;
  deleteListing(userId, id);
  return NextResponse.json({ ok: true });
}
