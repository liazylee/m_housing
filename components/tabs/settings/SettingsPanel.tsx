"use client";

import { useT } from "@/components/i18n";
import { NumberField, Select } from "@/components/ui/fields";
import { saveScenario } from "@/lib/api";
import { normalizedWeights } from "@/lib/valuation";
import type { BuyerSetting, GeneralParams } from "@/lib/types";

export function SettingsPanel({
  setting,
  params,
  onSaveSetting,
  onSaveParams
}: {
  setting: BuyerSetting;
  params: GeneralParams;
  onSaveSetting: (setting: BuyerSetting) => void;
  onSaveParams: (params: GeneralParams) => void;
}) {
  const t = useT();
  const c = t.settings;
  const weights = normalizedWeights(setting.preferences);
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <div className="panel grid gap-3">
        <h2 className="text-xl font-bold">{c.preferenceSliders}</h2>
        {Object.entries(setting.preferences).map(([key, value]) => (
          <label key={key} className="field">
            <span className="label">{key} · {c.normalizedWeight} {Math.round(weights[key as keyof typeof weights])}%</span>
            <input
              className="accent-moss"
              type="range"
              min={0}
              max={5}
              value={value}
              onChange={(event) => onSaveSetting({ ...setting, preferences: { ...setting.preferences, [key]: Number(event.target.value) } })}
            />
          </label>
        ))}
      </div>
      <div className="panel grid gap-3">
        <h2 className="text-xl font-bold">{c.hardRulesTitle}</h2>
        <Select label={c.minBer} value={setting.hardRules.minBer} options={["A", "B", "C", "D", "E", "F", "G"]} onChange={(minBer) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBer: minBer as BuyerSetting["hardRules"]["minBer"] } })} />
        <Select label={c.minBedrooms} value={String(setting.hardRules.minBedrooms)} options={["2", "3", "4", "5"]} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBedrooms: Number(value) as BuyerSetting["hardRules"]["minBedrooms"] } })} />
        <Select label={c.minGarden} value={setting.hardRules.minGarden} options={["very_small", "small", "medium", "large", "very_large"]} onChange={(minGarden) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minGarden: minGarden as BuyerSetting["hardRules"]["minGarden"] } })} />
        <NumberField label={c.repairThreshold} value={String(setting.hardRules.repairRedFlagThreshold)} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, repairRedFlagThreshold: Number(value || 0) } })} />
        <NumberField label={c.sqmAdjust} value={String(params.sqmAdjustPerUnit)} onChange={(value) => onSaveParams({ ...params, sqmAdjustPerUnit: Number(value || 0) })} />
        <NumberField label={c.probeDiscount} value={String(params.probePriceDiscount)} onChange={(value) => onSaveParams({ ...params, probePriceDiscount: Number(value || 0) })} />
        <NumberField label={c.maxElasticity} value={String(params.maxPriceElasticity)} onChange={(value) => onSaveParams({ ...params, maxPriceElasticity: Number(value || 0) })} />
      </div>
      <div className="panel grid gap-3 lg:col-span-2">
        <h2 className="text-xl font-bold">{c.scenariosTitle}</h2>
        <div className="grid gap-3 lg:grid-cols-3">
          {setting.scenarios.map((scenario) => (
            <div key={scenario.key} className="rounded-md border border-ink/10 bg-white p-3">
              <h3 className="font-bold">{t.scenarios[scenario.key]}</h3>
              <NumberField label={c.aip} value={String(scenario.aipLoan)} onChange={(value) => saveScenario(setting, scenario.key, { aipLoan: Number(value || 0) }, onSaveSetting)} />
              <NumberField label={c.savings} value={String(scenario.savings)} onChange={(value) => saveScenario(setting, scenario.key, { savings: Number(value || 0) }, onSaveSetting)} />
              <NumberField label={c.cashBuffer} value={String(scenario.targetCashBuffer)} onChange={(value) => saveScenario(setting, scenario.key, { targetCashBuffer: Number(value || 0) }, onSaveSetting)} />
              <NumberField label={c.stretchAmount} value={String(scenario.stretchAmount)} onChange={(value) => saveScenario(setting, scenario.key, { stretchAmount: Number(value || 0) }, onSaveSetting)} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
