import "server-only";

import { sqlite } from "../db";
import type { StreetProfile } from "../types";
import { normalizeSearchText, searchScore } from "./search";
import { clampPage, orderDir } from "./pagination";
import { ftsMatchExpression } from "./fts";
import { pprBandPeriodMonths } from "./PprRepository";

// Persistence and querying for street profiles. SQL only.

export type StreetListFilters = {
  county?: string;
  town?: string;
  grade?: string;
  beds?: string;
  maxBudget?: number;
  page?: number;
  pageSize?: number;
  sort?: string;
  order?: string;
  search?: string;
};

// Whitelist of sortable fields -> SQL expression (constant, injection-safe).
// (multi-column entries take the direction on every column, see listStreets)
const streetSortColumns: Record<string, string> = {
  county: "county, town",
  town: "town",
  grade: `case street_grade when 'S' then 5 when 'A' then 4 when 'B' then 3 when 'C' then 2 when 'Watch' then 1 else 0 end`,
  name: "json_extract(data, '$.name')",
  street: "select_key"
};

const defaultOrder = "county, town, json_extract(data, '$.name'), select_key";

export type StreetListResult = {
  items: StreetProfile[];
  total: number;
  page: number;
  pageSize: number;
};

type StreetRow = {
  data: string;
  updated_by_name?: string | null;
  ppr_count_3y?: number | null;
  ppr_median_3y?: number | null;
  ppr_p25_3y?: number | null;
  ppr_p75_3y?: number | null;
  ppr_latest_date?: string | null;
};

// Every read joins the editor's display name so the UI can show provenance
// without a second request, and exposes the importer-maintained PPR band
// columns as `pprStats`; neither is ever written back (see upsertStreet).
const selectStreet = `select s.data, u.name as updated_by_name,
  s.ppr_count_3y, s.ppr_median_3y, s.ppr_p25_3y, s.ppr_p75_3y, s.ppr_latest_date
  from streets s left join users u on u.id = s.updated_by`;

function parseRow(row: StreetRow): StreetProfile {
  const street = JSON.parse(row.data) as StreetProfile;
  delete street.pprStats;
  delete street.areaStats;
  if (row.updated_by_name) street.updatedByName = row.updated_by_name;
  if (row.ppr_count_3y != null || row.ppr_latest_date) {
    street.pprStats = {
      count: row.ppr_count_3y ?? 0,
      median: row.ppr_median_3y ?? null,
      p25: row.ppr_p25_3y ?? null,
      p75: row.ppr_p75_3y ?? null,
      latestDate: row.ppr_latest_date ?? null,
      periodMonths: pprBandPeriodMonths
    };
  }
  return street;
}

function locationSort(a: StreetProfile, b: StreetProfile): number {
  return a.county.localeCompare(b.county) || a.town.localeCompare(b.town) || a.name.localeCompare(b.name) || a.selectKey.localeCompare(b.selectKey);
}

// Name matches outrank matches on other fields: exact name 100, query as
// whole word(s) inside the name 90 ("The Glen", "Glen House" for "glen"),
// substring 85 ("Glenard"); among equal scores the shorter name is the closer
// match.
function streetSearchScore(query: string, street: StreetProfile, preferCounty?: string): number {
  const needle = normalizeSearchText(query);
  const name = normalizeSearchText(street.name);
  const anyScore = searchScore(query, [street.selectKey, street.name, street.town, street.area ?? "", street.county, JSON.stringify(street)]);
  // Soft preference for the buyer's own county: same-name streets there
  // outrank the rest without hiding other counties.
  const bonus = preferCounty && street.county === preferCounty ? 2 : 0;
  if (!needle || !name) return anyScore ? anyScore + bonus : 0;
  if (name === needle) return 100 + bonus;
  if (` ${name} `.includes(` ${needle} `)) return 90 + bonus;
  if (name.includes(needle)) return 85 + bonus;
  return anyScore ? anyScore + bonus : 0;
}

function searchSort(a: { street: StreetProfile; score: number }, b: { street: StreetProfile; score: number }): number {
  return b.score - a.score || a.street.name.length - b.street.name.length || locationSort(a.street, b.street);
}

export function getStreets(): StreetProfile[] {
  const rows = sqlite.prepare(`${selectStreet} order by ${defaultOrder}`).all() as StreetRow[];
  return rows.map(parseRow);
}

