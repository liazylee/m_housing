import { NextResponse } from "next/server";
import { getPpr, getPprForStreet, getPprForStreets, listPpr, searchPpr, upsertPpr } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listParamKeys = ["page", "pageSize", "street", "dateFrom", "dateTo", "priceMin", "priceMax", "sort", "order", "search"];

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
  // Repeated ?streetKeys= params so street keys are encoded individually.
  if (url.searchParams.has("streetKeys")) {
    return NextResponse.json(getPprForStreets(url.searchParams.getAll("streetKeys").map((key) => key.trim()).filter(Boolean)));
  }
  if (listParamKeys.some((key) => url.searchParams.has(key))) {
    return NextResponse.json(listPpr({
      page: Number(url.searchParams.get("page") ?? 1),
      pageSize: Number(url.searchParams.get("pageSize") ?? 20),
      street: url.searchParams.get("street") ?? undefined,
      dateFrom: url.searchParams.get("dateFrom") ?? undefined,
      dateTo: url.searchParams.get("dateTo") ?? undefined,
      priceMin: Number(url.searchParams.get("priceMin") || 0),
      priceMax: Number(url.searchParams.get("priceMax") || 0),
      sort: url.searchParams.get("sort") ?? undefined,
      order: url.searchParams.get("order") ?? undefined,
      search: url.searchParams.get("search") ?? undefined
    }));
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
