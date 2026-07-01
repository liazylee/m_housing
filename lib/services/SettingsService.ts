import "server-only";

import type { BuyerSetting, GeneralParams } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as SettingsRepository from "../repositories/SettingsRepository";

export function getBuyerSetting(): BuyerSetting {
  ensureSeeded();
  return SettingsRepository.getBuyerSetting();
}

export function saveBuyerSetting(setting: BuyerSetting) {
  ensureSeeded();
  SettingsRepository.saveBuyerSetting(setting);
}

export function getGeneralParams(): GeneralParams {
  ensureSeeded();
  return SettingsRepository.getGeneralParams();
}

export function saveGeneralParams(params: GeneralParams) {
  ensureSeeded();
  SettingsRepository.saveGeneralParams(params);
}

export function getLastBackupAt(): string {
  ensureSeeded();
  return SettingsRepository.getLastBackupAt();
}
