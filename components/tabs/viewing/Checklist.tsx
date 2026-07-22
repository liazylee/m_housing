"use client";

import { useT } from "@/components/i18n";
import { Select } from "@/components/ui/fields";
import type { Listing } from "@/lib/types";

// PRD §5.3 grouping. Fields added to i18n but not yet assigned to a group
// still render in the trailing "ungrouped" grid instead of silently vanishing.
const checklistGroups: Array<{ key: "exterior" | "condition" | "legal"; fields: string[] }> = [
  { key: "exterior", fields: ["parking", "road", "privacy", "constructionBehind", "maintenance"] },
  { key: "condition", fields: ["damp", "cracks", "roof", "windows", "boiler", "electrics"] },
  { key: "legal", fields: ["berSeen", "sqmChecked", "titleAsked", "planningChecked", "pprChecked", "secondViewing", "surveyorNeed"] }
];

export function Checklist({ listing, onChange }: { listing: Listing; onChange: (patch: Partial<Listing>) => void }) {
  const t = useT();
  const fieldDefs: Record<string, { label: string; options: Record<string, string> }> = t.checklist.fields;
  const grouped = new Set(checklistGroups.flatMap((group) => group.fields));
  const ungrouped = Object.keys(fieldDefs).filter((key) => !grouped.has(key));

  const renderField = (key: string) => {
    const field = fieldDefs[key];
    if (!field) return null;
    const optionKeys = Object.keys(field.options);
    // Convention: the last option of each field is its "nothing verified yet" default.
    const fallback = optionKeys[optionKeys.length - 1];
    return (
      <Select
        key={key}
        label={field.label}
        value={listing.checklist[key] ?? fallback}
        options={optionKeys}
        labels={field.options}
        onChange={(value) => onChange({ checklist: { ...listing.checklist, [key]: value } })}
      />
    );
  };

  return (
    <div className="grid gap-3">
      <h3 className="text-base font-semibold">{t.checklist.heading}</h3>
      {checklistGroups.map((group) => (
        <details key={group.key} open className="rounded-md border border-ink/10 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold">{t.checklist.groups[group.key]}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {group.fields.map(renderField)}
          </div>
        </details>
      ))}
      {ungrouped.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {ungrouped.map(renderField)}
        </div>
      )}
    </div>
  );
}
