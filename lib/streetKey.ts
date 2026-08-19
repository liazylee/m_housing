// Street identity helpers shared by the server (repositories, migrations,
// services) and the importer contract. Pure functions, no "server-only" so
// the client may also normalise user input the same way.
//
// A street is identified nationwide by county + town + name. selectKey is the
// deterministic slug `<county>--<town>--<street>` (e.g.
// "westmeath--athlone--the-glen"); an unknown town slugs to "unknown". The
// Python importer (scripts/import_ppr.py) resolves existing rows by the same
// county + street slug so an import lands on the existing profile instead of
// creating a duplicate (its own new placeholders still use the legacy
// `<county>-<street>` form until the nationwide importer rewrite).

export const STREET_KEY_SEPARATOR = "--";
export const UNKNOWN_TOWN_SLUG = "unknown";

// PPR county names (26 counties of the Republic), the canonical spelling
// stored in StreetProfile.county.
export const IRISH_COUNTIES = [
  "Carlow", "Cavan", "Clare", "Cork", "Donegal", "Dublin", "Galway", "Kerry", "Kildare", "Kilkenny",
  "Laois", "Leitrim", "Limerick", "Longford", "Louth", "Mayo", "Meath", "Monaghan", "Offaly", "Roscommon",
  "Sligo", "Tipperary", "Waterford", "Westmeath", "Wexford", "Wicklow"
] as const;

const streetAbbreviations: Record<string, string> = {
  av: "avenue",
  ave: "avenue",
  cl: "close",
  ct: "court",
  dr: "drive",
  gdns: "gardens",
  grdns: "gardens",
  grn: "green",
  hse: "house",
  pk: "park",
  pl: "place",
  rd: "road",
  sq: "square",
  ter: "terrace",
  terr: "terrace"
};

// Lower-case ASCII words: abbreviations expanded ("Rd" -> "road", "X St" ->
// "X street"), accents stripped, punctuation collapsed to single spaces.
export function normalizeStreetText(value: string): string {
  // Accents go first so "Clós"/"Plás" stay one word (JS \W is ASCII-only and
  // would otherwise split them into "Cl"+"ós", turning "Cl" into "close").
  const ascii = (value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const expanded = ascii
    .replace(/\b([A-Za-z][A-Za-z']*)\s+st\.?\b/gi, "$1 street")
    .split(/(\W+)/)
    .map((part) => streetAbbreviations[part.toLowerCase().replace(/\.$/, "")] ?? part)
    .join("");

  return expanded
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyStreetPart(value: string): string {
  return normalizeStreetText(value).replace(/\s+/g, "-");
}

// Canonical county spelling for free-text input ("co. westmeath" -> "Westmeath").
export function canonicalCounty(value: string): string {
  const needle = normalizeStreetText(value).replace(/^(co|county)\s+/, "");
  return IRISH_COUNTIES.find((county) => county.toLowerCase() === needle) ?? "";
}

export function buildStreetKey(county: string, town: string, name: string): string {
  const countySlug = slugifyStreetPart(county) || "unknown";
  const townSlug = slugifyStreetPart(town) || UNKNOWN_TOWN_SLUG;
  const nameSlug = slugifyStreetPart(name) || "unknown-street";
  return [countySlug, townSlug, nameSlug].join(STREET_KEY_SEPARATOR);
}

// Title-case a town / area / street fragment typed or imported in any case
// ("CARTRONTROY" -> "Cartrontroy", "dublin 15" -> "Dublin 15").
export function titleCasePlace(value: string): string {
  const small = new Set(["and", "an", "na", "de", "of", "the"]);
  return (value ?? "")
    .trim()
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((word, index) =>
      !word || /^\s+$/.test(word) || word === "-" || (index > 0 && small.has(word))
        ? word
        : word[0].toUpperCase() + word.slice(1)
    )
    .join("");
}

// "Town, Co. County" style location label used across the UI.
export function streetLocationLabel(street: { town?: string; county?: string; area?: string }, withArea = false): string {
  const parts: string[] = [];
  if (withArea && street.area) parts.push(street.area);
  if (street.town) parts.push(street.town);
  if (street.county) parts.push(`Co. ${street.county}`);
  return parts.join(", ");
}
