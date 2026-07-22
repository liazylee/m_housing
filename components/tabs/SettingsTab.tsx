"use client";

import { useT } from "@/components/i18n";
import { DataPanel } from "@/components/tabs/settings/DataPanel";
import { RulesPanel } from "@/components/tabs/settings/RulesPanel";
import { ScenariosPanel } from "@/components/tabs/settings/ScenariosPanel";
import { Segmented } from "@/components/ui/Segmented";
import type { BuyerSetting, GeneralParams, Listing, PprComparable, StreetProfile } from "@/lib/types";

export type SettingsView = "rules" | "scenarios" | "data";

export function SettingsTab({
  view,
  onViewChange,
  setting,
  params,
  onSaveSetting,
  onSaveParams,
  listings,
  lastBackupAt,
  onRefresh,
  onSaveStreet,
  onDeleteStreet,
  onSavePpr,
  onDeletePpr
}: {
  view: SettingsView;
  onViewChange: (view: SettingsView) => void;
  setting: BuyerSetting;
  params: GeneralParams;
  onSaveSetting: (setting: BuyerSetting) => void;
  onSaveParams: (params: GeneralParams) => void;
  listings: Listing[];
  lastBackupAt: string;
  onRefresh: () => void;
  onSaveStreet: (street: StreetProfile) => void;
  onDeleteStreet: (selectKey: string) => void;
  onSavePpr: (item: PprComparable) => void;
  onDeletePpr: (id: string) => void;
}) {
  const t = useT();
  return (
    <section className="grid gap-4">
      <Segmented
        options={[
          { key: "rules", label: t.settingsViews.rules },
          { key: "scenarios", label: t.settingsViews.scenarios },
          { key: "data", label: t.settingsViews.data }
        ]}
        value={view}
        onChange={(key) => onViewChange(key as SettingsView)}
      />
      {view === "rules" && (
        <RulesPanel setting={setting} params={params} onSaveSetting={onSaveSetting} onSaveParams={onSaveParams} />
      )}
      {view === "scenarios" && <ScenariosPanel setting={setting} onSaveSetting={onSaveSetting} />}
      {view === "data" && (
        <DataPanel
          listings={listings}
          lastBackupAt={lastBackupAt}
          onRefresh={onRefresh}
          onSaveStreet={onSaveStreet}
          onDeleteStreet={onDeleteStreet}
          onSavePpr={onSavePpr}
          onDeletePpr={onDeletePpr}
        />
      )}
    </section>
  );
}
