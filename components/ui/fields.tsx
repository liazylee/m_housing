"use client";

import { X } from "lucide-react";
import { pretty } from "@/lib/format";

export function TextField({ label, value, onChange, type = "text", required = false, placeholder, suggestions }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; placeholder?: string; suggestions?: string[] }) {
  // Optional datalist: free text with suggested values (browser-native).
  const listId = suggestions ? `dl-${label.replace(/[^a-z0-9]/gi, "").toLowerCase()}` : undefined;
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" type={type} value={value} required={required} placeholder={placeholder} list={listId} onChange={(event) => onChange(event.target.value)} />
      {suggestions && listId && (
        <datalist id={listId}>
          {suggestions.map((option) => <option key={option} value={option} />)}
        </datalist>
      )}
    </label>
  );
}

export function NumberField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" type="number" inputMode="numeric" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function SearchPicker<T>({
  label,
  value,
  placeholder,
  results,
  onChange,
  onPick,
  render,
  selectedLabel,
  onClear
}: {
  label: string;
  value: string;
  placeholder?: string;
  results: T[];
  onChange: (value: string) => void;
  onPick: (item: T) => void;
  render: (item: T) => string;
  // Current selection shown as a removable chip; without it the picked value
  // only lives in the placeholder and the field looks empty.
  selectedLabel?: string;
  onClear?: () => void;
}) {
  return (
    <div className="field min-w-0">
      <label className="field">
        <span className="label">{label}</span>
        <input className="input" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      </label>
      {selectedLabel && (
        <div className="flex min-w-0 items-center gap-1 self-start rounded-md bg-moss/10 px-2 py-1 text-sm text-moss">
          <span className="min-w-0 truncate font-medium">{selectedLabel}</span>
          {onClear && (
            <button type="button" className="shrink-0 rounded p-0.5 hover:bg-moss/15" onClick={onClear}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {results.length > 0 && (
        <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-ink/10 bg-white/5 p-1">
          {results.map((item, index) => (
            <button
              key={`${render(item)}-${index}`}
              type="button"
              className="min-w-0 rounded px-2 py-2 text-left text-sm text-ink/70 hover:bg-moss/10"
              onClick={() => onPick(item)}
            >
              <span className="block truncate">{render(item)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Select({
  label,
  value,
  options,
  labels,
  onChange
}: {
  label: string;
  value: string;
  options: string[];
  labels?: Record<string, string>;
  onChange: (value: string) => void;
}) {
  // Keep a stored value that isn't in the current option set visible (e.g. legacy
  // Chinese values saved before the language switch), instead of silently dropping it.
  const allOptions = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <label className="field">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        {allOptions.map((option) => <option key={option} value={option}>{labels?.[option] ?? pretty(option)}</option>)}
      </select>
    </label>
  );
}

export function CheckboxGroup({ label, values, options, labels, onChange }: { label: string; values: string[]; options: string[]; labels?: Record<string, string>; onChange: (values: string[]) => void }) {
  return (
    <fieldset className="field">
      <legend className="label">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((option) => (
          <label key={option} className="flex items-center gap-2 rounded-md border border-ink/10 bg-white/5 p-2 text-sm">
            <input
              type="checkbox"
              className="accent-moss"
              checked={values.includes(option)}
              onChange={(event) => onChange(event.target.checked ? [...values, option] : values.filter((item) => item !== option))}
            />
            {labels?.[option] ?? option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
