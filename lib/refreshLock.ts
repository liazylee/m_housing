import "server-only";

// In-process mutex for the heavy refresh jobs (CSO fetch ~10s, PPR python
// subprocess up to 300s). Single-instance assumption: one Next.js nodejs
// server means one module registry, so a module-level set is a correct lock
// across all route handlers. Switch to a meta-table lease if this app is ever
// horizontally scaled.
const inFlight = new Set<string>();

// Starts the task unless one with the same key is already running; returns
// null in that case so callers can answer "already in progress" immediately
// instead of joining a possibly minutes-long job.
export function tryRunExclusive<T>(key: string, task: () => Promise<T>): Promise<T> | null {
  if (inFlight.has(key)) return null;
  inFlight.add(key);
  return task().finally(() => inFlight.delete(key));
}
