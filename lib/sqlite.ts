import "server-only";

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import type { AppBackup, BuyerSetting, GeneralParams, Listing, PprComparable, StreetProfile } from "./types";
import { defaultBuyerSetting, defaultGeneralParams, defaultPpr, defaultStreets } from "./seed";

type JsonValue = BuyerSetting | GeneralParams | string | boolean;
export type StreetListFilters = {
  region?: string;
  grade?: string;
  beds?: string;
  maxBudget?: number;
  page?: number;
  pageSize?: number;
};
export type StreetListResult = {
  items: StreetProfile[];
  total: number;
  page: number;
  pageSize: number;
};

const dbPath = process.env.SQLITE_DB_PATH ?? path.join(process.cwd(), "data", "athlone-home-assistant.sqlite");
const streetCatalogVersion = "2026-06-29-athlone-street-profiles-v2";
const staleSeedStreetKeys = ["coosan-road", "monksland-estates"];

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.pragma("journal_mode = WAL");

sqlite.exec(`
  create table if not exists meta (
    key text primary key,
    value text not null
  );

  create table if not exists streets (
    select_key text primary key,
    region text not null,
    street_grade text not null,
    data text not null
  );

  create table if not exists ppr (
    id text primary key,
    street_key text not null,
    date text not null,
    data text not null
  );

  create table if not exists listings (
    id text primary key,
    street_key text not null,
    offer_status text not null,
    visit_date text not null,
    data text not null
  );

  create index if not exists idx_listings_visit_date on listings(visit_date);
  create index if not exists idx_listings_status on listings(offer_status);
  create index if not exists idx_listings_street_key on listings(street_key);
  create index if not exists idx_ppr_street_key on ppr(street_key);
  create index if not exists idx_streets_region on streets(region);
`);

export function ensureSeeded() {
  const seeded = getMeta<boolean>("seeded");
  if (seeded) {
    ensureStreetCatalog();
    return;
  }

  const seed = sqlite.transaction(() => {
    setMeta("seeded", true);
    setMeta("streetCatalogVersion", streetCatalogVersion);
    setMeta("buyerSetting", defaultBuyerSetting);
    setMeta("generalParams", defaultGeneralParams);
    setMeta("lastBackupAt", "");
    defaultStreets.forEach((street) => upsertStreet(street));
    defaultPpr.forEach((item) => upsertPpr(item));
  });

  seed();
}

function ensureStreetCatalog() {
  if (getMeta<string>("streetCatalogVersion") === streetCatalogVersion) return;

  const sync = sqlite.transaction(() => {
    defaultStreets.forEach((street) => {
      const existing = getStreetData(street.selectKey);
      upsertStreet({
        ...street,
        buyerNotes: existing?.buyerNotes ?? street.buyerNotes
      });
    });
    staleSeedStreetKeys.forEach((selectKey) => {
      if (hasListingsForStreet(selectKey)) return;
      sqlite.prepare("delete from ppr where street_key = ?").run(selectKey);
      sqlite.prepare("delete from streets where select_key = ?").run(selectKey);
    });
    setMeta("streetCatalogVersion", streetCatalogVersion);
  });

  sync();
}

export function getAppState() {
  ensureSeeded();
  return {
    buyerSetting: getBuyerSetting(),
    generalParams: getGeneralParams(),
    streets: getStreets(),
    ppr: getPpr(),
    listings: getListings(),
    lastBackupAt: getLastBackupAt()
  };
}

export function getBuyerSetting(): BuyerSetting {
  ensureSeeded();
  return getMeta<BuyerSetting>("buyerSetting") ?? defaultBuyerSetting;
}

export function saveBuyerSetting(setting: BuyerSetting) {
  setMeta("buyerSetting", setting);
}

export function getGeneralParams(): GeneralParams {
  ensureSeeded();
  return getMeta<GeneralParams>("generalParams") ?? defaultGeneralParams;
}

export function saveGeneralParams(params: GeneralParams) {
  setMeta("generalParams", params);
}

export function getLastBackupAt(): string {
  ensureSeeded();
  return getMeta<string>("lastBackupAt") ?? "";
}

export function setLastBackupAt(value: string) {
  setMeta("lastBackupAt", value);
}

export function getListings(): Listing[] {
  ensureSeeded();
  const rows = sqlite.prepare("select data from listings order by visit_date desc").all() as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as Listing);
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

