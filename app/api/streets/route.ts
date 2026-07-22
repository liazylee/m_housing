import { NextResponse } from "next/server";
import { getStreets, getStreetsByKeys, listStreets, searchStreets, upsertStreet } from "@/lib/services/StreetService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q");
  const limit = Number(url.searchParams.get("limit") ?? 10);
  if (query !== null) {
    return NextResponse.json(searchStreets(query, limit));
  }
  // Repeated ?keys= params so select keys are encoded individually.
  if (url.searchParams.has("keys")) {
    return NextResponse.json(getStreetsByKeys(url.searchParams.getAll("keys").map((key) => key.trim()).filter(Boolean)));
  }

  const hasListFilters = ["region", "grade", "beds", "maxBudget", "page", "pageSize", "sort", "order", "search"].some((key) => url.searchParams.has(key));
  if (!hasListFilters) {
    return NextResponse.json(getStreets());
  }

  return NextResponse.json(listStreets({
    region: url.searchParams.get("region") ?? "All",
    grade: url.searchParams.get("grade") ?? "Watch",
    beds: url.searchParams.get("beds") ?? "3",
    maxBudget: Number(url.searchParams.get("maxBudget") || 0),
    page: Number(url.searchParams.get("page") ?? 1),
    pageSize: Number(url.searchParams.get("pageSize") ?? 10),
    sort: url.searchParams.get("sort") ?? undefined,
    order: url.searchParams.get("order") ?? undefined,
    search: url.searchParams.get("search") ?? undefined
  }));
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
