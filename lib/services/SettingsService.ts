import "server-only";

import type { BuyerSetting, GeneralParams } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as SettingsRepository from "../repositories/SettingsRepository";

export function getBuyerSetting(userId: string): BuyerSetting {
  ensureSeeded();
  return SettingsRepository.getBuyerSetting(userId);
}

export function saveBuyerSetting(userId: string, setting: BuyerSetting) {
  ensureSeeded();
  SettingsRepository.saveBuyerSetting(userId, setting);
}

export function getGeneralParams(userId: string): GeneralParams {
  ensureSeeded();
  return SettingsRepository.getGeneralParams(userId);
}

export function saveGeneralParams(userId: string, params: GeneralParams) {
  ensureSeeded();
  SettingsRepository.saveGeneralParams(userId, params);
}

export function getLastBackupAt(userId: string): string {
  ensureSeeded();
  return SettingsRepository.getLastBackupAt(userId);
}
