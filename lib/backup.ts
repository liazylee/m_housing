"use client";

import type { AppBackup } from "./types";

export async function exportBackup(): Promise<AppBackup> {
  const response = await fetch("/api/backup", { cache: "no-store" });
  if (!response.ok) throw new Error("Failed to export backup");
  return response.json() as Promise<AppBackup>;
}

export async function importBackup(backup: AppBackup, mode: "replace" | "merge") {
  const response = await fetch("/api/backup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ backup, mode })
  });
  if (!response.ok) throw new Error("Failed to import backup");
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
