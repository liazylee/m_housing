import "server-only";

import { ensureSeeded } from "../repositories/bootstrap";
import { getStreetNames } from "../repositories/LookupRepository";
import { getStreetCounties, getStreetTownIndex, getStreetTowns, searchStreets } from "../repositories/StreetRepository";
import { canonicalCounty, IRISH_COUNTIES, normalizeStreetText } from "../streetKey";
import type { StreetLookupItem } from "../types";

// Street grades are a fixed enum (see StreetProfile.streetGrade), not stored
// as a distinct lookup table.
const streetGrades = ["S", "A", "B", "C", "Watch"] as const;

export type { StreetLookupItem };

export function lookupStreets(query: string, limit = 10, scope: { county?: string; town?: string } = {}, preferCounty?: string): StreetLookupItem[] {
  ensureSeeded();
  return searchStreets(query, limit, scope, canonicalCounty(preferCounty ?? "") || undefined).map((street) => ({
    selectKey: street.selectKey,
    name: street.name,
    county: street.county,
    town: street.town,
    area: street.area
  }));
}

// Counties for filter dropdowns: the fixed list of 26, with the ones that
// currently have streets first so the common picks are on top.
export function lookupCounties(): string[] {
  ensureSeeded();
  const present = new Set(getStreetCounties());
  return [...IRISH_COUNTIES].sort((a, b) => Number(present.has(b)) - Number(present.has(a)) || a.localeCompare(b));
}

export function lookupTowns(county: string): string[] {
  ensureSeeded();
  const canonical = canonicalCounty(county);
  return canonical ? getStreetTowns(canonical) : [];
}

// Pull the county (and, when present, a catalog town) out of a free-text
// address such as "12 The Glen, Coosan, Athlone, Co. Westmeath". Without a
// county in the text, a catalog town still pins the location; a town that
// exists in several counties (Athlone straddles Westmeath/Roscommon) yields
// one candidate per county.
export function parseAddressLocation(address: string): { county: string; town: string; candidates: Array<{ county: string; town: string }> } {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  // 1. An explicit county part ("Co. Westmeath", "Westmeath").
  let county = "";
  for (const part of parts) {
    const hit = canonicalCounty(part);
    if (hit) county = hit;
  }
  // 2. A catalog town, scanned from the general end of the address. "Co. X"
  // style county markers are never towns; a bare county name can be (the
  // importer records "…, Kilkenny" as town Kilkenny).
  const index = getStreetTownIndex().filter((entry) => !county || entry.county === county);
  for (const part of [...parts].reverse()) {
    if (/^(co\.?|county)\s+/i.test(part.trim())) continue;
    const norm = normalizeStreetText(part);
    const hits = index.filter((entry) => normalizeStreetText(entry.town) === norm);
    if (hits.length === 1) return { county: hits[0].county, town: hits[0].town, candidates: hits };
    if (hits.length > 1) return { county: "", town: hits[0].town, candidates: hits };
  }
  // 3. Last resort: a county word anywhere in the text — only in the LAST part,
  // so a street called "Galway Road" does not relocate the address to Galway.
  if (!county && parts.length) {
    const tail = normalizeStreetText(parts[parts.length - 1]);
    county = IRISH_COUNTIES.find((name) => new RegExp(`\\b(co |county )?${name.toLowerCase()}\\b`).test(tail)) ?? "";
  }
  return { county, town: "", candidates: county ? [{ county, town: "" }] : [] };
}

// Find the street whose name appears in a free-text address, scoped to the
// county/town parsed from that address so nationwide duplicates ("Main
// Street") don't cross-match. Irish addresses run specific -> general
// ("5 Hillcourt, Cartrontroy, Athlone"), so the EARLIEST match wins
// (Hillcourt over the townland Cartrontroy); at the same position the
// longer name wins ("Brawny Square" over "Brawny").
export function matchStreetByAddress(address: string): { selectKey: string | null; county: string; town: string } {
  ensureSeeded();
  const { county, town, candidates } = parseAddressLocation(address);
  if (candidates.length === 0) return { selectKey: null, county, town };
  const haystack = normalizeStreetText(address);
  let best: { selectKey: string; position: number; length: number } | undefined;
  for (const candidate of candidates) {
    for (const street of getStreetNames(candidate.county)) {
      if (candidate.town && street.town && street.town !== candidate.town) continue;
      const name = normalizeStreetText(street.name);
      if (!name || name.length < 3 || isGenericStreetName(name)) continue;
      // Normalised names are [a-z0-9 ] only, so no regex escaping is needed.
      const match = new RegExp(`\\b${name}\\b`).exec(haystack);
      if (!match) continue;
      const better = !best || match.index < best.position || (match.index === best.position && name.length > best.length);
      if (better) best = { selectKey: street.selectKey, position: match.index, length: name.length };
    }
  }
  return { selectKey: best?.selectKey ?? null, county, town };
}

// Importer placeholders can be named just "Street" / "Road" / "The" when the
// register address had nothing better; such names must never auto-match.
const genericStreetTokens = new Set([
  "the", "street", "road", "avenue", "park", "court", "drive", "lane", "close", "place", "square", "terrace",
  "green", "grove", "gardens", "heights", "view", "way", "walk", "crescent", "hill", "manor", "meadow", "meadows",
  "mews", "wood", "estate", "house", "cottage", "cottages", "upper", "lower", "north", "south", "east", "west",
  "old", "new", "little", "big", "co", "county", "apartment", "apartments", "block", "unit", "site", "no", "unknown"
]);

export function isGenericStreetName(normalizedName: string): boolean {
  const tokens = normalizedName.split(" ").filter(Boolean);
  return tokens.length === 0 || tokens.every((token) => genericStreetTokens.has(token) || /^\d+[a-z]?$/.test(token));
}

export function lookupStreetGrades(): string[] {
  ensureSeeded();
  return [...streetGrades];
}
