"use client";

import { useT } from "@/components/i18n";
import type { BuyerSetting } from "@/lib/types";

export function ScenarioSwitch({ setting, onChange }: { setting: BuyerSetting; onChange: (setting: BuyerSetting) => void }) {
  const t = useT();
  return (
    <div className="flex rounded-md border border-ink/10 bg-white p-1">
      {setting.scenarios.map((scenario) => (
        <button
          key={scenario.key}
          className={`rounded px-3 py-2 text-sm font-semibold ${setting.activeScenario === scenario.key ? "bg-moss text-white" : "text-ink/70"}`}
          onClick={() => onChange({ ...setting, activeScenario: scenario.key })}
        >
          {t.scenarios[scenario.key]}
        </button>
      ))}
    </div>
  );
}
