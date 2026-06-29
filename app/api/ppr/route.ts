import { NextResponse } from "next/server";
import { getPpr, getPprForStreet, searchPpr, upsertPpr } from "@/lib/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q");
  const streetKey = url.searchParams.get("streetKey");
  const limit = Number(url.searchParams.get("limit") ?? 10);
  if (query !== null) {
    return NextResponse.json(searchPpr(query, limit));
  }
  if (streetKey) {
    return NextResponse.json(getPprForStreet(streetKey, limit));
  }
  return NextResponse.json(getPpr());
}

export async function POST(request: Request) {
  const item = await request.json();
  upsertPpr(item);
  return NextResponse.json(item);
}

export async function PUT(request: Request) {
  const item = await request.json();
  upsertPpr(item);
  return NextResponse.json(item);
}
