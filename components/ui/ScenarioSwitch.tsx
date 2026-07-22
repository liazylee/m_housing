"use client";

import { useT } from "@/components/i18n";
import { Segmented } from "@/components/ui/Segmented";
import type { BudgetScenarioKey, BuyerSetting } from "@/lib/types";

export function ScenarioSwitch({ setting, onChange }: { setting: BuyerSetting; onChange: (setting: BuyerSetting) => void }) {
  const t = useT();
  return (
    <Segmented
      options={setting.scenarios.map((scenario) => ({ key: scenario.key, label: t.scenarios[scenario.key] }))}
      value={setting.activeScenario}
      onChange={(key) => onChange({ ...setting, activeScenario: key as BudgetScenarioKey })}
    />
  );
}