export function listStreets(filters: StreetListFilters): StreetListResult {
  const { page, pageSize, offset } = clampPage(filters.page, filters.pageSize, 10, 50);
  const params: Array<string | number> = [];
  const where: string[] = [];

  if (filters.county && filters.county !== "All") {
    where.push("county = ?");
    params.push(filters.county);
  }
  if (filters.town === "Other") {
    // Streets whose town could not be classified (shown as "Other").
    where.push("town = ''");
  } else if (filters.town && filters.town !== "All") {
    where.push("town = ?");
    params.push(filters.town);
  }

  const minGrade = streetGradeValue(filters.grade ?? "Watch");
  where.push(`
    case street_grade
      when 'S' then 5
      when 'A' then 4
      when 'B' then 3
      when 'C' then 2
      when 'Watch' then 1
      else 0
    end >= ?
  `);
  params.push(minGrade);

  if (filters.maxBudget && filters.maxBudget > 0) {
    // Same band the card displays (components/shared/pprBand.ts): manual
    // band high when maintained, else the street's own P75 with >= 3 sales,
    // else the town's, else the county's. Streets with none are excluded.
    where.push(`coalesce(
      nullif(json_extract(s.data, ?), 0),
      case when s.ppr_count_3y >= 3 then s.ppr_p75_3y end,
      (select p75_3y from ppr_stats where scope_type = 'town' and county = s.county and town = s.town and count_3y >= 3),
      (select p75_3y from ppr_stats where scope_type = 'county' and county = s.county and count_3y >= 3)
    ) <= ?`);
    params.push(filters.beds === "4" ? "$.bed4High" : "$.bed3High", filters.maxBudget);
  }

  const whereSql = where.length ? `where ${where.join(" and ")}` : "";

  const searchMatch = filters.search && filters.search.trim() ? ftsMatchExpression(filters.search) : "";
  if (searchMatch) {
    const scope = { county: filters.county !== "All" ? filters.county : undefined, town: filters.town !== "All" ? filters.town : undefined };
    // The bm25 cap would hide graded/budgeted streets, so only cap when no
    // such filter narrows the candidates.
    const capped = minGrade <= 1 && !(filters.maxBudget && filters.maxBudget > 0);
    const rows = sqlite.prepare(`${selectStreet} ${ftsCandidateWhere(whereSql, filters.search as string, scope, capped)}`).all(...params, ...ftsCandidateParams(filters.search as string, scope)) as StreetRow[];
    const scored = rows
      .map(parseRow)
      .map((street) => ({ street, score: streetSearchScore(filters.search as string, street) }))
      .filter((item) => item.score > 0)
      .sort(searchSort);

    return {
      items: scored.slice(offset, offset + pageSize).map((item) => item.street),
      total: scored.length,
      page,
      pageSize
    };
  }

  const sortCol = streetSortColumns[filters.sort ?? ""];
  const dir = orderDir(filters.order);
  const orderSql = sortCol ? `${sortCol.split(", ").map((column) => `${column} ${dir}`).join(", ")}, select_key` : defaultOrder;
  const totalRow = sqlite.prepare(`select count(*) as count from streets s ${whereSql}`).get(...params) as { count: number };
  const rows = sqlite.prepare(`
    ${selectStreet}
    ${whereSql}
    order by ${orderSql}
    limit ? offset ?
  `).all(...params, pageSize, offset) as StreetRow[];

  return {
    items: rows.map(parseRow),
    total: totalRow.count,
    page,
    pageSize
  };
}

// FTS5 pre-filter for free-text search: candidates are the rows whose
// name/town/area/county contain every query token as a prefix (streets_fts is
// kept in sync by triggers), then ranked in memory by streetSearchScore.
// The FTS side is capped at the 500 best-ranked rows (bm25: short names
// that are mostly the query rank first) so a nationwide "main street" still
// surfaces the closest names rather than an alphabetical slice.
function ftsCandidateWhere(whereSql: string, query: string, scope: { county?: string; town?: string } = {}, capped = true): string {
  const match = ftsMatchExpression(query, scope);
  if (!match) return whereSql;
  const clause = capped
    ? "s.rowid in (select rowid from streets_fts where streets_fts match ? order by rank limit 500)"
    : "s.rowid in (select rowid from streets_fts where streets_fts match ?)";
  return whereSql ? `${whereSql} and ${clause}` : `where ${clause}`;
}

function ftsCandidateParams(query: string, scope: { county?: string; town?: string } = {}): string[] {
  const match = ftsMatchExpression(query, scope);
  return match ? [match] : [];
}

