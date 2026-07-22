import "server-only";

import { sqlite } from "../db";
import type { PprComparable, PprStatsResult, PprYearlyStat, StreetProfile } from "../types";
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

export function getPprForStreets(streetKeys: string[]): PprComparable[] {
  if (streetKeys.length === 0) return [];
  const placeholders = streetKeys.map(() => "?").join(",");
  const rows = sqlite.prepare(`
    select data from ppr
    where street_key in (${placeholders})
    order by date desc
  `).all(...streetKeys) as Array<{ data: string }>;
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

const pprVatGrossUpRate = 0.135;

const statsScopeWhere: Record<string, string> = {
  athlone: `(lower(json_extract(data, '$.address')) like '%athlone%' or lower(json_extract(data, '$.address')) like '%monksland%')`,
  westmeath: `json_extract(data, '$.county') = 'Westmeath'`,
  roscommon: `json_extract(data, '$.county') = 'Roscommon'`
};

type YearlyStatRow = { year: string; price: number; excludeFromPrices: boolean; vatExclusive: boolean; isNew: boolean };

// Not-full-market-price rows count toward volume but are excluded from price
// statistics; VAT-exclusive (new build) prices are grossed up so they are
// comparable with second-hand.
function aggregateYearlyStats(rows: YearlyStatRow[]): PprYearlyStat[] {
  const byYear = new Map<string, { prices: number[]; count: number; newCount: number; secondHandCount: number }>();
  for (const row of rows) {
    let bucket = byYear.get(row.year);
    if (!bucket) {
      bucket = { prices: [], count: 0, newCount: 0, secondHandCount: 0 };
      byYear.set(row.year, bucket);
    }
    bucket.count += 1;
    if (row.isNew) bucket.newCount += 1;
    else bucket.secondHandCount += 1;
    if (!row.excludeFromPrices && row.price > 0) {
      bucket.prices.push(row.vatExclusive ? row.price * (1 + pprVatGrossUpRate) : row.price);
    }
  }

  return Array.from(byYear.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, bucket]) => {
      const sorted = bucket.prices.sort((a, b) => a - b);
      return {
        year,
        count: bucket.count,
        newCount: bucket.newCount,
        secondHandCount: bucket.secondHandCount,
        median: quantile(sorted, 0.5),
        p25: quantile(sorted, 0.25),
        p75: quantile(sorted, 0.75)
      };
    });
}

// "New Dwelling house /Apartment" plus the Irish-language "... Nua" rows.
function isNewDescription(description: string | null): boolean {
  const lowered = (description ?? "").toLowerCase();
  return lowered.includes("new") || lowered.includes("nua");
}

// Yearly stats over the street-matched comparables table (Athlone/Westmeath/
// Roscommon scopes).
export function getPprYearlyStats(scope: string): PprStatsResult {
  const where = statsScopeWhere[scope] ?? statsScopeWhere.athlone;
  const rows = sqlite.prepare(`
    select
      substr(date, 1, 4) as year,
      cast(json_extract(data, '$.price') as real) as price,
      json_extract(data, '$.notFullMarketPrice') as nfmp,
      json_extract(data, '$.vatExclusive') as vat,
      json_extract(data, '$.description') as description
    from ppr
    where ${where}
  `).all() as Array<{ year: string; price: number; nfmp: number | null; vat: number | null; description: string | null }>;
  const latestRow = sqlite.prepare(`select max(date) as latest from ppr where ${where}`).get() as { latest: string | null };

  const years = aggregateYearlyStats(rows.map((row) => ({
    year: row.year,
    price: row.price,
    excludeFromPrices: Boolean(row.nfmp),
    vatExclusive: Boolean(row.vat),
    isNew: isNewDescription(row.description)
  })));

  return { scope: statsScopeWhere[scope] ? scope : "athlone", latestDate: latestRow.latest, years };
}

// Yearly stats over the slim nationwide table. county "All" = whole country.
export function getNationalYearlyStats(county: string): PprStatsResult {
  const filtered = county !== "All";
  const whereSql = filtered ? "where county = ?" : "";
  const params = filtered ? [county] : [];
  const rows = sqlite.prepare(`
    select substr(date, 1, 4) as year, price, not_full_market as nfmp, vat_exclusive as vat, is_new as isNew
    from ppr_national ${whereSql}
  `).all(...params) as Array<{ year: string; price: number; nfmp: number; vat: number; isNew: number }>;
  const latestRow = sqlite.prepare(`select max(date) as latest from ppr_national ${whereSql}`).get(...params) as { latest: string | null };

  const years = aggregateYearlyStats(rows.map((row) => ({
    year: row.year,
    price: row.price,
    excludeFromPrices: Boolean(row.nfmp),
    vatExclusive: Boolean(row.vat),
    isNew: Boolean(row.isNew)
  })));

  return { scope: filtered ? `county:${county}` : "national", latestDate: latestRow.latest, years };
}

export function getNationalCounties(): string[] {
  const rows = sqlite.prepare("select distinct county from ppr_national order by county").all() as Array<{ county: string }>;
  return rows.map((row) => row.county);
}

function quantile(sortedValues: number[], q: number): number | null {
  if (sortedValues.length === 0) return null;
  const position = (sortedValues.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedValues[lower];
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (position - lower);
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
