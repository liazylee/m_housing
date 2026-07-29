export type BudgetScenarioKey = "conservative" | "base" | "stretch";
export type Region = "Coosan" | "East Bank" | "West Bank" | "Monksland" | "Other";
export type FlagSeverity = "Critical" | "High" | "Medium" | "Info";

export interface BudgetScenario {
  key: BudgetScenarioKey;
  name: string;
  aipLoan: number;
  savings: number;
  maxLtv: number;
  stampDutyRate: number;
  legalAndClosingCost: number;
  surveyCost: number;
  movingCost: number;
  furnitureBudget: number;
  targetCashBuffer: number;
  stretchAmount: number;
  enabled: boolean;
}

export interface ScorePreference {
  location: number;
  garden: number;
  ber: number;
  planning: number;
  commute: number;
  layout: number;
  parking: number;
  resale: number;
}

export interface HardRules {
  minBedrooms: 2 | 3 | 4 | 5;
  minBer: "A" | "B" | "C" | "D" | "E" | "F" | "G";
  minGarden: "very_small" | "small" | "medium" | "large" | "very_large";
  maxCommuteMinutes: 10 | 15 | 20 | 25 | 30 | 999;
  maxRenovation: "minor_refresh" | "moderate_renovation" | "major_renovation";
  directPlanningAdjacent: "reject" | "warn" | "allow";
  rejectOverAbsoluteBudget: boolean;
  repairRedFlagThreshold: number;
  minCashBuffer: number;
}

export interface BuyerSetting {
  activeScenario: BudgetScenarioKey;
  scenarios: BudgetScenario[];
  mainWorkplace: "tus" | "ida" | "town_centre" | "custom";
  preferences: ScorePreference;
  hardRules: HardRules;
}

export interface GeneralParams {
  sqmAdjustPerUnit: number;
  sqmDiminishingFactor: number;
  probePriceDiscount: number;
  maxPriceElasticity: number;
}

export interface StreetProfile {
  selectKey: string;
  name: string;
  region: Region;
  // County recorded by the PPR import ("Westmeath"/"Roscommon"); curated rows may lack it.
  county?: string;
  streetGrade: "S" | "A" | "B" | "C" | "Watch";
  locationScore: number;
  commuteScore: number;
  commuteMinutes: number;
  // Geocoding cache for the distance feature (all optional; old rows lack them).
  lat?: number;
  lng?: number;
  geocodedAt?: string;
  // "ppr" = located via a sold address on the street; "approximate" = fell
  // back to the Athlone town centroid because nothing more precise matched.
  geocodeSource?: "nominatim" | "ppr" | "approximate" | "manual";
  geocodeFailedAt?: string;
  typicalBuildEra: string[];
  typicalBER: string[];
  typicalGarden: "Very Small" | "Small" | "Medium" | "Large" | "Mixed";
  bed3Low: number;
  bed3High: number;
  bed4Low: number;
  bed4High: number;
  bed3RefSqm: number;
  bed4RefSqm: number;
  newBuildCompare: "None" | "Low" | "Medium" | "High";
  planningRisk: string[];
  planningRiskDetail: string;
  evidenceStrength: "High" | "Medium" | "Low";
  buyerNotes: string;
  lastReviewedAt: string;
  checklist: string[];
}

export interface PprComparable {
  id: string;
  streetKey: string;
  address: string;
  date: string;
  price: number;
  bedrooms: 3 | 4 | "unknown";
  notes: string;
  notFullMarketPrice?: boolean;
  vatExclusive?: boolean;
  source?: string;
}

export interface Listing {
  id: string;
  streetKey: string;
  visitDate: string;
  address: string;
  listingUrl?: string;
  listingPrice: number;
  bedrooms: 2 | 3 | 4 | 5 | "unknown";
  bathrooms?: number;
  propertyType: string;
  sqm?: number;
  ber: string;
  description?: string;
  heating: string;
  renovation: string;
  garden: string;
  gardenOrientation: string;
  parking: string;
  light: string;
  noise: string;
  neighbourImpression: string;
  layoutScore: 1 | 2 | 3 | 4 | 5 | "unknown";
  resaleScore: 1 | 2 | 3 | 4 | 5 | "unknown";
  planningRisk: string;
  repairCost?: number;
  daysOnMarket?: number;
  viewingHeat: string;
  offerStatus: string;
  checklist: Record<string, string>;
  personalNotes?: string;
  starred: boolean;
  rejectedReasons: string[];
  flagStatus: Record<string, "unverified" | "verified" | "accepted" | "abandoned">;
  createdAt: string;
  updatedAt: string;
}

export interface RedFlag {
  id: string;
  severity: FlagSeverity;
  title: string;
  message: string;
  action: string;
}

