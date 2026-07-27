import "server-only";

import { getMeta } from "../db";
import type { PprComparable, PprRefreshMeta, PprStatsResult } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as PprRepository from "../repositories/PprRepository";
import type { PprListFilters } from "../repositories/PprRepository";
import type { Paged } from "../repositories/pagination";

// ppr_national holds ~800k rows and the "national" scope scans them all
// (~1s of synchronous event-loop time). The table is only written by the
// importer, so memoize per county and clear after each successful refresh.
// The user-editable athlone/westmeath/roscommon scopes stay uncached.
const nationalStatsMemo = new Map<string, PprStatsResult>();

export function clearNationalStatsMemo() {
  nationalStatsMemo.clear();
}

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
  const refreshedAt = getMeta<PprRefreshMeta>("pprRefreshMeta")?.updatedAt ?? null;
  if (scope === "national" || scope.startsWith("county:")) {
    const county = scope === "national" ? "All" : scope.slice("county:".length);
    let stats = nationalStatsMemo.get(county);
    if (!stats) {
      stats = PprRepository.getNationalYearlyStats(county);
      nationalStatsMemo.set(county, stats);
    }
    return { ...stats, refreshedAt };
  }
  return { ...PprRepository.getPprYearlyStats(scope), refreshedAt };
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
