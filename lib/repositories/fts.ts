import "server-only";

import { normalizeStreetText } from "../streetKey";

// Builds an FTS5 MATCH expression from free text: every normalised token
// becomes a quoted prefix term ("gle"* matches Glen/Glenview), all terms are
// required (implicit AND). Optional column filters pin the county/town so a
// scoped search ranks within that scope. Returns "" when the text has no
// usable token.
export function ftsMatchExpression(query: string, scope: { county?: string; town?: string } = {}): string {
  const tokens = normalizeStreetText(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return "";
  const parts = tokens.map((token) => `"${token}"*`);
  const county = normalizeStreetText(scope.county ?? "");
  const town = normalizeStreetText(scope.town ?? "");
  if (county) parts.push(`county:"${county}"`);
  if (town) parts.push(`town:"${town}"`);
  return parts.join(" ");
}
