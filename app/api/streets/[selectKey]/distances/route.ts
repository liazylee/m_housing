import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { computeDistances, getDistances } from "@/lib/services/DistanceService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Distances are reported against the calling user's own POIs.
export async function GET(_request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { selectKey } = await context.params;
  const result = getDistances(selectKey, userId);
  if (!result) return NextResponse.json({ error: "street_not_found" }, { status: 404 });
  return NextResponse.json(result);
}

export async function POST(request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { selectKey } = await context.params;
  const url = new URL(request.url);
  const outcome = await computeDistances(selectKey, userId, {
    force: url.searchParams.get("force") === "1",
    regeocode: url.searchParams.get("regeocode") === "1"
  });
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.code }, { status: outcome.code === "street_not_found" ? 404 : 422 });
  }
  return NextResponse.json(outcome.result);
}
