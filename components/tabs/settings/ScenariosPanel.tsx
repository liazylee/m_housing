"use client";

import { useT } from "@/components/i18n";
import { NumberField } from "@/components/ui/fields";
import { saveScenario } from "@/lib/api";
import type { BuyerSetting } from "@/lib/types";

export function ScenariosPanel({
  setting,
  onSaveSetting
}: {
  setting: BuyerSetting;
  onSaveSetting: (setting: BuyerSetting) => void;
}) {
  const t = useT();
  const c = t.settings;
  return (
    <div className="panel grid gap-3">
      <h2 className="text-base font-semibold">{c.scenariosTitle}</h2>
      <div className="grid gap-3 lg:grid-cols-3">
        {setting.scenarios.map((scenario) => (
          <div key={scenario.key} className="rounded-md border border-ink/10 bg-white/5 p-3">
            <h3 className="font-bold">{t.scenarios[scenario.key]}</h3>
            <NumberField label={c.aip} value={String(scenario.aipLoan)} onChange={(value) => saveScenario(setting, scenario.key, { aipLoan: Number(value || 0) }, onSaveSetting)} />
            <NumberField label={c.savings} value={String(scenario.savings)} onChange={(value) => saveScenario(setting, scenario.key, { savings: Number(value || 0) }, onSaveSetting)} />
            <NumberField label={c.cashBuffer} value={String(scenario.targetCashBuffer)} onChange={(value) => saveScenario(setting, scenario.key, { targetCashBuffer: Number(value || 0) }, onSaveSetting)} />
            <NumberField label={c.stretchAmount} value={String(scenario.stretchAmount)} onChange={(value) => saveScenario(setting, scenario.key, { stretchAmount: Number(value || 0) }, onSaveSetting)} />
          </div>
        ))}
      </div>
    </div>
  );
}
