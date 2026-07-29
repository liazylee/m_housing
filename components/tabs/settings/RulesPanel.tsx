"use client";

import { useT } from "@/components/i18n";
import { NumberField, Select } from "@/components/ui/fields";
import { normalizedWeights } from "@/lib/valuation";
import type { BuyerSetting, GeneralParams } from "@/lib/types";

export function RulesPanel({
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
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="panel grid gap-3">
        <h2 className="text-base font-semibold">{c.preferenceSliders}</h2>
        {Object.entries(setting.preferences).map(([key, value]) => (
          <label key={key} className="field">
            <span className="label">{c.preferenceLabels[key] ?? key} · {c.normalizedWeight} {Math.round(weights[key as keyof typeof weights])}%</span>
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
        <h2 className="text-base font-semibold">{c.hardRulesTitle}</h2>
        <Select label={c.minBer} value={setting.hardRules.minBer} options={["A", "B", "C", "D", "E", "F", "G"]} onChange={(minBer) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBer: minBer as BuyerSetting["hardRules"]["minBer"] } })} />
        <Select label={c.minBedrooms} value={String(setting.hardRules.minBedrooms)} options={["2", "3", "4", "5"]} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBedrooms: Number(value) as BuyerSetting["hardRules"]["minBedrooms"] } })} />
        <Select label={c.minGarden} value={setting.hardRules.minGarden} options={["very_small", "small", "medium", "large", "very_large"]} labels={t.options.garden} onChange={(minGarden) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minGarden: minGarden as BuyerSetting["hardRules"]["minGarden"] } })} />
        <NumberField label={c.repairThreshold} value={String(setting.hardRules.repairRedFlagThreshold)} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, repairRedFlagThreshold: Number(value || 0) } })} />
        <details className="rounded-md border border-ink/10 bg-white/5 p-3">
          <summary className="cursor-pointer text-sm font-semibold">{c.advanced}</summary>
          <div className="mt-3 grid gap-3">
            <NumberField label={c.sqmAdjust} value={String(params.sqmAdjustPerUnit)} onChange={(value) => onSaveParams({ ...params, sqmAdjustPerUnit: Number(value || 0) })} />
            <NumberField label={c.probeDiscount} value={String(params.probePriceDiscount)} onChange={(value) => onSaveParams({ ...params, probePriceDiscount: Number(value || 0) })} />
            <NumberField label={c.maxElasticity} value={String(params.maxPriceElasticity)} onChange={(value) => onSaveParams({ ...params, maxPriceElasticity: Number(value || 0) })} />
          </div>
        </details>
      </div>
    </div>
  );
}
