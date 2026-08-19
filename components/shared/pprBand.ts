import type { PprBandStats, StreetProfile } from "@/lib/types";

// Which PPR band a street should display when its manual 3/4-bed bands are
// not maintained: its own trailing-36-month band when it has enough sales,
// else the town's, else the county's. Shared by the street cards and the
// evaluation card so both name the same source.
export const minBandSamples = 3;

export type BandChoice = { level: "street" | "town" | "county"; label: string; stats: PprBandStats } | null;

export function pickDisplayBand(street: StreetProfile): BandChoice {
  const own = street.pprStats;
  if (own && own.count >= minBandSamples && own.median !== null) return { level: "street", label: street.name, stats: own };
  const town = street.areaStats?.town;
  if (town && town.count >= minBandSamples && town.median !== null) return { level: "town", label: town.label ?? street.town, stats: town };
  const county = street.areaStats?.county;
  if (county && county.count >= minBandSamples && county.median !== null) return { level: "county", label: county.label ?? street.county, stats: county };
  return null;
}

export function hasManualBand(street: StreetProfile): boolean {
  return (street.bed3Low > 0 && street.bed3High > 0) || (street.bed4Low > 0 && street.bed4High > 0);
}
