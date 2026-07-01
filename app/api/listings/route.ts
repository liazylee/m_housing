import { NextResponse } from "next/server";
import { getListings, listListings, upsertListing } from "@/lib/services/ListingService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listParamKeys = ["page", "pageSize", "status", "street", "sort", "order", "search"];

export function GET(request: Request) {
  const url = new URL(request.url);
  if (!listParamKeys.some((key) => url.searchParams.has(key))) {
    return NextResponse.json(getListings());
  }

  return NextResponse.json(listListings({
    page: Number(url.searchParams.get("page") ?? 1),
    pageSize: Number(url.searchParams.get("pageSize") ?? 20),
    status: url.searchParams.get("status") ?? undefined,
    street: url.searchParams.get("street") ?? undefined,
    sort: url.searchParams.get("sort") ?? undefined,
    order: url.searchParams.get("order") ?? undefined,
    search: url.searchParams.get("search") ?? undefined
  }));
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
