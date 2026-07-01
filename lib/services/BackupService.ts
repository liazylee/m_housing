import "server-only";

import type { AppBackup } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import { exportBackupData, importBackupData } from "../repositories/BackupRepository";

export function exportBackup(): AppBackup {
  ensureSeeded();
  return exportBackupData();
}

export function importBackup(backup: AppBackup, mode: "replace" | "merge") {
  if (!backup.buyerSetting || !backup.generalParams || !Array.isArray(backup.streets)) {
    throw new Error("Invalid backup file format");
  }
  importBackupData(backup, mode);
}
