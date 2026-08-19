import type { BudgetScenarioKey, BuyerSetting } from "./types";

// Thrown for non-2xx responses; carries the status and, when the server
// sent a JSON body, its fields (`existingKey` on a 409 duplicate street,
// `current` on a 409 stale edit, `code` = the server's error string).
export class ApiError extends Error {
  constructor(public status: number, message: string, public existingKey?: string, public code?: string, public current?: unknown) {
    super(message);
  }
}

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
    // Expired/missing session: bounce to login instead of surfacing raw errors.
    if (response.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.assign("/login");
    }
    const body = await response.json().catch(() => null) as { error?: string; existingKey?: string; current?: unknown } | null;
    throw new ApiError(response.status, body?.error ? `${body.error} (${response.status})` : `API request failed: ${response.status}`, body?.existingKey, body?.error, body?.current);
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
