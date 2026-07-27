import "server-only";

import { sqlite, setMeta } from "../db";
import type { AppBackup } from "../types";
import { getBuyerSetting, getGeneralParams, saveBuyerSetting, saveGeneralParams, setLastBackupAt } from "./SettingsRepository";
import { getStreets, upsertStreet } from "./StreetRepository";
import { getPpr, upsertPpr } from "./PprRepository";
import { getListings, upsertListing } from "./ListingRepository";

// Transactional import/export: the current user's private data plus the shared
// streets/PPR reference set (kept in the file so it stays self-contained).

export function exportBackupData(userId: string): AppBackup {
  const exportedAt = new Date().toISOString();
  setLastBackupAt(userId, exportedAt);
  return {
    exportedAt,
    buyerSetting: getBuyerSetting(userId),
    generalParams: getGeneralParams(userId),
    streets: getStreets(),
    ppr: getPpr(),
    listings: getListings(userId),
    lastBackupAt: exportedAt
  };
}

export function importBackupData(userId: string, backup: AppBackup, mode: "replace" | "merge") {
  const importedAt = new Date().toISOString();
  const run = sqlite.transaction(() => {
    saveBuyerSetting(userId, backup.buyerSetting);
    saveGeneralParams(userId, backup.generalParams);
    if (mode === "replace") {
      // Only the importing user's listings are replaced; streets/ppr are
      // shared with other users and always merge.
      sqlite.prepare("delete from listings where user_id = ?").run(userId);
    }
    backup.streets.forEach((street) => upsertStreet(street));
    (backup.ppr ?? []).forEach((item) => upsertPpr(item));
    (backup.listings ?? []).forEach((listing) => upsertListing(userId, listing));
    setLastBackupAt(userId, importedAt);
    setMeta("seeded", true);
  });

  run();
}
