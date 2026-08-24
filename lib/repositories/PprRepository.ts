import "server-only";

import { sqlite } from "../db";
import type { PprBandStats, PprComparable, PprMonthlyStat, PprStatsResult, PprYearlyStat } from "../types";
import { clampPage, orderDir, type Paged } from "./pagination";
import { ftsMatchExpression } from "./fts";

// Persistence and querying for PPR sales (typed nationwide table). SQL only.

export type PprListFilters = {
  page?: number;
  pageSize?: number;
  street?: string;
  county?: string;
  town?: string;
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
  price: "ppr.price"
};

type PprRow = {
  id: string;
  street_key: string;
  county: string;
  town: string;
  area: string;
  street_name: string;
  address: string;
  eircode: string;
  date: string;
  price: number;
  not_full_market: number;
  vat_exclusive: number;
  is_new: number;
  size_desc: string;
  bedrooms: string;
  notes: string;
  source: string;
  created_by: string | null;
  created_at: string | null;
};

const selectPpr = `select id, street_key, county, town, area, street_name, address, eircode, date, price,
  not_full_market, vat_exclusive, is_new, size_desc, bedrooms, notes, source, created_by, created_at from ppr`;

function parseRow(row: PprRow): PprComparable {
  const bedrooms = row.bedrooms === "3" ? 3 : row.bedrooms === "4" ? 4 : "unknown";
  const item: PprComparable = {
    id: row.id,
    streetKey: row.street_key,
    address: row.address,
    date: row.date,
    price: row.price,
    bedrooms,
    notes: row.notes,
    source: row.source
  };
  if (row.not_full_market) item.notFullMarketPrice = true;
  if (row.vat_exclusive) item.vatExclusive = true;
  if (row.is_new) item.isNew = true;
  if (row.county) item.county = row.county;
  if (row.town) item.town = row.town;
  if (row.area) item.area = row.area;
  if (row.eircode) item.eircode = row.eircode;
  if (row.size_desc) item.sizeDesc = row.size_desc;
  if (row.created_by) item.createdBy = row.created_by;
  if (row.created_at) item.createdAt = row.created_at;
  return item;
}

export function getPpr(): PprComparable[] {
  const rows = sqlite.prepare(`${selectPpr} order by date desc`).all() as PprRow[];
  return rows.map(parseRow);
}

export function getPprById(id: string): PprComparable | undefined {
  const row = sqlite.prepare(`${selectPpr} where id = ?`).get(id) as PprRow | undefined;
  return row ? parseRow(row) : undefined;
}

export function getPprForStreet(streetKey: string, limit = 6): PprComparable[] {
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const rows = sqlite.prepare(`${selectPpr} where street_key = ? order by date desc limit ?`).all(streetKey, normalizedLimit) as PprRow[];
  return rows.map(parseRow);
}

export function getPprForStreets(streetKeys: string[]): PprComparable[] {
  if (streetKeys.length === 0) return [];
  const placeholders = streetKeys.map(() => "?").join(",");
  const rows = sqlite.prepare(`${selectPpr} where street_key in (${placeholders}) order by date desc`).all(...streetKeys) as PprRow[];
  return rows.map(parseRow);
}

// Full-text search over address / street / town / county (FTS5, prefix
// tokens); newest first among matches.
export function searchPpr(query: string, limit = 10): PprComparable[] {
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const match = ftsMatchExpression(query);
  if (!match) {
    const rows = sqlite.prepare(`${selectPpr} order by date desc limit ?`).all(normalizedLimit) as PprRow[];
    return rows.map(parseRow);
  }
  const rows = sqlite.prepare(`
    ${selectPpr}
    where rowid in (select rowid from ppr_fts where ppr_fts match ?)
    order by date desc
    limit ?
  `).all(match, normalizedLimit) as PprRow[];
  return rows.map(parseRow);
}

