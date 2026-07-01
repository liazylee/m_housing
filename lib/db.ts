import "server-only";

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import type { BuyerSetting, GeneralParams } from "./types";

// SQLite layer: connection, schema, indexes, transactions and low-level
// meta key/value helpers. No entity business logic lives here.

export type JsonValue = BuyerSetting | GeneralParams | string | boolean;

const dbPath = process.env.SQLITE_DB_PATH ?? path.join(process.cwd(), "data", "athlone-home-assistant.sqlite");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const sqlite = new Database(dbPath);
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
  create index if not exists idx_ppr_date on ppr(date);
  create index if not exists idx_streets_region on streets(region);
  create index if not exists idx_streets_grade on streets(street_grade);
`);

export function getMeta<T>(key: string): T | undefined {
  const row = sqlite.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as T : undefined;
}

export function setMeta(key: string, value: JsonValue) {
  sqlite.prepare(`
    insert into meta (key, value)
    values (?, ?)
    on conflict(key) do update set value = excluded.value
  `).run(key, JSON.stringify(value));
}
