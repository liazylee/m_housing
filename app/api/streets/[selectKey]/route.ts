import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth-helpers";
import { deleteStreet, getStreet } from "@/lib/services/StreetService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const { selectKey } = await context.params;
  const street = getStreet(selectKey);
  if (!street) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(street);
}

// Shared data: only the owner account may delete a street profile.
export async function DELETE(_request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "owner") return NextResponse.json({ error: "owner only" }, { status: 403 });
  const { selectKey } = await context.params;
  deleteStreet(selectKey, user.id);
  return NextResponse.json({ ok: true });
}