export function listPpr(filters: PprListFilters): Paged<PprComparable> {
  const { page, pageSize, offset } = clampPage(filters.page, filters.pageSize, 20, 100);
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.street) {
    where.push("ppr.street_key = ?");
    params.push(filters.street);
  }
  if (filters.county && filters.county !== "All") {
    where.push("ppr.county = ?");
    params.push(filters.county);
  }
  if (filters.town && filters.town !== "All") {
    where.push("ppr.town = ?");
    params.push(filters.town);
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
    where.push("ppr.price >= ?");
    params.push(filters.priceMin);
  }
  if (filters.priceMax && filters.priceMax > 0) {
    where.push("ppr.price <= ?");
    params.push(filters.priceMax);
  }
  const match = filters.search && filters.search.trim() ? ftsMatchExpression(filters.search) : "";
  if (match) {
    where.push("ppr.rowid in (select rowid from ppr_fts where ppr_fts match ?)");
    params.push(match);
  }
  const whereSql = where.length ? `where ${where.join(" and ")}` : "";

  const sortCol = pprSortColumns[filters.sort ?? ""] ?? "ppr.date";
  const dir = orderDir(filters.order);
  const totalRow = sqlite.prepare(`select count(*) as count from ppr ${whereSql}`).get(...params) as { count: number };
  const rows = sqlite.prepare(`
    ${selectPpr}
    ${whereSql}
    order by ${sortCol} ${dir}, ppr.id
    limit ? offset ?
  `).all(...params, pageSize, offset) as PprRow[];

  return {
    items: rows.map(parseRow),
    total: totalRow.count,
    page,
    pageSize
  };
}

const pprVatGrossUpRate = 0.135;

type StatRowInput = { ym: string; price: number; excludeFromPrices: boolean; vatExclusive: boolean; isNew: boolean };

type StatBucket = { prices: number[]; count: number; newCount: number; secondHandCount: number };

// "2024-05" -> "2024-06"
function nextMonth(ym: string): string {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}

// Yearly + monthly aggregates in one pass over ym ("YYYY-MM") rows.
// Not-full-market-price rows count toward volume but are excluded from price
// statistics; VAT-exclusive (new build) prices are grossed up so they are
// comparable with second-hand. Months between the first and last sale are
// gap-filled (count 0, null prices) so both charts keep a continuous axis.
function aggregateStats(rows: StatRowInput[]): { years: PprYearlyStat[]; months: PprMonthlyStat[] } {
  const byMonth = new Map<string, StatBucket>();
  const byYear = new Map<string, StatBucket>();
  const bucketOf = (map: Map<string, StatBucket>, key: string) => {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { prices: [], count: 0, newCount: 0, secondHandCount: 0 };
      map.set(key, bucket);
    }
    return bucket;
  };
  for (const row of rows) {
    const monthBucket = bucketOf(byMonth, row.ym);
    const yearBucket = bucketOf(byYear, row.ym.slice(0, 4));
    monthBucket.count += 1;
    yearBucket.count += 1;
    if (row.isNew) {
      monthBucket.newCount += 1;
      yearBucket.newCount += 1;
    } else {
      monthBucket.secondHandCount += 1;
      yearBucket.secondHandCount += 1;
    }
    if (!row.excludeFromPrices && row.price > 0) {
      const price = row.vatExclusive ? row.price * (1 + pprVatGrossUpRate) : row.price;
      monthBucket.prices.push(price);
      yearBucket.prices.push(price);
    }
  }

  const priceStats = (bucket: StatBucket | undefined) => {
    const sorted = (bucket?.prices ?? []).sort((a, b) => a - b);
    return {
      count: bucket?.count ?? 0,
      newCount: bucket?.newCount ?? 0,
      secondHandCount: bucket?.secondHandCount ?? 0,
      median: quantile(sorted, 0.5),
      p25: quantile(sorted, 0.25),
      p75: quantile(sorted, 0.75)
    };
  };

  const years = Array.from(byYear.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, bucket]) => ({ year, ...priceStats(bucket) }));

  const monthKeys = Array.from(byMonth.keys()).sort();
  const months: PprMonthlyStat[] = [];
  if (monthKeys.length > 0) {
    const last = monthKeys[monthKeys.length - 1];
    for (let ym = monthKeys[0]; ym <= last; ym = nextMonth(ym)) {
      months.push({ month: ym, ...priceStats(byMonth.get(ym)) });
    }
  }
  return { years, months };
}

// Parsed scope: national | county:<Name> | town:<County>/<Town> | street:<key>
// | eircode:<RoutingKey> (first 3 Eircode characters, e.g. N37).
export type StatsScope =
  | { kind: "national" }
  | { kind: "county"; county: string }
  | { kind: "town"; county: string; town: string }
  | { kind: "street"; streetKey: string }
  | { kind: "eircode"; routingKey: string };

// The register only started recording Eircodes in spring 2021 (~46% of
// 2021-04 sales, ~75% steady state since 2022), so routing-key scopes clamp
// to that horizon instead of charting near-empty earlier years.
export const pprEircodeSince = "2021-04-01";

