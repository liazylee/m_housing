import "server-only";

import type { PprComparable } from "../types";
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
