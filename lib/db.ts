import "server-only";

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import type { BuyerSetting, CsoMeta, GeneralParams, PprRefreshMeta, StreetProfile } from "./types";
import { defaultStreets, legacySeedStreetKeys } from "./seed";
import { buildStreetKey, normalizeStreetText, titleCasePlace } from "./streetKey";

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

  -- Shared street catalog, nationwide. select_key = "<county>--<town>--<street>"
  -- slugs (lib/streetKey.ts); county/town/area/source/updated_* are promoted
  -- from the JSON for filtering; data holds the full StreetProfile.
  create table if not exists streets (
    select_key text primary key,
    county text not null default '',
    town text not null default '',
    area text not null default '',
    street_grade text not null,
    source text not null default 'manual',
    updated_by text,
    updated_at text,
    ppr_count_3y integer,
    ppr_median_3y real,
    ppr_p25_3y real,
    ppr_p75_3y real,
    ppr_latest_date text,
    data text not null
  );

  -- Journal of every change to shared rows (streets today; ppr/pois may join):
  -- full before/after JSON so any edit can be reviewed or restored.
  create table if not exists revisions (
    id integer primary key autoincrement,
    entity text not null,
    entity_key text not null,
    action text not null,
    changed_by text not null,
    changed_at text not null,
    before text,
    after text
  );
  create index if not exists idx_revisions_entity on revisions(entity, entity_key, id);

  -- PPR sales, nationwide, one typed row per sale (no JSON blob). Importer
  -- rows (source 'ppr') are replaced month by month by scripts/import_ppr.py;
  -- user samples ('manual') and starter samples ('seed') are kept.
  create table if not exists ppr (
    id text primary key,
    street_key text not null,
    county text not null default '',
    town text not null default '',
    area text not null default '',
    street_name text not null default '',
    address text not null default '',
    eircode text not null default '',
    date text not null,
    price real not null default 0,
    not_full_market integer not null default 0,
    vat_exclusive integer not null default 0,
    is_new integer not null default 0,
    size_desc text not null default '',
    bedrooms text not null default 'unknown',
    notes text not null default '',
    source text not null default 'ppr',
    created_by text,
    created_at text
  );

  -- Trailing-36-month price bands per town / county (street bands live on the
  -- streets row). Rebuilt by the importer; scope_type 'town' | 'county'.
  create table if not exists ppr_stats (
    scope_type text not null,
    county text not null,
    town text not null default '',
    count_3y integer not null,
    median_3y real,
    p25_3y real,
    p75_3y real,
    latest_date text,
    computed_at text not null,
    primary key (scope_type, county, town)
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
  -- ppr indexes are created after migratePprV2() below (the pre-v2 table
  -- lacks the county/town columns).

  -- (legacy ppr_national is created below, only until the nationwide import)

  -- Cached CSO series for every HPM08 Eircode area (median_all/median_ftb/
  -- median_new/median_existing) and every HPM09 RPPI region (series 'rppi').
  -- Replaced wholesale on each manual CSO refresh.
  create table if not exists cso_series (
    series text not null,
    area text not null,
    month text not null,
    value real,
    primary key (series, area, month)
  );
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

  -- Per-user counterpart of the meta table (buyerSetting, generalParams).
  -- Global keys (seeded, csoMeta, ...) stay in meta.
  create table if not exists user_meta (
    user_id text not null,
    key text not null,
    value text not null,
    primary key (user_id, key)
  );

  -- Points of interest (campus, workplace, schools...), private per user
  -- (user_id column added by migration below); the Athlone seed rows go to
  -- the owner account.
  create table if not exists pois (
    id text primary key,
    data text not null
  );

  -- Cached street->POI travel metrics (Nominatim + OSRM). Derived data,
  -- rebuildable on demand.
  create table if not exists street_distances (
    street_key text not null,
    poi_id text not null,
    computed_at text not null,
    data text not null,
    primary key (street_key, poi_id)
  );
  create index if not exists idx_street_distances_poi on street_distances(poi_id);
`);

// Legacy slim nationwide table (no address). Only read for national/county
// market statistics until the nationwide address-level import has run
// (meta.pprCatalog = 'nationwide-v1'); the importer drops it then and we must
// not recreate it.
if (getMetaRaw("pprCatalog") !== "nationwide-v1") {
  sqlite.exec(`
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
  `);
}

function tableColumns(table: string): string[] {
  return (sqlite.prepare(`select name from pragma_table_info('${table}')`).all() as Array<{ name: string }>).map((column) => column.name);
}

// Streets schema v2 (2026-08): the Athlone-only `region` enum column becomes
// county/town/area + provenance columns, and curated / user-touched rows are
// renamed to the nationwide `<county>--<town>--<street>` key (listings, PPR
// samples and distance caches follow in the same transaction). Idempotent:
// column adds are guarded by pragma_table_info, the rename by a meta flag.
// Untouched importer placeholders keep their old key until the nationwide
// PPR re-import replaces them.
// The whole migration runs in ONE immediate (write-locked) transaction and
// re-checks its preconditions inside it: `next build` and multi-worker starts
// import this module from several processes at once, and only the first may
// migrate while the others wait on the lock and then find nothing to do.
function migrateStreetsV2() {
  sqlite.transaction(migrateStreetsV2Locked).immediate();
}

function migrateStreetsV2Locked() {
  const columns = tableColumns("streets");
  const hadRegion = columns.includes("region");
  const added: Array<[string, string]> = [
    ["county", "text not null default ''"],
    ["town", "text not null default ''"],
    ["area", "text not null default ''"],
    ["source", "text not null default 'manual'"],
    ["updated_by", "text"],
    ["updated_at", "text"],
    ["ppr_count_3y", "integer"],
    ["ppr_median_3y", "real"],
    ["ppr_p25_3y", "real"],
    ["ppr_p75_3y", "real"],
    ["ppr_latest_date", "text"]
  ];
  for (const [name, type] of added) {
    if (!columns.includes(name)) sqlite.exec(`alter table streets add column ${name} ${type}`);
  }
  sqlite.exec("create index if not exists idx_streets_county_town on streets(county, town)");

  if (hadRegion) {
    type LegacyRow = { select_key: string; region: string; data: string };
    const rows = sqlite.prepare("select select_key, region, data from streets").all() as LegacyRow[];
    const update = sqlite.prepare(
      "update streets set county = ?, town = ?, area = ?, source = ?, data = ? where select_key = ?"
    );
    const seedByNewKey = new Map(defaultStreets.map((street) => [street.selectKey, street]));
    {
      for (const row of rows) {
        const json = JSON.parse(row.data) as Omit<StreetProfile, "source"> & { region?: string; source?: string };
        const region = json.region ?? row.region ?? "Other";
        const curatedArea = ["Coosan", "East Bank", "West Bank", "Monksland"].includes(region);
        // Seed rows keep their catalog county/town even if someone had switched
        // their region to "Other" in the old UI.
        const seedDef = seedByNewKey.get(legacySeedStreetKeys[row.select_key] ?? "");
        const county = json.county
          ?? (curatedArea ? (region === "West Bank" || region === "Monksland" ? "Roscommon" : "Westmeath") : seedDef?.county ?? "");
        const town = curatedArea ? "Athlone" : (seedDef?.town ?? json.town ?? "");
        const area = curatedArea ? region : (json.area ?? "");
        const source: StreetProfile["source"] = json.source === "PPR-ALL.csv"
          ? "ppr"
          : row.select_key.startsWith("new-street-") ? "manual" : "seed";
        delete json.region;
        const next = { ...json, county, town, area, source } as StreetProfile;
        update.run(county, town, area, source, JSON.stringify(next), row.select_key);
      }
    }
    sqlite.exec("drop index if exists idx_streets_region");
    sqlite.exec("alter table streets drop column region");
  }

  if (getMetaRaw("streetSchemaVersion") === "v2-nationwide") return;

  type StreetRow = { select_key: string; county: string; town: string; source: string; data: string };
  const referenced = new Set<string>([
    ...(sqlite.prepare("select distinct street_key as k from listings").all() as Array<{ k: string }>).map((r) => r.k),
    ...(sqlite.prepare("select distinct street_key as k from street_distances").all() as Array<{ k: string }>).map((r) => r.k)
  ]);
  const rows = sqlite.prepare("select select_key, county, town, source, data from streets").all() as StreetRow[];
  const existingKeys = new Set(rows.map((row) => row.select_key));
  const renames: Array<{ from: string; to: string; town: string }> = [];
  for (const row of rows) {
    let to = "";
    let town = row.town;
    if (row.source === "seed" && legacySeedStreetKeys[row.select_key]) {
      to = legacySeedStreetKeys[row.select_key];
    } else if (referenced.has(row.select_key) && row.county && !row.select_key.includes("--")) {
      const json = JSON.parse(row.data) as StreetProfile;
      if (!town) town = inferTownFromPprAddresses(row.select_key, row.county, json.name);
      to = buildStreetKey(row.county, town, json.name);
    }
    if (!to || to === row.select_key || existingKeys.has(to)) continue;
    existingKeys.add(to);
    renames.push({ from: row.select_key, to, town });
  }
  // A seed street deleted before this migration may still be referenced by
  // listings / PPR sales / distance caches under its legacy key; move those
  // children too, so the catalog re-seed under the new key picks them up.
  const childCount = sqlite.prepare(
    "select (select count(*) from listings where street_key = ?) + (select count(*) from ppr where street_key = ?) + (select count(*) from street_distances where street_key = ?) as n"
  );
  for (const [legacyKey, newKey] of Object.entries(legacySeedStreetKeys)) {
    if (existingKeys.has(legacyKey) || existingKeys.has(newKey)) continue;
    const { n } = childCount.get(legacyKey, legacyKey, legacyKey) as { n: number };
    if (n > 0) renames.push({ from: legacyKey, to: newKey, town: "Athlone" });
  }

  if (renames.length) {
    // The PPR table is the pre-v2 JSON layout on a legacy DB (migratePprV2
    // runs after this) but already typed on any DB created by this build.
    const pprHasData = tableColumns("ppr").includes("data");
    const renameStreet = sqlite.prepare("update streets set select_key = ?, town = ?, data = ? where select_key = ?");
    const renamePpr = pprHasData
      ? sqlite.prepare("update ppr set street_key = ?, data = json_set(data, '$.streetKey', ?) where street_key = ?")
      : sqlite.prepare("update ppr set street_key = ? where street_key = ?");
    const renameListing = sqlite.prepare("update listings set street_key = ?, data = json_set(data, '$.streetKey', ?) where street_key = ?");
    const renameDistance = sqlite.prepare("update street_distances set street_key = ?, data = json_set(data, '$.streetKey', ?) where street_key = ?");
    for (const { from, to, town } of renames) {
      const row = sqlite.prepare("select data from streets where select_key = ?").get(from) as { data: string } | undefined;
      if (row) {
        const json = JSON.parse(row.data) as StreetProfile;
        renameStreet.run(to, town, JSON.stringify({ ...json, selectKey: to, town }), from);
      }
      if (pprHasData) renamePpr.run(to, to, from);
      else renamePpr.run(to, from);
      renameListing.run(to, to, from);
      renameDistance.run(to, to, from);
    }
  }
  {
    sqlite.prepare("insert into meta (key, value) values ('streetSchemaVersion', ?) on conflict(key) do update set value = excluded.value")
      .run(JSON.stringify("v2-nationwide"));
  }
}

// Most common trailing address part of the street's PPR sales that is not
// the county itself ("12 Hillcourt, Cartrontroy, Athlone" -> "Athlone").
function inferTownFromPprAddresses(streetKey: string, county: string, streetName: string): string {
  const addressSql = tableColumns("ppr").includes("data")
    ? "select json_extract(data, '$.address') as address from ppr where street_key = ?"
    : "select address from ppr where street_key = ?";
  const rows = sqlite.prepare(addressSql).all(streetKey) as Array<{ address: string | null }>;
  const countyNorm = normalizeStreetText(county);
  const streetNorm = normalizeStreetText(streetName);
  const counts = new Map<string, number>();
  for (const { address } of rows) {
    const parts = (address ?? "").split(",").map((part) => part.trim()).filter(Boolean);
    const rest = parts.filter((part) => {
      const norm = normalizeStreetText(part);
      return norm && norm !== countyNorm && norm !== `co ${countyNorm}` && norm !== `county ${countyNorm}` && norm !== "ireland";
    });
    const last = rest.at(-1);
    if (!last || rest.length < 2) continue;
    const norm = normalizeStreetText(last);
    if (norm === streetNorm || /\d/.test(norm)) continue;
    counts.set(norm, (counts.get(norm) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? titleCasePlace(best[0]) : "";
}

function getMetaRaw(key: string): string | undefined {
  const row = sqlite.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as string : undefined;
}

migrateStreetsV2();

// PPR schema v2 (2026-08): the JSON-blob comparables table becomes typed,
// nationwide columns. Existing rows are re-parsed once (idempotent: only when
// the old `data` column is present) inside one immediate transaction.
function migratePprV2() {
  sqlite.transaction(() => {
    if (!tableColumns("ppr").includes("data")) return;
    type OldRow = { id: string; street_key: string; date: string; data: string };
    const rows = sqlite.prepare("select id, street_key, date, data from ppr").all() as OldRow[];
    sqlite.exec("alter table ppr rename to ppr_v1");
    sqlite.exec(`
      create table ppr (
        id text primary key,
        street_key text not null,
        county text not null default '',
        town text not null default '',
        area text not null default '',
        street_name text not null default '',
        address text not null default '',
        eircode text not null default '',
        date text not null,
        price real not null default 0,
        not_full_market integer not null default 0,
        vat_exclusive integer not null default 0,
        is_new integer not null default 0,
        size_desc text not null default '',
        bedrooms text not null default 'unknown',
        notes text not null default '',
        source text not null default 'ppr',
        created_by text,
        created_at text
      )
    `);
    const insert = sqlite.prepare(`
      insert or replace into ppr (id, street_key, county, town, area, street_name, address, eircode, date, price,
        not_full_market, vat_exclusive, is_new, size_desc, bedrooms, notes, source, created_by, created_at)
      values (@id, @streetKey, @county, @town, @area, @streetName, @address, @eircode, @date, @price,
        @nfmp, @vat, @isNew, @sizeDesc, @bedrooms, @notes, @source, @createdBy, @createdAt)
    `);
    const streetTown = sqlite.prepare("select county, town from streets where select_key = ?");
    for (const row of rows) {
      const json = JSON.parse(row.data) as Record<string, unknown>;
      const description = String(json.description ?? "");
      const street = streetTown.get(row.street_key) as { county: string; town: string } | undefined;
      const source = json.source === "PPR-ALL.csv" ? "ppr" : typeof json.source === "string" && json.source ? json.source : (String(row.id).match(/^ppr-\d$/) ? "seed" : "manual");
      insert.run({
        id: row.id,
        streetKey: row.street_key,
        county: String(json.county ?? street?.county ?? ""),
        town: street?.town ?? "",
        area: "",
        streetName: String((json.addressParts as { street?: string } | undefined)?.street ?? ""),
        address: String(json.address ?? ""),
        eircode: String(json.eircode ?? ""),
        date: row.date,
        price: Number(json.price ?? 0),
        nfmp: json.notFullMarketPrice === true ? 1 : 0,
        vat: json.vatExclusive === true ? 1 : 0,
        isNew: /new|nua/i.test(description) ? 1 : 0,
        sizeDesc: String(json.propertySize ?? ""),
        bedrooms: String(json.bedrooms ?? "unknown"),
        notes: String(json.notes ?? ""),
        source,
        createdBy: typeof json.createdBy === "string" ? json.createdBy : null,
        createdAt: typeof json.createdAt === "string" ? json.createdAt : null
      });
    }
    sqlite.exec("drop table ppr_v1");
  }).immediate();
  sqlite.exec(`
    create index if not exists idx_ppr_street_key on ppr(street_key, date);
    create index if not exists idx_ppr_date on ppr(date);
    create index if not exists idx_ppr_county_date on ppr(county, date);
    create index if not exists idx_ppr_county_town_date on ppr(county, town, date);
  `);
}
migratePprV2();

// Full-text indexes over streets and PPR addresses (FTS5, external content,
// kept in sync by triggers so both the app and the Python importer are
// covered). Rebuilt once when first created.
function ensureFullTextIndexes() {
  // One immediate transaction: concurrent boots (build workers) must not
  // interleave two initial index fills.
  sqlite.transaction(ensureFullTextIndexesLocked).immediate();
}

function ensureFullTextIndexesLocked() {
  // streets_fts is contentless (the street name lives inside the JSON column,
  // so FTS5 external content cannot read it): rows are fed by triggers and the
  // initial fill below; contentless_delete lets triggers remove by rowid.
  const streetsFtsSql = (sqlite.prepare("select sql from sqlite_master where type = 'table' and name = 'streets_fts'").get() as { sql: string } | undefined)?.sql;
  if (streetsFtsSql && !streetsFtsSql.includes("content=''")) {
    sqlite.exec("drop trigger if exists streets_fts_ai; drop trigger if exists streets_fts_ad; drop trigger if exists streets_fts_au; drop table streets_fts;");
  }
  const hasStreetsFts = Boolean(streetsFtsSql && streetsFtsSql.includes("content=''"));
  const hasPprFts = Boolean(sqlite.prepare("select 1 from sqlite_master where type = 'table' and name = 'ppr_fts'").get());
  sqlite.exec(`
    create virtual table if not exists streets_fts using fts5(
      name, town, area, county, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2'
    );
    create trigger if not exists streets_fts_ai after insert on streets begin
      insert into streets_fts(rowid, name, town, area, county)
      values (new.rowid, json_extract(new.data, '$.name'), new.town, new.area, new.county);
    end;
    create trigger if not exists streets_fts_ad after delete on streets begin
      delete from streets_fts where rowid = old.rowid;
    end;
    create trigger if not exists streets_fts_au after update of county, town, area, data on streets begin
      delete from streets_fts where rowid = old.rowid;
      insert into streets_fts(rowid, name, town, area, county)
      values (new.rowid, json_extract(new.data, '$.name'), new.town, new.area, new.county);
    end;

    create virtual table if not exists ppr_fts using fts5(
      address, street_name, town, county, content='ppr', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
    );
    create trigger if not exists ppr_fts_ai after insert on ppr begin
      insert into ppr_fts(rowid, address, street_name, town, county)
      values (new.rowid, new.address, new.street_name, new.town, new.county);
    end;
    create trigger if not exists ppr_fts_ad after delete on ppr begin
      insert into ppr_fts(ppr_fts, rowid, address, street_name, town, county)
      values ('delete', old.rowid, old.address, old.street_name, old.town, old.county);
    end;
    create trigger if not exists ppr_fts_au after update of address, street_name, town, county on ppr begin
      insert into ppr_fts(ppr_fts, rowid, address, street_name, town, county)
      values ('delete', old.rowid, old.address, old.street_name, old.town, old.county);
      insert into ppr_fts(rowid, address, street_name, town, county)
      values (new.rowid, new.address, new.street_name, new.town, new.county);
    end;
  `);
  // (Re)fill when just created or when the index has drifted from its table
  // (docsize shadow table = one row per indexed document), e.g. after an
  // interrupted first fill.
  const count = (sql: string) => (sqlite.prepare(sql).get() as { c: number }).c;
  if (!hasStreetsFts || count("select count(*) as c from streets_fts_docsize") !== count("select count(*) as c from streets")) {
    sqlite.exec("delete from streets_fts");
    sqlite.exec("insert into streets_fts(rowid, name, town, area, county) select rowid, json_extract(data, '$.name'), town, area, county from streets");
  }
  if (!hasPprFts || count("select count(*) as c from ppr_fts_docsize") !== count("select count(*) as c from ppr")) {
    sqlite.exec("insert into ppr_fts(ppr_fts) values ('rebuild')");
  }
}
ensureFullTextIndexes();

// Idempotent column migration (no migration framework): pre-auth listings get
// user_id = '' as the "unclaimed" sentinel until an owner account exists.
// (Check + alter inside one immediate transaction: concurrent boots must not
// both try to add the column.)
sqlite.transaction(() => {
  if (!tableColumns("listings").includes("user_id")) {
    sqlite.exec("alter table listings add column user_id text not null default ''");
  }
  sqlite.exec("create index if not exists idx_listings_user on listings(user_id)");

  // POIs are private per user (2026-08); pre-existing rows are unclaimed ('')
  // until claimLegacyData hands them to the owner.
  if (!tableColumns("pois").includes("user_id")) {
    sqlite.exec("alter table pois add column user_id text not null default ''");
  }
  sqlite.exec("create index if not exists idx_pois_user on pois(user_id)");
}).immediate();

// Assign pre-auth ("unclaimed") data to the owner account once one exists.
// Runs at every boot and after owner registration; idempotent, and also covers
// a DB restored from a pre-auth backup after accounts were created.
export function claimLegacyData() {
  const owner = sqlite.prepare("select id from users where role = 'owner'").get() as { id: string } | undefined;
  if (!owner) return;
  sqlite.transaction(() => {
    sqlite.prepare("update listings set user_id = ? where user_id = ''").run(owner.id);
    sqlite.prepare("update pois set user_id = ?, data = json_set(data, '$.userId', ?) where user_id = ''").run(owner.id, owner.id);
    for (const key of ["buyerSetting", "generalParams"]) {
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
