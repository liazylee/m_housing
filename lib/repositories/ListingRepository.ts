import "server-only";

import { sqlite } from "../db";
import type { Listing } from "../types";
import { searchScore } from "./search";
import { clampPage, orderDir, type Paged } from "./pagination";

// Persistence for listings. SQL only.

export type ListingListFilters = {
  page?: number;
  pageSize?: number;
  status?: string;
  street?: string;
  sort?: string;
  order?: string;
  search?: string;
};

// Whitelist of sortable fields -> SQL expression. Values are constants, never
// user input, so they are safe to interpolate.
const listingSortColumns: Record<string, string> = {
  visitDate: "visit_date",
  offerStatus: "offer_status",
  street: "street_key",
  listingPrice: "json_extract(data, '$.listingPrice')",
  askingPrice: "json_extract(data, '$.listingPrice')",
  createdAt: "json_extract(data, '$.createdAt')"
};

export function getListings(): Listing[] {
  const rows = sqlite.prepare("select data from listings order by visit_date desc").all() as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as Listing);
}

export function listListings(filters: ListingListFilters): Paged<Listing> {
  const { page, pageSize, offset } = clampPage(filters.page, filters.pageSize, 20, 100);
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.status) {
    where.push("offer_status = ?");
    params.push(filters.status);
  }
  if (filters.street) {
    where.push("street_key = ?");
    params.push(filters.street);
  }
  const whereSql = where.length ? `where ${where.join(" and ")}` : "";

  if (filters.search && filters.search.trim()) {
    const rows = sqlite.prepare(`select data from listings ${whereSql}`).all(...params) as Array<{ data: string }>;
    const scored = rows
      .map((row) => JSON.parse(row.data) as Listing)
      .map((listing) => ({
        listing,
        score: searchScore(filters.search as string, [
          listing.address,
          listing.propertyType,
          listing.description ?? "",
          listing.ber,
          listing.streetKey
        ])
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.listing.visitDate.localeCompare(a.listing.visitDate));

    return {
      items: scored.slice(offset, offset + pageSize).map((item) => item.listing),
      total: scored.length,
      page,
      pageSize
    };
  }

  const sortCol = listingSortColumns[filters.sort ?? ""] ?? "visit_date";
  const dir = orderDir(filters.order);
  const totalRow = sqlite.prepare(`select count(*) as count from listings ${whereSql}`).get(...params) as { count: number };
  const rows = sqlite.prepare(`
    select data from listings
    ${whereSql}
    order by ${sortCol} ${dir}
    limit ? offset ?
  `).all(...params, pageSize, offset) as Array<{ data: string }>;

  return {
    items: rows.map((row) => JSON.parse(row.data) as Listing),
    total: totalRow.count,
    page,
    pageSize
  };
}

export function upsertListing(listing: Listing) {
  sqlite.prepare(`
    insert into listings (id, street_key, offer_status, visit_date, data)
    values (@id, @streetKey, @offerStatus, @visitDate, @data)
    on conflict(id) do update set
      street_key = excluded.street_key,
      offer_status = excluded.offer_status,
      visit_date = excluded.visit_date,
      data = excluded.data
  `).run({
    id: listing.id,
    streetKey: listing.streetKey,
    offerStatus: listing.offerStatus,
    visitDate: listing.visitDate,
    data: JSON.stringify(listing)
  });
}

export function deleteListing(id: string) {
  sqlite.prepare("delete from listings where id = ?").run(id);
}

export function hasListingsForStreet(selectKey: string): boolean {
  const row = sqlite.prepare("select 1 from listings where street_key = ? limit 1").get(selectKey);
  return Boolean(row);
}
