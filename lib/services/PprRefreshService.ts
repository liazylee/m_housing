import "server-only";

import { execFile } from "node:child_process";
import path from "node:path";

// Runs the Python importer in download mode so street matching stays in one
// implementation. Local personal app: the "server" is the user's own machine.

export type PprRefreshSummary = {
  months: string[];
  nationalRows: number;
  comparablesRows: number;
  newStreets: number;
  bootstrappedNational: number;
};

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