export function parseStatsScope(scope: string): StatsScope {
  if (scope.startsWith("county:")) return { kind: "county", county: scope.slice("county:".length) };
  if (scope.startsWith("town:")) {
    const [county, ...rest] = scope.slice("town:".length).split("/");
    return { kind: "town", county, town: rest.join("/") };
  }
  if (scope.startsWith("street:")) return { kind: "street", streetKey: scope.slice("street:".length) };
  if (scope.startsWith("eircode:")) {
    const routingKey = scope.slice("eircode:".length).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
    return { kind: "eircode", routingKey };
  }
  return { kind: "national" };
}

function scopeWhere(scope: StatsScope): { sql: string; params: string[] } {
  switch (scope.kind) {
    case "county": return { sql: "where county = ?", params: [scope.county] };
    case "town": return { sql: "where county = ? and town = ?", params: [scope.county, scope.town] };
    case "street": return { sql: "where street_key = ?", params: [scope.streetKey] };
    // Stored eircodes are uniformly 7 uppercase chars without spaces.
    case "eircode": return { sql: "where substr(eircode, 1, 3) = ? and date >= ?", params: [scope.routingKey, pprEircodeSince] };
    default: return { sql: "", params: [] };
  }
}

// Yearly + monthly stats over the nationwide sales table for one scope.
export function getPprYearlyStats(scope: StatsScope): PprStatsResult {
  const { sql, params } = scopeWhere(scope);
  const rows = sqlite.prepare(`
    select substr(date, 1, 7) as ym, price, not_full_market as nfmp, vat_exclusive as vat, is_new as isNew
    from ppr ${sql}
  `).all(...params) as Array<{ ym: string; price: number; nfmp: number; vat: number; isNew: number }>;
  const latestRow = sqlite.prepare(`select max(date) as latest from ppr ${sql}`).get(...params) as { latest: string | null };

  const { years, months } = aggregateStats(rows.map((row) => ({
    ym: row.ym,
    price: row.price,
    excludeFromPrices: Boolean(row.nfmp),
    vatExclusive: Boolean(row.vat),
    isNew: Boolean(row.isNew)
  })));

  return { scope: formatStatsScope(scope), latestDate: latestRow.latest, years, months };
}

export function formatStatsScope(scope: StatsScope): string {
  switch (scope.kind) {
    case "county": return `county:${scope.county}`;
    case "town": return `town:${scope.county}/${scope.town}`;
    case "street": return `street:${scope.streetKey}`;
    case "eircode": return `eircode:${scope.routingKey}`;
    default: return "national";
  }
}

// Legacy: yearly stats over the slim nationwide table (only until the
// nationwide address-level import has run). county "All" = whole country.
export function hasLegacyNationalTable(): boolean {
  return Boolean(sqlite.prepare("select 1 from sqlite_master where type = 'table' and name = 'ppr_national'").get());
}

export function getLegacyNationalYearlyStats(county: string): PprStatsResult {
  const filtered = county !== "All";
  const whereSql = filtered ? "where county = ?" : "";
  const params = filtered ? [county] : [];
  const rows = sqlite.prepare(`
    select substr(date, 1, 7) as ym, price, not_full_market as nfmp, vat_exclusive as vat, is_new as isNew
    from ppr_national ${whereSql}
  `).all(...params) as Array<{ ym: string; price: number; nfmp: number; vat: number; isNew: number }>;
  const latestRow = sqlite.prepare(`select max(date) as latest from ppr_national ${whereSql}`).get(...params) as { latest: string | null };

  const { years, months } = aggregateStats(rows.map((row) => ({
    ym: row.ym,
    price: row.price,
    excludeFromPrices: Boolean(row.nfmp),
    vatExclusive: Boolean(row.vat),
    isNew: Boolean(row.isNew)
  })));

  return { scope: filtered ? `county:${county}` : "national", latestDate: latestRow.latest, years, months };
}

export function getPprCounties(): string[] {
  const rows = sqlite.prepare("select distinct county from ppr where county <> '' order by county").all() as Array<{ county: string }>;
  return rows.map((row) => row.county);
}

export function getLegacyNationalCounties(): string[] {
  const rows = sqlite.prepare("select distinct county from ppr_national order by county").all() as Array<{ county: string }>;
  return rows.map((row) => row.county);
}

export function getPprTowns(county: string): string[] {
  const rows = sqlite.prepare("select distinct town from ppr where county = ? and town <> '' order by town").all(county) as Array<{ town: string }>;
  return rows.map((row) => row.town);
}

