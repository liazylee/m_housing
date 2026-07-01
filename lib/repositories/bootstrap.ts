import "server-only";

import { sqlite, getMeta, setMeta } from "../db";
import { defaultBuyerSetting, defaultGeneralParams, defaultPpr, defaultStreets } from "../seed";
import { getStreetData, upsertStreet, deleteStreet } from "./StreetRepository";
import { upsertPpr, deletePprForStreet } from "./PprRepository";
import { hasListingsForStreet } from "./ListingRepository";

// One-time database seeding and street-catalog migration. Called by services
// before serving reads so first access lazily seeds the database.

const streetCatalogVersion = "2026-06-29-athlone-street-profiles-v2";
const staleSeedStreetKeys = ["coosan-road", "monksland-estates"];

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
      deletePprForStreet(selectKey);
      deleteStreet(selectKey);
    });
    setMeta("streetCatalogVersion", streetCatalogVersion);
  });

  sync();
}
