import "server-only";

import { normalizeStreetText } from "../streetKey";

// Shared fuzzy text matching used by street and PPR searches.

export const normalizeSearchText = normalizeStreetText;

export function searchScore(query: string, values: string[]): number {
  const needle = normalizeSearchText(query);
  if (!needle) return 0;

  const haystack = normalizeSearchText(values.filter(Boolean).join(" "));
  if (!haystack) return 0;
  if (haystack === needle) return 100;
  if (haystack.includes(needle)) return 80;

  const needleTokens = needle.split(" ").filter(Boolean);
  const haystackTokens = haystack.split(" ").filter(Boolean);
  if (needleTokens.length === 0) return 0;
  if (needleTokens.every((token) => haystackTokens.includes(token))) return 70;
  if (needleTokens.every((token) => haystackTokens.some((candidate) => candidate.startsWith(token)))) return 55;
  if (needleTokens.every((token) => haystackTokens.some((candidate) => candidate.includes(token)))) return 40;
  return 0;
}
