import "server-only";

import { getMeta } from "../db";
import type { PprComparable, PprRefreshMeta, PprStatsResult } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as PprRepository from "../repositories/PprRepository";
import type { PprListFilters } from "../repositories/PprRepository";
import type { Paged } from "../repositories/pagination";
import { recordRevision } from "../repositories/RevisionRepository";
import { getStreetData } from "../repositories/StreetRepository";

// The nationwide sales table holds ~800k rows and the "national" scope scans
// them all (~1s of synchronous event-loop time). The table is only written by
// the importer (plus rare manual samples), so memoize per scope and clear
// after each successful refresh / manual write.
// Entries are stamped with the importer's meta.pprStatsVersion / pprCatalog
// so a full import run outside the app (CLI on the server) invalidates them.
const statsMemo = new Map<string, { stamp: string; stats: PprStatsResult }>();

export function clearNationalStatsMemo() {
  statsMemo.clear();
}

function statsStamp(): string {
  return `${getMeta<string>("pprStatsVersion") ?? ""}|${getMeta<string>("pprCatalog") ?? ""}`;
}

// Thrown for caller mistakes the API maps to 4xx.
export class PprServiceError extends Error {
  constructor(public status: 400 | 409, message: string) {
    super(message);
  }
}

export type { PprListFilters };

// True once scripts/import_ppr.py --full has loaded every county with
// addresses; before that national/county statistics still come from the
// legacy slim ppr_national table.
export function hasNationwidePpr(): boolean {
  return getMeta<string>("pprCatalog") === "nationwide-v1" || !PprRepository.hasLegacyNationalTable();
}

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

// scope: national | county:<Name> | town:<County>/<Town> | street:<key>
// | eircode:<RoutingKey>. national/county fall back to the legacy slim table
// until the nationwide address-level import has run.
export function getPprYearlyStats(scopeText: string): PprStatsResult {
  ensureSeeded();
  const refreshedAt = getMeta<PprRefreshMeta>("pprRefreshMeta")?.updatedAt ?? null;
  const scope = PprRepository.parseStatsScope(scopeText);
  const key = PprRepository.formatStatsScope(scope);
  const stamp = statsStamp();
  const cached = statsMemo.get(key);
  let stats = cached && cached.stamp === stamp ? cached.stats : undefined;
  if (!stats) {
    const useLegacy = !hasNationwidePpr() && (scope.kind === "national" || scope.kind === "county");
    stats = useLegacy
      ? PprRepository.getLegacyNationalYearlyStats(scope.kind === "county" ? scope.county : "All")
      : PprRepository.getPprYearlyStats(scope);
    statsMemo.set(key, { stamp, stats });
  }
  return { ...stats, refreshedAt };
}

export function getNationalCounties(): string[] {
  ensureSeeded();
  return hasNationwidePpr() ? PprRepository.getPprCounties() : PprRepository.getLegacyNationalCounties();
}

export function getPprTowns(county: string): string[] {
  ensureSeeded();
  return PprRepository.getPprTowns(county);
}

export function searchPpr(query: string, limit = 10): PprComparable[] {
  ensureSeeded();
  return PprRepository.searchPpr(query, limit);
}

// User-added samples are stamped source="manual" + creator and inherit
// county/town/area from their street; importer rows keep their own source.
// Every write/delete is journaled and refreshes the street's default band.
export function upsertPpr(item: PprComparable, userId: string) {
  ensureSeeded();
  const today = new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date) || item.date > today || item.date < "1990-01-01") {
    throw new PprServiceError(400, "date must be a past date (YYYY-MM-DD, 1990 or later)");
  }
  if (!(item.price > 0)) throw new PprServiceError(400, "price must be positive");
  const existing = PprRepository.getPprById(item.id);
  if (existing && existing.source === "ppr") throw new PprServiceError(409, "register rows cannot be edited");
  const street = getStreetData(item.streetKey);
  const next: PprComparable = {
    ...item,
    source: existing?.source ?? item.source ?? "manual",
    createdBy: existing?.createdBy ?? userId,
    createdAt: existing?.createdAt ?? new Date().toISOString()
  };
  PprRepository.upsertPpr(next, { county: street?.county ?? "", town: street?.town ?? "", area: street?.area ?? "" });
  recordRevision({ entity: "ppr", entityKey: next.id, action: existing ? "update" : "create", changedBy: userId, before: existing ?? null, after: next });
  refreshStreetBand(next.streetKey);
  if (existing && existing.streetKey !== next.streetKey) refreshStreetBand(existing.streetKey);
  return next;
}

// Register rows (source "ppr") are facts the importer would re-create on the
// next refresh, so only user/seed samples can be deleted.
export function deletePpr(id: string, userId: string) {
  ensureSeeded();
  const existing = PprRepository.getPprById(id);
  if (!existing) return;
  if (existing.source === "ppr") throw new PprServiceError(409, "register rows cannot be deleted");
  PprRepository.deletePpr(id);
  recordRevision({ entity: "ppr", entityKey: id, action: "delete", changedBy: userId, before: existing, after: null });
  refreshStreetBand(existing.streetKey);
}

// Recompute one street's trailing-36-month band after a manual sample write
// (the importer does the same for every street after each import).
function refreshStreetBand(streetKey: string) {
  statsMemo.clear();
  if (!streetKey || !getStreetData(streetKey)) return;
  PprRepository.saveStreetBandStats(streetKey, PprRepository.computeStreetBandStats(streetKey));
}
