import "server-only";

import { sqlite } from "../db";
import type { SharedRevision } from "../types";

// Journal of changes to shared rows (streets / ppr / pois). SQL only.

type RevisionRow = {
  id: number;
  entity: string;
  entity_key: string;
  action: string;
  changed_by: string;
  changed_at: string;
  before: string | null;
  after: string | null;
  changed_by_name: string | null;
};

function parseRow(row: RevisionRow): SharedRevision {
  return {
    id: row.id,
    entity: row.entity as SharedRevision["entity"],
    entityKey: row.entity_key,
    action: row.action as SharedRevision["action"],
    changedBy: row.changed_by,
    changedByName: row.changed_by_name ?? undefined,
    changedAt: row.changed_at,
    before: row.before ? JSON.parse(row.before) as unknown : null,
    after: row.after ? JSON.parse(row.after) as unknown : null
  };
}

export function recordRevision(input: {
  entity: SharedRevision["entity"];
  entityKey: string;
  action: SharedRevision["action"];
  changedBy: string;
  before: unknown | null;
  after: unknown | null;
}) {
  sqlite.prepare(`
    insert into revisions (entity, entity_key, action, changed_by, changed_at, before, after)
    values (?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.entity,
    input.entityKey,
    input.action,
    input.changedBy,
    new Date().toISOString(),
    input.before === null ? null : JSON.stringify(input.before),
    input.after === null ? null : JSON.stringify(input.after)
  );
}

export function listRevisions(entity: SharedRevision["entity"], entityKey: string, limit = 20): SharedRevision[] {
  const rows = sqlite.prepare(`
    select r.*, u.name as changed_by_name
    from revisions r
    left join users u on u.id = r.changed_by
    where r.entity = ? and r.entity_key = ?
    order by r.id desc
    limit ?
  `).all(entity, entityKey, Math.min(Math.max(limit, 1), 100)) as RevisionRow[];
  return rows.map(parseRow);
}

export function getRevision(id: number): SharedRevision | undefined {
  const row = sqlite.prepare(`
    select r.*, u.name as changed_by_name
    from revisions r
    left join users u on u.id = r.changed_by
    where r.id = ?
  `).get(id) as RevisionRow | undefined;
  return row ? parseRow(row) : undefined;
}

// True when a shared row was deleted by a user at some point; seeding uses it
// so deleted starter rows are not resurrected.
export function wasDeletedByUser(entity: SharedRevision["entity"], entityKey: string): boolean {
  const row = sqlite.prepare(
    "select 1 as hit from revisions where entity = ? and entity_key = ? and action = 'delete' limit 1"
  ).get(entity, entityKey) as { hit: number } | undefined;
  return Boolean(row);
}
