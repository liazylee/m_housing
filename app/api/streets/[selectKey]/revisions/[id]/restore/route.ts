import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth-helpers";
import { restoreStreetRevision, StreetServiceError } from "@/lib/services/StreetService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Undo a revision: restores the profile as it was before that change.
export async function POST(_request: Request, context: { params: Promise<{ selectKey: string; id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { selectKey, id } = await context.params;
  try {
    return NextResponse.json(restoreStreetRevision(selectKey, Number(id), user.id));
  } catch (error) {
    if (error instanceof StreetServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
