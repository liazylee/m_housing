import "server-only";

// Shared helpers for paginated list queries.

export type Paged<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export function clampPage(page?: number, pageSize?: number, defaultSize = 20, maxSize = 100) {
  const p = Math.max(1, Math.floor(page ?? 1));
  const s = Math.min(Math.max(Math.floor(pageSize ?? defaultSize), 1), maxSize);
  return { page: p, pageSize: s, offset: (p - 1) * s };
}

export function orderDir(order?: string): "asc" | "desc" {
  return order?.toLowerCase() === "asc" ? "asc" : "desc";
}
