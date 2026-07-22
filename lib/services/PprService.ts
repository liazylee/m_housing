import "server-only";

import type { PprComparable, PprStatsResult } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as PprRepository from "../repositories/PprRepository";
import type { PprListFilters } from "../repositories/PprRepository";
import type { Paged } from "../repositories/pagination";

export type { PprListFilters };

export function getPpr(): PprComparable[] {
  ensureSeeded();
  return PprRepository.getPpr();
}

export function listPpr(filters: PprListFilters): Paged<PprComparable> {
  ensureSeeded();
  return PprRepository.listPpr(filters);
}

export function getPprForStreet(streetKey: string, limit = 6): PprComparable[] {
  ensureSeeded();
  return PprRepository.getPprForStreet(streetKey, limit);
}

export function getPprForStreets(streetKeys: string[]): PprComparable[] {
  ensureSeeded();
  return PprRepository.getPprForStreets(streetKeys);
}

// scope: athlone/westmeath/roscommon read the street-matched comparables
// table; "national" and "county:<Name>" read the slim nationwide table.
export function getPprYearlyStats(scope: string): PprStatsResult {
  ensureSeeded();
  if (scope === "national") return PprRepository.getNationalYearlyStats("All");
  if (scope.startsWith("county:")) return PprRepository.getNationalYearlyStats(scope.slice("county:".length));
  return PprRepository.getPprYearlyStats(scope);
}

export function getNationalCounties(): string[] {
  ensureSeeded();
  return PprRepository.getNationalCounties();
}

export function searchPpr(query: string, limit = 10): PprComparable[] {
  ensureSeeded();
  return PprRepository.searchPpr(query, limit);
}

export function upsertPpr(item: PprComparable) {
  ensureSeeded();
  PprRepository.upsertPpr(item);
}

export function deletePpr(id: string) {
  ensureSeeded();
  PprRepository.deletePpr(id);
}
