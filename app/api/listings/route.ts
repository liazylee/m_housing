import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/auth-helpers";
import { getListings, listListings, upsertListing } from "@/lib/services/ListingService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listParamKeys = ["page", "pageSize", "status", "street", "sort", "order", "search"];

export async function GET(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  if (!listParamKeys.some((key) => url.searchParams.has(key))) {
    return NextResponse.json(getListings(userId));
  }

  return NextResponse.json(listListings(userId, {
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
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const listing = await request.json();
  upsertListing(userId, listing);
  return NextResponse.json(listing);
}

export async function PUT(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const listing = await request.json();
  upsertListing(userId, listing);
  return NextResponse.json(listing);
}
