import { NextResponse } from "next/server";
import { getListings, upsertListing } from "@/lib/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getListings());
}

export async function POST(request: Request) {
  const listing = await request.json();
  upsertListing(listing);
  return NextResponse.json(listing);
}

export async function PUT(request: Request) {
  const listing = await request.json();
  upsertListing(listing);
  return NextResponse.json(listing);
}
