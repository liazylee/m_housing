import "server-only";

import { sqlite, setMeta } from "../db";
import type { AppBackup } from "../types";
import { getBuyerSetting, getGeneralParams, setLastBackupAt } from "./SettingsRepository";
import { getStreets, upsertStreet } from "./StreetRepository";
import { getPpr, upsertPpr } from "./PprRepository";
import { getListings, upsertListing } from "./ListingRepository";

// Transactional import/export across all entity tables.

export function exportBackupData(): AppBackup {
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

export function importBackupData(backup: AppBackup, mode: "replace" | "merge") {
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
