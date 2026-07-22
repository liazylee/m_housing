import "server-only";

import { ensureSeeded } from "../repositories/bootstrap";
import { getRegions, getStreetNames } from "../repositories/LookupRepository";
import { searchStreets } from "../repositories/StreetRepository";

// Street grades are a fixed enum (see StreetProfile.streetGrade), not stored
// as a distinct lookup table.
const streetGrades = ["S", "A", "B", "C", "Watch"] as const;

export type StreetLookupItem = { selectKey: string; name: string; region: string };

export function lookupStreets(query: string, limit = 10): StreetLookupItem[] {
  ensureSeeded();
  return searchStreets(query, limit).map((street) => ({
    selectKey: street.selectKey,
    name: street.name,
    region: street.region
  }));
}

export function lookupRegions(): string[] {
  ensureSeeded();
  return getRegions();
}

// Find the street whose name appears in a free-text address. Prefers the
// longest match so e.g. "Brawny Square" wins over "Brawny" when both match.
export function matchStreetByAddress(address: string): { selectKey: string | null } {
  ensureSeeded();
  const haystack = address.toLowerCase();
  let best: { selectKey: string; name: string } | undefined;
  for (const street of getStreetNames()) {
    const name = street.name.trim().toLowerCase();
    if (name && haystack.includes(name) && (!best || name.length > best.name.trim().length)) {
      best = street;
    }
  }
  return { selectKey: best?.selectKey ?? null };
}

export function lookupStreetGrades(): string[] {
  ensureSeeded();
  return [...streetGrades];
}
