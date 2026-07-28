import "server-only";

import { getUserMeta, setUserMeta } from "../db";
import type { BuyerSetting, GeneralParams } from "../types";
import { defaultBuyerSetting, defaultGeneralParams } from "../seed";

// Persistence for buyer settings and general params.
// These live in the per-user user_meta table. No business logic.

export function getBuyerSetting(userId: string): BuyerSetting {
  return getUserMeta<BuyerSetting>(userId, "buyerSetting") ?? defaultBuyerSetting;
}

export function saveBuyerSetting(userId: string, setting: BuyerSetting) {
  setUserMeta(userId, "buyerSetting", setting);
}

export function getGeneralParams(userId: string): GeneralParams {
  return getUserMeta<GeneralParams>(userId, "generalParams") ?? defaultGeneralParams;
}

export function saveGeneralParams(userId: string, params: GeneralParams) {
  setUserMeta(userId, "generalParams", params);
}
