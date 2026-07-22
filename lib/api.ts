import type { BudgetScenarioKey, BuyerSetting } from "./types";

export async function apiJson<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers
    }
  });
  if (!response.ok) {
    throw new Error(`API request failed: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export async function updateSetting(next: BuyerSetting, setSetting: (setting: BuyerSetting) => void) {
  await apiJson<BuyerSetting>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(next)
  });
  setSetting(next);
}

export function saveScenario(
  setting: BuyerSetting,
  key: BudgetScenarioKey,
  patch: Partial<BuyerSetting["scenarios"][number]>,
  onSave: (setting: BuyerSetting) => void
) {
  onSave({ ...setting, scenarios: setting.scenarios.map((scenario) => scenario.key === key ? { ...scenario, ...patch } : scenario) });
}
