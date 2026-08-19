import "server-only";

import type { SharedRevision, StreetProfile } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as StreetRepository from "../repositories/StreetRepository";
import { deleteDistancesForStreet } from "../repositories/DistanceRepository";
import { getAreaBandStats } from "../repositories/PprRepository";
import { getRevision, listRevisions, recordRevision } from "../repositories/RevisionRepository";
import { buildStreetKey, canonicalCounty, titleCasePlace } from "../streetKey";
import type { StreetListFilters, StreetListResult } from "../repositories/StreetRepository";

export type { StreetListFilters, StreetListResult };

// Thrown for caller mistakes the API maps to 4xx (400 invalid input, 409
// duplicate key or stale edit, 404 unknown street). `existingKey` accompanies
// a duplicate, `current` the freshest profile on a stale edit.
export class StreetServiceError extends Error {
  constructor(public status: 400 | 404 | 409, message: string, public existingKey?: string, public current?: StreetProfile) {
    super(message);
  }
}

// Attach the town/county PPR fallback bands (read-time, from ppr_stats) so
// the UI and the valuation engine can show a reference where the street's
// own sales are thin. Looked up once per (county, town) in the batch.
function withAreaStats<T extends StreetProfile>(streets: T[]): T[] {
  const cache = new Map<string, StreetProfile["areaStats"]>();
  for (const street of streets) {
    if (!street.county) continue;
    const key = `${street.county}/${street.town}`;
    let stats = cache.get(key);
    if (!stats) {
      stats = getAreaBandStats(street.county, street.town);
      cache.set(key, stats);
    }
    if (stats.town || stats.county) street.areaStats = stats;
  }
  return streets;
}

export function getStreets(): StreetProfile[] {
  ensureSeeded();
  return StreetRepository.getStreets();
}

export function listStreets(filters: StreetListFilters): StreetListResult {
  ensureSeeded();
  const result = StreetRepository.listStreets(filters);
  return { ...result, items: withAreaStats(result.items) };
}

export function searchStreets(query: string, limit = 10, scope: { county?: string; town?: string } = {}): StreetProfile[] {
  ensureSeeded();
  return StreetRepository.searchStreets(query, limit, scope);
}

export function getStreetsByKeys(selectKeys: string[]): StreetProfile[] {
  ensureSeeded();
  return withAreaStats(StreetRepository.getStreetsByKeys(selectKeys));
}

export function getStreet(selectKey: string): StreetProfile | undefined {
  ensureSeeded();
  const street = StreetRepository.getStreetData(selectKey);
  return street ? withAreaStats([street])[0] : undefined;
}

export function getStreetCounties(): string[] {
  ensureSeeded();
  return StreetRepository.getStreetCounties();
}

export function getStreetTowns(county: string): string[] {
  ensureSeeded();
  return StreetRepository.getStreetTowns(county);
}

// Normalise the location fields of a submitted profile: canonical county
// spelling, title-cased town/area, trimmed name. Throws 400 on a missing
// name, or a missing/unknown county unless the stored row never had one
// (legacy placeholders stay saveable until someone fills the county in).
function normaliseLocation(input: StreetProfile, allowEmptyCounty = false): StreetProfile {
  // updatedByName is a read-time join; never let a round-tripped copy persist.
  const { updatedByName: _ignored, ...street } = input;
  void _ignored;
  const county = canonicalCounty(street.county ?? "");
  const name = (street.name ?? "").trim();
  if (!county && !(allowEmptyCounty && !(street.county ?? "").trim())) throw new StreetServiceError(400, "county is required");
  if (!name) throw new StreetServiceError(400, "name is required");
  return {
    ...street,
    name,
    county,
    town: titleCasePlace(street.town ?? ""),
    area: titleCasePlace(street.area ?? "") || undefined
  };
}

