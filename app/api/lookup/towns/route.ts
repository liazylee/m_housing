import { NextResponse } from "next/server";
import { gazetteerTowns } from "@/lib/gazetteer";
import { lookupTowns } from "@/lib/services/LookupService";
import { getPprTowns } from "@/lib/services/PprService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Towns of one county: from the street catalog by default (filter dropdowns),
// from the PPR sales table with ?from=ppr (market statistics scope picker), or
// the canonical gazetteer with ?from=gazetteer (street editor suggestions).
export function GET(request: Request) {
  const url = new URL(request.url);
  const county = url.searchParams.get("county") ?? "";
  const from = url.searchParams.get("from");
  if (from === "ppr") return NextResponse.json(getPprTowns(county));
  if (from === "gazetteer") return NextResponse.json(gazetteerTowns(county));
  return NextResponse.json(lookupTowns(county));
}
