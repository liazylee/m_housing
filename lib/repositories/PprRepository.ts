import "server-only";

import { sqlite } from "../db";
import type { PprComparable, StreetProfile } from "../types";
import { searchScore } from "./search";
import { clampPage, orderDir, type Paged } from "./pagination";

// Persistence and querying for PPR comparables. SQL only.

export type PprListFilters = {
  page?: number;
  pageSize?: number;
  street?: string;
  dateFrom?: string;
  dateTo?: string;
  priceMin?: number;
  priceMax?: number;
  sort?: string;
  order?: string;
  search?: string;
};

// Whitelist of sortable fields -> SQL expression (constant, injection-safe).
const pprSortColumns: Record<string, string> = {
  date: "ppr.date",
  price: "json_extract(ppr.data, '$.price')"
};

export function getPpr(): PprComparable[] {
  const rows = sqlite.prepare("select data from ppr order by date desc").all() as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as PprComparable);
}

export function getPprForStreet(streetKey: string, limit = 6): PprComparable[] {
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const rows = sqlite.prepare(`
    select data from ppr
    where street_key = ?
    order by date desc
    limit ?
  `).all(streetKey, normalizedLimit) as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as PprComparable);
}

export function searchPpr(query: string, limit = 10): PprComparable[] {
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const rows = sqlite.prepare(`
    select ppr.data as ppr_data, streets.data as street_data
    from ppr
    left join streets on streets.select_key = ppr.street_key
    order by ppr.date desc
  `).all() as Array<{ ppr_data: string; street_data: string | null }>;
  const items = rows.map((row) => ({
    ppr: JSON.parse(row.ppr_data) as PprComparable,
    street: row.street_data ? JSON.parse(row.street_data) as StreetProfile : null
  }));
  if (!query.trim()) return items.slice(0, normalizedLimit).map((item) => item.ppr);

  return items
    .map((item) => ({
      ...item,
      score: searchScore(query, [
        item.ppr.id,
        item.ppr.streetKey,
        item.ppr.address,
        item.ppr.notes ?? "",
        item.street?.selectKey ?? "",
        item.street?.name ?? "",
        item.street?.region ?? ""
      ])
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.ppr.date.localeCompare(a.ppr.date))
    .slice(0, normalizedLimit)
    .map((item) => item.ppr);
}

export function listPpr(filters: PprListFilters): Paged<PprComparable> {
  const { page, pageSize, offset } = clampPage(filters.page, filters.pageSize, 20, 100);
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.street) {
    where.push("ppr.street_key = ?");
    params.push(filters.street);
  }
  if (filters.dateFrom) {
    where.push("ppr.date >= ?");
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    where.push("ppr.date <= ?");
    params.push(filters.dateTo);
  }
  if (filters.priceMin && filters.priceMin > 0) {
    where.push("json_extract(ppr.data, '$.price') >= ?");
    params.push(filters.priceMin);
  }
  if (filters.priceMax && filters.priceMax > 0) {
    where.push("json_extract(ppr.data, '$.price') <= ?");
    params.push(filters.priceMax);
  }
  const whereSql = where.length ? `where ${where.join(" and ")}` : "";

  if (filters.search && filters.search.trim()) {
    const rows = sqlite.prepare(`
      select ppr.data as ppr_data, streets.data as street_data
      from ppr
      left join streets on streets.select_key = ppr.street_key
      ${whereSql}
    `).all(...params) as Array<{ ppr_data: string; street_data: string | null }>;
    const scored = rows
      .map((row) => ({
        ppr: JSON.parse(row.ppr_data) as PprComparable,
        street: row.street_data ? JSON.parse(row.street_data) as StreetProfile : null
      }))
      .map((item) => ({
        ...item,
        score: searchScore(filters.search as string, [
          item.ppr.id,
          item.ppr.streetKey,
          item.ppr.address,
          item.ppr.notes ?? "",
          item.street?.selectKey ?? "",
          item.street?.name ?? "",
          item.street?.region ?? ""
        ])
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.ppr.date.localeCompare(a.ppr.date));

    return {
      items: scored.slice(offset, offset + pageSize).map((item) => item.ppr),
      total: scored.length,
      page,
      pageSize
    };
  }

  const sortCol = pprSortColumns[filters.sort ?? ""] ?? "ppr.date";
  const dir = orderDir(filters.order);
  const totalRow = sqlite.prepare(`select count(*) as count from ppr ${whereSql}`).get(...params) as { count: number };
  const rows = sqlite.prepare(`
    select ppr.data as data from ppr
    ${whereSql}
    order by ${sortCol} ${dir}
    limit ? offset ?
  `).all(...params, pageSize, offset) as Array<{ data: string }>;

  return {
    items: rows.map((row) => JSON.parse(row.data) as PprComparable),
    total: totalRow.count,
    page,
    pageSize
  };
}

export function upsertPpr(item: PprComparable) {
  sqlite.prepare(`
    insert into ppr (id, street_key, date, data)
    values (@id, @streetKey, @date, @data)
    on conflict(id) do update set
      street_key = excluded.street_key,
      date = excluded.date,
      data = excluded.data
  `).run({
    id: item.id,
    streetKey: item.streetKey,
    date: item.date,
    data: JSON.stringify(item)
  });
}

export function deletePpr(id: string) {
  sqlite.prepare("delete from ppr where id = ?").run(id);
}

export function deletePprForStreet(streetKey: string) {
  sqlite.prepare("delete from ppr where street_key = ?").run(streetKey);
}
