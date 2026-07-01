import "server-only";

import { ensureSeeded } from "../repositories/bootstrap";
import { getRegions } from "../repositories/LookupRepository";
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

export function lookupStreetGrades(): string[] {
  ensureSeeded();
  return [...streetGrades];
}