export function quantile(sortedValues: number[], q: number): number | null {
  if (sortedValues.length === 0) return null;
  const position = (sortedValues.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedValues[lower];
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (position - lower);
}

// Trailing-36-month band statistics — the same definition the importer uses
// (scripts/import_ppr.py): window ends at the newest sale in the table,
// not-full-market rows excluded, VAT-exclusive prices grossed up, nominal.
export const pprBandPeriodMonths = 36;

// Window anchor: newest sale in the table, clamped to today so a mistyped
// future date on a manual sample cannot empty every band.
const cutoffSql = `select date(min(max(date), date('now')), '-${pprBandPeriodMonths} months') as cutoff, max(date) as latest from ppr`;

export function computeStreetBandStats(streetKey: string): PprBandStats {
  const cutoffRow = sqlite.prepare(cutoffSql).get() as { cutoff: string | null };
  const rows = cutoffRow.cutoff
    ? sqlite.prepare(`
        select price, vat_exclusive as vat from ppr
        where street_key = ? and date >= ? and price > 0 and not_full_market = 0
      `).all(streetKey, cutoffRow.cutoff) as Array<{ price: number; vat: number }>
    : [];
  const latest = sqlite.prepare("select max(date) as latest from ppr where street_key = ?").get(streetKey) as { latest: string | null };
  const prices = rows.map((row) => (row.vat ? row.price * (1 + pprVatGrossUpRate) : row.price)).sort((a, b) => a - b);
  return {
    count: prices.length,
    median: quantile(prices, 0.5),
    p25: quantile(prices, 0.25),
    p75: quantile(prices, 0.75),
    latestDate: latest.latest,
    periodMonths: pprBandPeriodMonths
  };
}

// Recompute every street's band columns and the town/county ppr_stats table
// in one pass (same definition as computeStreetBandStats / the importer).
// Used after the PPR schema migration and available for maintenance; the
// importer normally does this after each import.
export function recomputeAllBandStats() {
  const cutoffRow = sqlite.prepare(cutoffSql).get() as { cutoff: string | null; latest: string | null };
  type Bucket = { prices: number[]; latest: string | null };
  const streets = new Map<string, Bucket>();
  const towns = new Map<string, Bucket>();
  const counties = new Map<string, Bucket>();
  const bucket = (map: Map<string, Bucket>, key: string) => {
    let entry = map.get(key);
    if (!entry) {
      entry = { prices: [], latest: null };
      map.set(key, entry);
    }
    return entry;
  };
  if (cutoffRow.cutoff) {
    const rows = sqlite.prepare(`
      select street_key, county, town, price, vat_exclusive as vat from ppr
      where date >= ? and price > 0 and not_full_market = 0
    `).iterate(cutoffRow.cutoff) as IterableIterator<{ street_key: string; county: string; town: string; price: number; vat: number }>;
    for (const row of rows) {
      const price = row.vat ? row.price * (1 + pprVatGrossUpRate) : row.price;
      bucket(streets, row.street_key).prices.push(price);
      if (row.county) {
        bucket(counties, row.county).prices.push(price);
        if (row.town) bucket(towns, `${row.county}\u0000${row.town}`).prices.push(price);
      }
    }
  }
  const latestRows = sqlite.prepare("select street_key, county, town, max(date) as latest from ppr group by street_key, county, town").all() as Array<{ street_key: string; county: string; town: string; latest: string }>;
  const later = (a: string | null, b: string) => (!a || b > a ? b : a);
  for (const row of latestRows) {
    const street = bucket(streets, row.street_key);
    street.latest = later(street.latest, row.latest);
    if (row.county) {
      const county = bucket(counties, row.county);
      county.latest = later(county.latest, row.latest);
      if (row.town) {
        const town = bucket(towns, `${row.county}\u0000${row.town}`);
        town.latest = later(town.latest, row.latest);
      }
    }
  }
  const stats = (entry: Bucket): PprBandStats => {
    const sorted = entry.prices.sort((a, b) => a - b);
    return { count: sorted.length, median: quantile(sorted, 0.5), p25: quantile(sorted, 0.25), p75: quantile(sorted, 0.75), latestDate: entry.latest, periodMonths: pprBandPeriodMonths };
  };
  sqlite.transaction(() => {
    sqlite.exec("update streets set ppr_count_3y = null, ppr_median_3y = null, ppr_p25_3y = null, ppr_p75_3y = null, ppr_latest_date = null");
    for (const [key, entry] of streets) saveStreetBandStats(key, stats(entry));
    const now = new Date().toISOString();
    sqlite.exec("delete from ppr_stats");
    const insert = sqlite.prepare("insert into ppr_stats (scope_type, county, town, count_3y, median_3y, p25_3y, p75_3y, latest_date, computed_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const [county, entry] of counties) {
      const value = stats(entry);
      insert.run("county", county, "", value.count, value.median, value.p25, value.p75, value.latestDate, now);
    }
    for (const [key, entry] of towns) {
      const [county, town] = key.split("\u0000");
      const value = stats(entry);
      insert.run("town", county, town, value.count, value.median, value.p25, value.p75, value.latestDate, now);
    }
  })();
}

// Persist a street's band columns (null when the street has no sales at all).
export function saveStreetBandStats(streetKey: string, stats: PprBandStats) {
  const empty = stats.count === 0 && !stats.latestDate;
  sqlite.prepare(`
    update streets set ppr_count_3y = ?, ppr_median_3y = ?, ppr_p25_3y = ?, ppr_p75_3y = ?, ppr_latest_date = ?
    where select_key = ?
  `).run(
    empty ? null : stats.count,
    empty ? null : stats.median,
    empty ? null : stats.p25,
    empty ? null : stats.p75,
    empty ? null : stats.latestDate,
    streetKey
  );
}

// Town/county fallbacks from the importer-maintained ppr_stats table.
export function getAreaBandStats(county: string, town: string): { town?: PprBandStats; county?: PprBandStats } {
  type StatRow = { scope_type: string; county: string; town: string; count_3y: number; median_3y: number | null; p25_3y: number | null; p75_3y: number | null; latest_date: string | null };
  const rows = sqlite.prepare(`
    select scope_type, county, town, count_3y, median_3y, p25_3y, p75_3y, latest_date from ppr_stats
    where (scope_type = 'county' and county = ?) or (scope_type = 'town' and county = ? and town = ?)
  `).all(county, county, town) as StatRow[];
  const result: { town?: PprBandStats; county?: PprBandStats } = {};
  for (const row of rows) {
    const stats: PprBandStats = {
      count: row.count_3y,
      median: row.median_3y,
      p25: row.p25_3y,
      p75: row.p75_3y,
      latestDate: row.latest_date,
      periodMonths: pprBandPeriodMonths,
      label: row.scope_type === "town" ? `${row.town}, Co. ${row.county}` : `Co. ${row.county}`
    };
    if (row.scope_type === "town") result.town = stats;
    else result.county = stats;
  }
  return result;
}

export function upsertPpr(item: PprComparable, location: { county: string; town: string; area: string }) {
  sqlite.prepare(`
    insert into ppr (id, street_key, county, town, area, street_name, address, eircode, date, price,
      not_full_market, vat_exclusive, is_new, size_desc, bedrooms, notes, source, created_by, created_at)
    values (@id, @streetKey, @county, @town, @area, '', @address, @eircode, @date, @price,
      @nfmp, @vat, @isNew, @sizeDesc, @bedrooms, @notes, @source, @createdBy, @createdAt)
    on conflict(id) do update set
      street_key = excluded.street_key,
      county = excluded.county,
      town = excluded.town,
      area = excluded.area,
      address = excluded.address,
      eircode = excluded.eircode,
      date = excluded.date,
      price = excluded.price,
      not_full_market = excluded.not_full_market,
      vat_exclusive = excluded.vat_exclusive,
      is_new = excluded.is_new,
      size_desc = excluded.size_desc,
      bedrooms = excluded.bedrooms,
      notes = excluded.notes,
      source = excluded.source,
      created_by = excluded.created_by,
      created_at = excluded.created_at
  `).run({
    id: item.id,
    streetKey: item.streetKey,
    county: item.county ?? location.county,
    town: item.town ?? location.town,
    area: item.area ?? location.area,
    address: item.address,
    eircode: item.eircode ?? "",
    date: item.date,
    price: item.price,
    nfmp: item.notFullMarketPrice ? 1 : 0,
    vat: item.vatExclusive ? 1 : 0,
    isNew: item.isNew ? 1 : 0,
    sizeDesc: item.sizeDesc ?? "",
    bedrooms: String(item.bedrooms ?? "unknown"),
    notes: item.notes ?? "",
    source: item.source ?? "manual",
    createdBy: item.createdBy ?? null,
    createdAt: item.createdAt ?? null
  });
}

export function deletePpr(id: string) {
  sqlite.prepare("delete from ppr where id = ?").run(id);
}

export function deletePprForStreet(streetKey: string) {
  sqlite.prepare("delete from ppr where street_key = ?").run(streetKey);
}
