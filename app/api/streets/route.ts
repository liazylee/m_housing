import { NextResponse } from "next/server";
import { getStreets, upsertStreet } from "@/lib/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getStreets());
}

export async function POST(request: Request) {
  const street = await request.json();
  upsertStreet(street);
  return NextResponse.json(street);
}

export async function PUT(request: Request) {
  const street = await request.json();
  upsertStreet(street);
  return NextResponse.json(street);
}
