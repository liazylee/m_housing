import "server-only";

import type { StreetProfile } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as StreetRepository from "../repositories/StreetRepository";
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
  StreetRepository.upsertStreet(street);
}

export function deleteStreet(selectKey: string) {
  ensureSeeded();
  StreetRepository.deleteStreet(selectKey);
}
