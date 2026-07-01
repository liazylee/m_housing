import "server-only";

// Shared fuzzy text matching used by street and PPR searches.

const searchAbbreviations: Record<string, string> = {
  av: "avenue",
  ave: "avenue",
  cl: "close",
  ct: "court",
  dr: "drive",
  gdns: "gardens",
  grdns: "gardens",
  grn: "green",
  pk: "park",
  pl: "place",
  rd: "road",
  sq: "square",
  ter: "terrace",
  terr: "terrace"
};

export function normalizeSearchText(value: string): string {
  const expanded = value
    .replace(/\b([A-Za-z][A-Za-z']*)\s+st\.?\b/gi, "$1 street")
    .split(/(\W+)/)
    .map((part) => searchAbbreviations[part.toLowerCase().replace(/\.$/, "")] ?? part)
    .join("");

  return expanded
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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
