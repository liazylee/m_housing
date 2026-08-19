import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth-helpers";
import { createStreet, getStreetsByKeys, listStreets, searchStreets, StreetServiceError, updateStreet } from "@/lib/services/StreetService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q");
  const limit = Number(url.searchParams.get("limit") ?? 10);
  if (query !== null) {
    return NextResponse.json(searchStreets(query, limit, {
      county: url.searchParams.get("county") ?? undefined,
      town: url.searchParams.get("town") ?? undefined
    }));
  }
  // Repeated ?keys= params so select keys are encoded individually.
  if (url.searchParams.has("keys")) {
    return NextResponse.json(getStreetsByKeys(url.searchParams.getAll("keys").map((key) => key.trim()).filter(Boolean)));
  }

  // No selector at all falls through to the first page of the list: the
  // nationwide catalog (~200k profiles) is never served wholesale.
  return NextResponse.json(listStreets({
    county: url.searchParams.get("county") ?? "All",
    town: url.searchParams.get("town") ?? "All",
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

function serviceError(error: unknown) {
  if (error instanceof StreetServiceError) {
    return NextResponse.json({ error: error.message, existingKey: error.existingKey, current: error.current }, { status: error.status });
  }
  throw error;
}

// Create: the server derives selectKey from county/town/name; 409 (with
// existingKey) when that street already exists.
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const street = await request.json();
  try {
    return NextResponse.json(createStreet(street, user.id));
  } catch (error) {
    return serviceError(error);
  }
}

// Update an existing street (404 if unknown; 409 "stale" + current profile
// when the sent updatedAt is older than the stored one). Provenance is
// stamped server-side.
export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const street = await request.json();
  try {
    return NextResponse.json(updateStreet(street, user.id));
  } catch (error) {
    return serviceError(error);
  }
}
