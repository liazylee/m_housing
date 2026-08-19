import "server-only";

import fs from "node:fs";
import path from "node:path";
import { canonicalCounty } from "./streetKey";

// Canonical towns / villages / city districts per county (scripts/irish_towns.json,
// built from Wikipedia town & village categories + Dublin postal districts).
// The importer classifies PPR addresses against the same file, so a street's
// town is always one of these names or "" (shown as "Other").

let cache: Record<string, string[]> | null = null;

export function gazetteer(): Record<string, string[]> {
  if (!cache) {
    const file = path.join(process.cwd(), "scripts", "irish_towns.json");
    cache = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string[]> : {};
  }
  return cache;
}

export function gazetteerTowns(county: string): string[] {
  const canonical = canonicalCounty(county);
  return canonical ? gazetteer()[canonical] ?? [] : [];
}
