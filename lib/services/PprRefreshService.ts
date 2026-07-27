import "server-only";

import { execFile } from "node:child_process";
import path from "node:path";
import { getMeta, setMeta } from "../db";
import type { PprRefreshMeta } from "../types";
import { tryRunExclusive } from "../refreshLock";
import { clearNationalStatsMemo } from "./PprService";

// Runs the Python importer in download mode so street matching stays in one
// implementation.

// PPR files daily, but a refresh re-downloads 3 monthly CSVs + street
// matching; once per day is plenty and serves every user from the cache.
const PPR_REFRESH_TTL_MS = 24 * 3600_000;

export type PprRefreshSummary = {
  months: string[];
  nationalRows: number;
  comparablesRows: number;
  newStreets: number;
  bootstrappedNational: number;
};

export type PprRefreshResult =
  | { status: "refreshed"; updatedAt: string; summary: PprRefreshSummary }
  | { status: "fresh" | "inProgress"; updatedAt: string | null };

export function getPprRefreshMeta(): PprRefreshMeta | undefined {
  return getMeta<PprRefreshMeta>("pprRefreshMeta");
}

// TTL + lock wrapper. The lock matters doubly here: two concurrent python
// importers would fight over the SQLite file ("database is locked"). A second
// caller gets "inProgress" immediately rather than joining a 300s subprocess.
export async function refreshPprThrottled(force = false): Promise<PprRefreshResult> {
  const meta = getPprRefreshMeta();
  if (!force && meta && Date.now() - Date.parse(meta.updatedAt) < PPR_REFRESH_TTL_MS) {
    return { status: "fresh", updatedAt: meta.updatedAt };
  }
  const running = tryRunExclusive("ppr", async () => {
    const summary = await refreshPprFromDownloads();
    const updatedAt = new Date().toISOString();
    setMeta("pprRefreshMeta", { updatedAt, months: summary.months, nationalRows: summary.nationalRows });
    clearNationalStatsMemo();
    return { updatedAt, summary };
  });
  if (!running) return { status: "inProgress", updatedAt: meta?.updatedAt ?? null };
  const { updatedAt, summary } = await running;
  return { status: "refreshed", updatedAt, summary };
}

export function refreshPprFromDownloads(): Promise<PprRefreshSummary> {
  const script = path.join(process.cwd(), "scripts", "import_ppr.py");
  const args = [script, "--download", "--json"];
  if (process.env.SQLITE_DB_PATH) args.push("--db", process.env.SQLITE_DB_PATH);
  return new Promise((resolve, reject) => {
    execFile(
      "python3",
      args,
      { cwd: process.cwd(), timeout: 300_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr.trim() || error.message));
          return;
        }
        const lines = stdout.trim().split("\n");
        try {
          resolve(JSON.parse(lines[lines.length - 1]) as PprRefreshSummary);
        } catch {
          reject(new Error(`Unexpected importer output: ${stdout.slice(0, 200)}`));
        }
      }
    );
  });
}
