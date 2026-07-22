import "server-only";

import { sqlite } from "../db";
import type { StreetProfile } from "../types";
import { searchScore } from "./search";
import { clampPage, orderDir } from "./pagination";

// Persistence and querying for street profiles. SQL only.

export type StreetListFilters = {
  region?: string;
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
const streetSortColumns: Record<string, string> = {
  region: "region",
  grade: `case street_grade when 'S' then 5 when 'A' then 4 when 'B' then 3 when 'C' then 2 when 'Watch' then 1 else 0 end`,
  name: "json_extract(data, '$.name')",
  street: "select_key"
};

export type StreetListResult = {
  items: StreetProfile[];
  total: number;
  page: number;
  pageSize: number;
};

export function getStreets(): StreetProfile[] {
  const rows = sqlite.prepare("select data from streets order by region, select_key").all() as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as StreetProfile);
}

export function listStreets(filters: StreetListFilters): StreetListResult {
  const { page, pageSize, offset } = clampPage(filters.page, filters.pageSize, 10, 50);
  const params: Array<string | number> = [];
  const where: string[] = [];

  if (filters.region && filters.region !== "All") {
    where.push("region = ?");
    params.push(filters.region);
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
    where.push(`json_extract(data, ?) <= ?`);
    params.push(filters.beds === "4" ? "$.bed4High" : "$.bed3High", filters.maxBudget);
  }

  const whereSql = where.length ? `where ${where.join(" and ")}` : "";

  if (filters.search && filters.search.trim()) {
    const rows = sqlite.prepare(`select data from streets ${whereSql}`).all(...params) as Array<{ data: string }>;
    const scored = rows
      .map((row) => JSON.parse(row.data) as StreetProfile)
      .map((street) => ({
        street,
        score: searchScore(filters.search as string, [street.selectKey, street.name, street.region, JSON.stringify(street)])
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.street.region.localeCompare(b.street.region) || a.street.selectKey.localeCompare(b.street.selectKey));

    return {
      items: scored.slice(offset, offset + pageSize).map((item) => item.street),
      total: scored.length,
      page,
      pageSize
    };
  }

  const sortCol = streetSortColumns[filters.sort ?? ""];
  const orderSql = sortCol ? `${sortCol} ${orderDir(filters.order)}, select_key` : "region, select_key";
  const totalRow = sqlite.prepare(`select count(*) as count from streets ${whereSql}`).get(...params) as { count: number };
  const rows = sqlite.prepare(`
    select data from streets
    ${whereSql}
    order by ${orderSql}
    limit ? offset ?
  `).all(...params, pageSize, offset) as Array<{ data: string }>;

  return {
    items: rows.map((row) => JSON.parse(row.data) as StreetProfile),
    total: totalRow.count,
    page,
    pageSize
  };
}

export function searchStreets(query: string, limit = 10): StreetProfile[] {
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const rows = sqlite.prepare("select data from streets order by region, select_key").all() as Array<{ data: string }>;
  const streets = rows.map((row) => JSON.parse(row.data) as StreetProfile);
  if (!query.trim()) return streets.slice(0, normalizedLimit);

  return streets
    .map((street) => ({
      street,
      score: searchScore(query, [
        street.selectKey,
        street.name,
        street.region,
        JSON.stringify(street)
      ])
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.street.region.localeCompare(b.street.region) || a.street.selectKey.localeCompare(b.street.selectKey))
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
    `select data from streets where select_key in (${placeholders}) order by region, select_key`
  ).all(...selectKeys) as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as StreetProfile);
}

export function getStreetData(selectKey: string): StreetProfile | undefined {
  const row = sqlite.prepare("select data from streets where select_key = ?").get(selectKey) as { data: string } | undefined;
  return row ? JSON.parse(row.data) as StreetProfile : undefined;
}

export function upsertStreet(street: StreetProfile) {
  sqlite.prepare(`
    insert into streets (select_key, region, street_grade, data)
    values (@selectKey, @region, @streetGrade, @data)
    on conflict(select_key) do update set
      region = excluded.region,
      street_grade = excluded.street_grade,
      data = excluded.data
  `).run({
    selectKey: street.selectKey,
    region: street.region,
    streetGrade: street.streetGrade,
    data: JSON.stringify(street)
  });
}

export function deleteStreet(selectKey: string) {
  sqlite.prepare("delete from streets where select_key = ?").run(selectKey);
}