// Create a street: the key is derived from county/town/name server-side; a
// second street with the same key is a duplicate (409 carries the existing
// key so the UI can open it instead).
export function createStreet(input: StreetProfile, userId: string): StreetProfile {
  ensureSeeded();
  const normalised = normaliseLocation(input);
  const selectKey = buildStreetKey(normalised.county, normalised.town, normalised.name);
  const existing = StreetRepository.getStreetData(selectKey);
  if (existing) throw new StreetServiceError(409, "street already exists", selectKey);
  const now = new Date().toISOString();
  const street: StreetProfile = {
    ...normalised,
    selectKey,
    source: "manual",
    createdBy: userId,
    createdAt: now,
    updatedBy: userId,
    updatedAt: now
  };
  if (street.lat != null && street.lng != null) {
    // Coordinates typed into the create form are a manual pin.
    street.geocodeSource = "manual";
    street.geocodedAt = now;
  }
  StreetRepository.upsertStreet(street);
  recordRevision({ entity: "street", entityKey: selectKey, action: "create", changedBy: userId, before: null, after: street });
  return getStreet(selectKey) ?? street;
}

// Update an existing street. Location fields may change but the key never
// does (keys are referenced by listings, PPR samples and distance caches).
// Every save is journaled with the previous JSON.
// Optimistic concurrency: the client sends the updatedAt it last saw; if
// someone else saved in between the edit is rejected with 409 "stale" and the
// current profile, so the UI can reload instead of silently overwriting.
export function updateStreet(input: StreetProfile, userId: string): StreetProfile {
  ensureSeeded();
  const existing = StreetRepository.getStreetData(input.selectKey);
  if (!existing) throw new StreetServiceError(404, "street not found");
  if ((input.updatedAt ?? null) !== (existing.updatedAt ?? null)) {
    throw new StreetServiceError(409, "stale", undefined, withAreaStats([existing])[0]);
  }
  const normalised = normaliseLocation({ ...input, selectKey: existing.selectKey }, !existing.county);
  const next: StreetProfile = {
    ...normalised,
    source: existing.source ?? "manual",
    createdBy: existing.createdBy,
    createdAt: existing.createdAt,
    updatedBy: userId,
    updatedAt: new Date().toISOString()
  };
  if (existing.lat !== next.lat || existing.lng !== next.lng) {
    // Coordinates changed via the street form: cached distances were measured
    // against the old point, and the new point is a manual override.
    deleteDistancesForStreet(next.selectKey);
    if (next.lat != null && next.lng != null) {
      next.geocodeSource = "manual";
      next.geocodedAt = next.updatedAt;
      delete next.geocodeFailedAt;
    }
  }
  StreetRepository.upsertStreet(next);
  recordRevision({ entity: "street", entityKey: next.selectKey, action: "update", changedBy: userId, before: existing, after: next });
  return getStreet(next.selectKey) ?? next;
}

export function deleteStreet(selectKey: string, userId: string) {
  ensureSeeded();
  const existing = StreetRepository.getStreetData(selectKey);
  if (!existing) return;
  StreetRepository.deleteStreet(selectKey);
  deleteDistancesForStreet(selectKey);
  recordRevision({ entity: "street", entityKey: selectKey, action: "delete", changedBy: userId, before: existing, after: null });
}

export function getStreetRevisions(selectKey: string, limit = 20): SharedRevision[] {
  ensureSeeded();
  return listRevisions("street", selectKey, limit);
}

// Undo a revision by restoring its "before" snapshot (for a delete that is
// the deleted profile, i.e. undelete). Journaled as a new "restore" revision.
export function restoreStreetRevision(selectKey: string, revisionId: number, userId: string): StreetProfile {
  ensureSeeded();
  const revision = getRevision(revisionId);
  if (!revision || revision.entity !== "street" || revision.entityKey !== selectKey) throw new StreetServiceError(404, "revision not found");
  const snapshot = revision.before as StreetProfile | null;
  if (!snapshot) throw new StreetServiceError(400, "nothing to restore");
  const current = StreetRepository.getStreetData(revision.entityKey) ?? null;
  const restored: StreetProfile = {
    ...snapshot,
    selectKey: revision.entityKey,
    updatedBy: userId,
    updatedAt: new Date().toISOString()
  };
  if (current && (current.lat !== restored.lat || current.lng !== restored.lng)) deleteDistancesForStreet(revision.entityKey);
  StreetRepository.upsertStreet(restored);
  recordRevision({ entity: "street", entityKey: revision.entityKey, action: "restore", changedBy: userId, before: current, after: restored });
  return restored;
}