export interface BudgetResult {
  loanLimit: number;
  cashLimit: number;
  absoluteLimit: number;
  comfortablePrice: number;
  remainingCashAtPrice: number;
  status: "Comfortable" | "Within limit" | "Stretch" | "Over budget";
}

export interface ListingEvaluation {
  modelFairPrice: number;
  probePrice: number;
  suggestedMaxPrice: number;
  listingGap: number;
  streetReferencePrice: number;
  pprReferencePrice: number | null;
  pprUsedCount: number;
  pprWeight: number;
  propertyAdjustment: number;
  valuationAnchor: "ppr" | "blended" | "street_band";
  score: number;
  grade: "A" | "B" | "C" | "D";
  conclusion: string;
  reasons: string;
  nextStep: string;
  budget: BudgetResult;
  flags: RedFlag[];
  pprSampleCount: number;
  pprEvidence: "Enough" | "Insufficient";
  // True when PPR sample prices were indexed to the latest month via the
  // cached CSO RPPI series before averaging.
  pprIndexed: boolean;
  // False when the street band is unmaintained AND PPR evidence is
  // insufficient: fair/probe/max prices then have no reliable basis and the
  // UI should not present them as actionable figures.
  priceBasisReliable: boolean;
}

// One monthly point of a CSO market series ("2026-05" style month keys).
export interface MarketSeriesPoint {
  month: string;
  value: number | null;
}

// An Eircode routing-key area of the CSO HPM08 table ("N37" -> "N37: Athlone";
// "-" is the all-Ireland aggregate).
export interface CsoAreaOption {
  code: string;
  label: string;
}

// Small meta record kept alongside the cso_series table.
export interface CsoMeta {
  updatedAt: string;
  areas: CsoAreaOption[];
}

// Bookkeeping for the last successful in-app PPR refresh (meta key
// "pprRefreshMeta"); powers the refresh TTL and the market tab display.
export interface PprRefreshMeta {
  updatedAt: string;
  months: string[];
  nationalRows: number;
}

// What the market tab and valuation read: series for ONE selected area plus
// the RPPI deflator. Assembled from the cso_series cache; updatedAt is null
// when no CSO data has been cached yet.
export interface MarketSnapshot {
  updatedAt: string | null;
  area: string;
  areas: CsoAreaOption[];
  // HPM08 rolling 12-month median sale price (executions) for `area`.
  median: MarketSeriesPoint[];
  medianFtb: MarketSeriesPoint[];
  medianNew: MarketSeriesPoint[];
  medianExisting: MarketSeriesPoint[];
  // HPM09 "Midland - houses" RPPI (2015=100) — deflator for old PPR sales.
  rppiMidlandHouses: MarketSeriesPoint[];
}

// Yearly aggregates of the locally imported PPR rows for one scope.
export interface PprYearlyStat {
  year: string;
  count: number;
  newCount: number;
  secondHandCount: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
}

export interface PprStatsResult {
  scope: string;
  latestDate: string | null;
  years: PprYearlyStat[];
  // Last successful in-app PPR refresh; null before the first one.
  refreshedAt?: string | null;
}

// A shared point of interest (campus, workplace, school...) that street
// distances are computed against. Seed ids match BuyerSetting.mainWorkplace.
export interface Poi {
  id: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
  source: "seed" | "geocoded" | "manual";
  createdAt: string;
}

// One cached street->POI measurement. Drive metrics come from OSRM and are
// null when the routing service was unreachable; walking time is a local
// estimate (straight-line x1.3 detour at 5 km/h), never a routed value.
export interface StreetPoiDistance {
  streetKey: string;
  poiId: string;
  straightM: number;
  driveM: number | null;
  driveMin: number | null;
  walkM: number;
  walkMin: number;
  walkEstimated: boolean;
  computedAt: string;
  error?: "osrm_unreachable";
}

export interface StreetDistanceItem {
  poi: Poi;
  distance: StreetPoiDistance | null;
}

// Combined response of the street distances endpoints.
export interface StreetDistancesResult {
  streetKey: string;
  geo: { lat: number; lng: number } | null;
  geocodeSource: StreetProfile["geocodeSource"] | null;
  geocodeFailedAt: string | null;
  items: StreetDistanceItem[];
  complete: boolean;
}

// Client-side view models shared by the UI components.
export type StreetListResult = { items: StreetProfile[]; total: number; page: number; pageSize: number };
export type PprListResult = { items: PprComparable[]; total: number; page: number; pageSize: number };
export type StreetLookupItem = { selectKey: string; name: string; region: string };
export type EvaluatedListing = { listing: Listing; street?: StreetProfile; evaluation: ListingEvaluation | null };
