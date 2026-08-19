"use client";

import { useT } from "@/components/i18n";
import { PlacesPanel } from "@/components/tabs/settings/PlacesPanel";
import { RulesPanel } from "@/components/tabs/settings/RulesPanel";
import { ScenariosPanel } from "@/components/tabs/settings/ScenariosPanel";
import { Segmented } from "@/components/ui/Segmented";
import type { BuyerSetting, GeneralParams } from "@/lib/types";

export type SettingsView = "rules" | "scenarios" | "places";

export function SettingsTab({
  view,
  onViewChange,
  setting,
  params,
  onSaveSetting,
  onSaveParams
}: {
  view: SettingsView;
  onViewChange: (view: SettingsView) => void;
  setting: BuyerSetting;
  params: GeneralParams;
  onSaveSetting: (setting: BuyerSetting) => void;
  onSaveParams: (params: GeneralParams) => void;
}) {
  const t = useT();
  return (
    <section className="grid gap-4">
      <Segmented
        options={[
          { key: "rules", label: t.settingsViews.rules },
          { key: "scenarios", label: t.settingsViews.scenarios },
          { key: "places", label: t.settingsViews.places }
        ]}
        value={view}
        onChange={(key) => onViewChange(key as SettingsView)}
      />
      {view === "rules" && (
        <RulesPanel setting={setting} params={params} onSaveSetting={onSaveSetting} onSaveParams={onSaveParams} />
      )}
      {view === "scenarios" && <ScenariosPanel setting={setting} onSaveSetting={onSaveSetting} />}
      {view === "places" && <PlacesPanel setting={setting} onSaveSetting={onSaveSetting} />}
    </section>
  );
}
