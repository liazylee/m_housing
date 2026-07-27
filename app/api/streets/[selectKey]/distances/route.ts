import { NextResponse } from "next/server";
import { computeDistances, getDistances } from "@/lib/services/DistanceService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const { selectKey } = await context.params;
  const result = getDistances(selectKey);
  if (!result) return NextResponse.json({ error: "street_not_found" }, { status: 404 });
  return NextResponse.json(result);
}

export async function POST(request: Request, context: { params: Promise<{ selectKey: string }> }) {
  const { selectKey } = await context.params;
  const url = new URL(request.url);
  const outcome = await computeDistances(selectKey, {
    force: url.searchParams.get("force") === "1",
    regeocode: url.searchParams.get("regeocode") === "1"
  });
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.code }, { status: outcome.code === "street_not_found" ? 404 : 422 });
  }
  return NextResponse.json(outcome.result);
}
