import "server-only";

import type { StreetProfile } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as StreetRepository from "../repositories/StreetRepository";
import { deleteDistancesForStreet } from "../repositories/DistanceRepository";
import type { StreetListFilters, StreetListResult } from "../repositories/StreetRepository";

export type { StreetListFilters, StreetListResult };

export function getStreets(): StreetProfile[] {
  ensureSeeded();
  return StreetRepository.getStreets();
}

export function listStreets(filters: StreetListFilters): StreetListResult {
  ensureSeeded();
  return StreetRepository.listStreets(filters);
}

export function searchStreets(query: string, limit = 10): StreetProfile[] {
  ensureSeeded();
  return StreetRepository.searchStreets(query, limit);
}

export function getStreetsByKeys(selectKeys: string[]): StreetProfile[] {
  ensureSeeded();
  return StreetRepository.getStreetsByKeys(selectKeys);
}

export function upsertStreet(street: StreetProfile) {
  ensureSeeded();
  const existing = StreetRepository.getStreetData(street.selectKey);
  const next = { ...street };
  if (existing && (existing.lat !== next.lat || existing.lng !== next.lng)) {
    // Coordinates changed via the street form: cached distances were measured
    // against the old point, and the new point is a manual override.
    deleteDistancesForStreet(next.selectKey);
    if (next.lat != null && next.lng != null) {
      next.geocodeSource = "manual";
      next.geocodedAt = new Date().toISOString();
      delete next.geocodeFailedAt;
    }
  }
  StreetRepository.upsertStreet(next);
}

export function deleteStreet(selectKey: string) {
  ensureSeeded();
  StreetRepository.deleteStreet(selectKey);
  deleteDistancesForStreet(selectKey);
}