// Fuzzy street search, optionally narrowed to a county/town so nationwide
// duplicates ("Main Street") stay manageable.
export function searchStreets(query: string, limit = 10, scope: { county?: string; town?: string } = {}, preferCounty?: string): StreetProfile[] {
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const params: string[] = [];
  const where: string[] = [];
  if (scope.county) {
    where.push("county = ?");
    params.push(scope.county);
  }
  if (scope.town) {
    where.push("town = ?");
    params.push(scope.town);
  }
  const whereSql = where.length ? `where ${where.join(" and ")}` : "";
  if (!query.trim()) {
    const rows = sqlite.prepare(`${selectStreet} ${whereSql} order by ${defaultOrder} limit ?`).all(...params, normalizedLimit) as StreetRow[];
    return rows.map(parseRow);
  }
  // Punctuation-only input has no searchable token: nothing can match, and
  // scanning the whole catalog to find that out is not acceptable.
  if (!ftsMatchExpression(query)) return [];
  const rows = sqlite.prepare(`${selectStreet} ${ftsCandidateWhere(whereSql, query, scope)} order by ${defaultOrder}`).all(...params, ...ftsCandidateParams(query, scope)) as StreetRow[];
  const streets = rows.map(parseRow);

  return streets
    .map((street) => ({ street, score: streetSearchScore(query, street, preferCounty) }))
    .filter((item) => item.score > 0)
    .sort(searchSort)
    .slice(0, normalizedLimit)
    .map((item) => item.street);
}

export function streetGradeValue(grade: string): number {
  return ({ S: 5, A: 4, B: 3, C: 2, Watch: 1 }[grade] ?? 1);
}

export function getStreetsByKeys(selectKeys: string[]): StreetProfile[] {
  if (selectKeys.length === 0) return [];
  const placeholders = selectKeys.map(() => "?").join(",");
  const rows = sqlite.prepare(
    `${selectStreet} where select_key in (${placeholders}) order by ${defaultOrder}`
  ).all(...selectKeys) as StreetRow[];
  return rows.map(parseRow);
}

export function getStreetData(selectKey: string): StreetProfile | undefined {
  const row = sqlite.prepare(`${selectStreet} where select_key = ?`).get(selectKey) as StreetRow | undefined;
  return row ? parseRow(row) : undefined;
}

export function upsertStreet(input: StreetProfile) {
  // updatedByName / pprStats / areaStats are read-time views, never persisted
  // (the ppr_* columns are only written by the importer / PprService).
  const { updatedByName: _ignored, pprStats: _stats, areaStats: _area, ...street } = input;
  void _ignored;
  void _stats;
  void _area;
  sqlite.prepare(`
    insert into streets (select_key, county, town, area, street_grade, source, updated_by, updated_at, data)
    values (@selectKey, @county, @town, @area, @streetGrade, @source, @updatedBy, @updatedAt, @data)
    on conflict(select_key) do update set
      county = excluded.county,
      town = excluded.town,
      area = excluded.area,
      street_grade = excluded.street_grade,
      source = excluded.source,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at,
      data = excluded.data
  `).run({
    selectKey: street.selectKey,
    county: street.county ?? "",
    town: street.town ?? "",
    area: street.area ?? "",
    streetGrade: street.streetGrade,
    source: street.source ?? "manual",
    updatedBy: street.updatedBy ?? null,
    updatedAt: street.updatedAt ?? null,
    data: JSON.stringify(street)
  });
}

export function deleteStreet(selectKey: string) {
  sqlite.prepare("delete from streets where select_key = ?").run(selectKey);
}

// Distinct counties / towns present in the catalog (filter dropdowns).
export function getStreetCounties(): string[] {
  const rows = sqlite.prepare("select distinct county from streets where county <> '' order by county").all() as Array<{ county: string }>;
  return rows.map((row) => row.county);
}

export function getStreetTowns(county: string): string[] {
  const rows = sqlite.prepare("select distinct town from streets where county = ? and town <> '' order by town").all(county) as Array<{ town: string }>;
  return rows.map((row) => row.town);
}

// Every (county, town) pair in the catalog; lets address parsing recover the
// county from a bare town name ("…, Athlone").
export function getStreetTownIndex(): Array<{ county: string; town: string }> {
  return sqlite.prepare("select distinct county, town from streets where county <> '' and town <> '' order by county, town").all() as Array<{ county: string; town: string }>;
}
