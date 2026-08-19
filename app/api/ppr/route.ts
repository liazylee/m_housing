import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth-helpers";
import { getPprForStreet, getPprForStreets, listPpr, PprServiceError, searchPpr, upsertPpr } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listParamKeys = ["page", "pageSize", "street", "county", "town", "dateFrom", "dateTo", "priceMin", "priceMax", "sort", "order", "search"];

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
      county: url.searchParams.get("county") ?? undefined,
      town: url.searchParams.get("town") ?? undefined,
      dateFrom: url.searchParams.get("dateFrom") ?? undefined,
      dateTo: url.searchParams.get("dateTo") ?? undefined,
      priceMin: Number(url.searchParams.get("priceMin") || 0),
      priceMax: Number(url.searchParams.get("priceMax") || 0),
      sort: url.searchParams.get("sort") ?? undefined,
      order: url.searchParams.get("order") ?? undefined,
      search: url.searchParams.get("search") ?? undefined
    }));
  }
  // No selector at all: the nationwide table is far too large to dump, so
  // answer with the first page of the newest sales instead.
  return NextResponse.json(listPpr({ page: 1, pageSize: 20 }));
}

function serviceError(error: unknown) {
  if (error instanceof PprServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
  throw error;
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const item = await request.json();
  try {
    return NextResponse.json(upsertPpr(item, user.id));
  } catch (error) {
    return serviceError(error);
  }
}

export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const item = await request.json();
  try {
    return NextResponse.json(upsertPpr(item, user.id));
  } catch (error) {
    return serviceError(error);
  }
}
