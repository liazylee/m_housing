import { NextResponse } from "next/server";
import { getPpr, upsertPpr } from "@/lib/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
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
