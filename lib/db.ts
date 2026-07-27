import "server-only";

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import type { BuyerSetting, CsoMeta, GeneralParams, PprRefreshMeta } from "./types";

// SQLite layer: connection, schema, indexes, transactions and low-level
// meta key/value helpers. No entity business logic lives here.

export type JsonValue = BuyerSetting | CsoMeta | GeneralParams | PprRefreshMeta | string | boolean;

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

  -- Slim nationwide PPR rows for market statistics only (no street matching,
  -- no address). Populated/refreshed by scripts/import_ppr.py; excluded from
  -- JSON backups because it is rebuildable from public data.
  create table if not exists ppr_national (
    id text primary key,
    county text not null,
    date text not null,
    price real not null,
    not_full_market integer not null,
    vat_exclusive integer not null,
    is_new integer not null
  );
  create index if not exists idx_ppr_national_county_date on ppr_national(county, date);
  create index if not exists idx_ppr_national_date on ppr_national(date);

  -- Cached CSO series for every HPM08 Eircode area (median_all/median_ftb/
  -- median_new/median_existing) and every HPM09 RPPI region (series 'rppi').
  -- Replaced wholesale on each manual CSO refresh; not part of JSON backups.
  create table if not exists cso_series (
    series text not null,
    area text not null,
    month text not null,
    value real,
    primary key (series, area, month)
  );
  create index if not exists idx_streets_region on streets(region);
  create index if not exists idx_streets_grade on streets(street_grade);

  -- Login accounts (Auth.js Credentials). Passwords are bcrypt hashes; the
  -- first registered account becomes the owner and claims pre-auth data.
  create table if not exists users (
    id text primary key,
    email text not null unique collate nocase,
    password_hash text not null,
    name text not null default '',
    role text not null default 'member',
    created_at text not null
  );

  -- Per-user counterpart of the meta table (buyerSetting, generalParams,
  -- lastBackupAt). Global keys (seeded, csoMeta, ...) stay in meta.
  create table if not exists user_meta (
    user_id text not null,
    key text not null,
    value text not null,
    primary key (user_id, key)
  );

  -- Shared points of interest (campus, workplace, schools...). User-editable,
  -- seeded once from lib/seed.ts; included in JSON backups.
  create table if not exists pois (
    id text primary key,
    data text not null
  );

  -- Cached street->POI travel metrics (Nominatim + OSRM). Derived data,
  -- rebuildable on demand; excluded from JSON backups like cso_series.
  create table if not exists street_distances (
    street_key text not null,
    poi_id text not null,
    computed_at text not null,
    data text not null,
    primary key (street_key, poi_id)
  );
  create index if not exists idx_street_distances_poi on street_distances(poi_id);
`);

// Idempotent column migration (no migration framework): pre-auth listings get
// user_id = '' as the "unclaimed" sentinel until an owner account exists.
const listingColumns = (sqlite.prepare("select name from pragma_table_info('listings')").all() as Array<{ name: string }>)
  .map((column) => column.name);
if (!listingColumns.includes("user_id")) {
  sqlite.exec("alter table listings add column user_id text not null default ''");
}
sqlite.exec("create index if not exists idx_listings_user on listings(user_id)");

// Assign pre-auth ("unclaimed") data to the owner account once one exists.
// Runs at every boot and after owner registration; idempotent, and also covers
// a DB restored from a pre-auth backup after accounts were created.
export function claimLegacyData() {
  const owner = sqlite.prepare("select id from users where role = 'owner'").get() as { id: string } | undefined;
  if (!owner) return;
  sqlite.transaction(() => {
    sqlite.prepare("update listings set user_id = ? where user_id = ''").run(owner.id);
    for (const key of ["buyerSetting", "generalParams", "lastBackupAt"]) {
      const legacy = sqlite.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined;
      if (!legacy) continue;
      sqlite.prepare(`
        insert into user_meta (user_id, key, value) values (?, ?, ?)
        on conflict(user_id, key) do nothing
      `).run(owner.id, key, legacy.value);
      sqlite.prepare("delete from meta where key = ?").run(key);
    }
  })();
}
claimLegacyData();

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

export function getUserMeta<T>(userId: string, key: string): T | undefined {
  const row = sqlite.prepare("select value from user_meta where user_id = ? and key = ?").get(userId, key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as T : undefined;
}

export function setUserMeta(userId: string, key: string, value: JsonValue) {
  sqlite.prepare(`
    insert into user_meta (user_id, key, value)
    values (?, ?, ?)
    on conflict(user_id, key) do update set value = excluded.value
  `).run(userId, key, JSON.stringify(value));
}
