import "server-only";

import type { Listing } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as ListingRepository from "../repositories/ListingRepository";
import type { ListingListFilters } from "../repositories/ListingRepository";
import type { Paged } from "../repositories/pagination";

export type { ListingListFilters };

export function getListings(userId: string): Listing[] {
  ensureSeeded();
  return ListingRepository.getListings(userId);
}

export function listListings(userId: string, filters: ListingListFilters): Paged<Listing> {
  ensureSeeded();
  return ListingRepository.listListings(userId, filters);
}

export function upsertListing(userId: string, listing: Listing) {
  ensureSeeded();
  ListingRepository.upsertListing(userId, listing);
}

export function deleteListing(userId: string, id: string) {
  ensureSeeded();
  ListingRepository.deleteListing(userId, id);
}