export function getStreets(): StreetProfile[] {
  ensureSeeded();
  const rows = sqlite.prepare("select data from streets order by region, select_key").all() as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as StreetProfile);
}

export function listStreets(filters: StreetListFilters): StreetListResult {
  ensureSeeded();
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(Math.max(Math.floor(filters.pageSize ?? 10), 1), 50);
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
  const totalRow = sqlite.prepare(`select count(*) as count from streets ${whereSql}`).get(...params) as { count: number };
  const rows = sqlite.prepare(`
    select data from streets
    ${whereSql}
    order by region, select_key
    limit ? offset ?
  `).all(...params, pageSize, (page - 1) * pageSize) as Array<{ data: string }>;

  return {
    items: rows.map((row) => JSON.parse(row.data) as StreetProfile),
    total: totalRow.count,
    page,
    pageSize
  };
}

export function searchStreets(query: string, limit = 10): StreetProfile[] {
  ensureSeeded();
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const term = `%${query.trim().toLowerCase()}%`;
  const rows = query.trim()
    ? sqlite.prepare(`
        select data from streets
        where lower(select_key) like ? or lower(region) like ? or lower(data) like ?
        order by region, select_key
        limit ?
      `).all(term, term, term, normalizedLimit) as Array<{ data: string }>
    : sqlite.prepare("select data from streets order by region, select_key limit ?").all(normalizedLimit) as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as StreetProfile);
}

function streetGradeValue(grade: string): number {
  return ({ S: 5, A: 4, B: 3, C: 2, Watch: 1 }[grade] ?? 1);
}

function getStreetData(selectKey: string): StreetProfile | undefined {
  const row = sqlite.prepare("select data from streets where select_key = ?").get(selectKey) as { data: string } | undefined;
  return row ? JSON.parse(row.data) as StreetProfile : undefined;
}

function hasListingsForStreet(selectKey: string): boolean {
  const row = sqlite.prepare("select 1 from listings where street_key = ? limit 1").get(selectKey);
  return Boolean(row);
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

export function getPpr(): PprComparable[] {
  ensureSeeded();
  const rows = sqlite.prepare("select data from ppr order by date desc").all() as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as PprComparable);
}

export function getPprForStreet(streetKey: string, limit = 6): PprComparable[] {
  ensureSeeded();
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
  ensureSeeded();
  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
  const term = `%${query.trim().toLowerCase()}%`;
  const rows = query.trim()
    ? sqlite.prepare(`
        select data from ppr
        where lower(id) like ? or lower(street_key) like ? or lower(data) like ?
        order by date desc
        limit ?
      `).all(term, term, term, normalizedLimit) as Array<{ data: string }>
    : sqlite.prepare("select data from ppr order by date desc limit ?").all(normalizedLimit) as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as PprComparable);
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

export function exportBackup(): AppBackup {
  ensureSeeded();
  const exportedAt = new Date().toISOString();
  setLastBackupAt(exportedAt);
  return {
    exportedAt,
    buyerSetting: getBuyerSetting(),
    generalParams: getGeneralParams(),
    streets: getStreets(),
    ppr: getPpr(),
    listings: getListings(),
    lastBackupAt: exportedAt
  };
}

export function importBackup(backup: AppBackup, mode: "replace" | "merge") {
  if (!backup.buyerSetting || !backup.generalParams || !Array.isArray(backup.streets)) {
    throw new Error("Invalid backup file format");
  }

  const importedAt = new Date().toISOString();
  const run = sqlite.transaction(() => {
    setMeta("buyerSetting", backup.buyerSetting);
    setMeta("generalParams", backup.generalParams);
    if (mode === "replace") {
      sqlite.prepare("delete from listings").run();
      sqlite.prepare("delete from ppr").run();
      sqlite.prepare("delete from streets").run();
    }
    backup.streets.forEach((street) => upsertStreet(street));
    (backup.ppr ?? []).forEach((item) => upsertPpr(item));
    (backup.listings ?? []).forEach((listing) => upsertListing(listing));
    setMeta("lastBackupAt", importedAt);
    setMeta("seeded", true);
  });

  run();
}

function getMeta<T>(key: string): T | undefined {
  const row = sqlite.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as T : undefined;
}

function setMeta(key: string, value: JsonValue) {
  sqlite.prepare(`
    insert into meta (key, value)
    values (?, ?)
    on conflict(key) do update set value = excluded.value
  `).run(key, JSON.stringify(value));
}
