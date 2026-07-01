import "server-only";

import { getMeta, setMeta } from "../db";
import type { BuyerSetting, GeneralParams } from "../types";
import { defaultBuyerSetting, defaultGeneralParams } from "../seed";

// Persistence for buyer settings, general params and backup bookkeeping.
// These live in the meta key/value table. No business logic.

export function getBuyerSetting(): BuyerSetting {
  return getMeta<BuyerSetting>("buyerSetting") ?? defaultBuyerSetting;
}

export function saveBuyerSetting(setting: BuyerSetting) {
  setMeta("buyerSetting", setting);
}

export function getGeneralParams(): GeneralParams {
  return getMeta<GeneralParams>("generalParams") ?? defaultGeneralParams;
}

export function saveGeneralParams(params: GeneralParams) {
  setMeta("generalParams", params);
}

export function getLastBackupAt(): string {
  return getMeta<string>("lastBackupAt") ?? "";
}

export function setLastBackupAt(value: string) {
  setMeta("lastBackupAt", value);
}
