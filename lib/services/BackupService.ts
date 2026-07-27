import "server-only";

import type { AppBackup } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import { exportBackupData, importBackupData } from "../repositories/BackupRepository";

export function exportBackup(userId: string): AppBackup {
  ensureSeeded();
  return exportBackupData(userId);
}

export function importBackup(userId: string, backup: AppBackup, mode: "replace" | "merge") {
  if (!backup.buyerSetting || !backup.generalParams || !Array.isArray(backup.streets)) {
    throw new Error("Invalid backup file format");
  }
  importBackupData(userId, backup, mode);
}
