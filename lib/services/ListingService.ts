import "server-only";

import type { Listing } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as ListingRepository from "../repositories/ListingRepository";
import type { ListingListFilters } from "../repositories/ListingRepository";
import type { Paged } from "../repositories/pagination";

export type { ListingListFilters };

export function getListings(): Listing[] {
  ensureSeeded();
  return ListingRepository.getListings();
}

export function listListings(filters: ListingListFilters): Paged<Listing> {
  ensureSeeded();
  return ListingRepository.listListings(filters);
}

export function upsertListing(listing: Listing) {
  ensureSeeded();
  ListingRepository.upsertListing(listing);
}

export function deleteListing(id: string) {
  ensureSeeded();
  ListingRepository.deleteListing(id);
}
