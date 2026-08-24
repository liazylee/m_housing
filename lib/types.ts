export type BudgetScenarioKey = "conservative" | "base" | "stretch";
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
  // Id of the user's POI whose drive time can be applied as a street's
  // commute minutes ("tus" for the legacy Athlone seed; any own POI id).
  mainWorkplace: string;
  // Where the buyer is looking: drives the dashboard/market default CSO area,
  // the streets page default filter and street-search ranking. All optional;
  // empty = All Ireland / no preference.
  homeCounty?: string;
  homeTown?: string;
  csoArea?: string;
  preferences: ScorePreference;
  hardRules: HardRules;
}

export interface GeneralParams {
  sqmAdjustPerUnit: number;
  sqmDiminishingFactor: number;
  probePriceDiscount: number;
  maxPriceElasticity: number;
}

// Where a shared street/PPR row came from and who last touched it. Shared
// data is collaboratively edited: seed/import never overwrite a row that a
// user has edited, and every edit is journaled in the revisions table.
export type SharedDataSource = "seed" | "ppr" | "manual";

export interface StreetProfile {
  // Deterministic nationwide key `<county>--<town>--<street>` slugs (see
  // lib/streetKey.ts); assigned server-side on create, never edited.
  selectKey: string;
  name: string;
  // Location: canonical county name (lib/streetKey.ts IRISH_COUNTIES),
  // town/postal district ("Athlone", "Dublin 15"; "" when unknown) and an
  // optional sub-area/estate ("Coosan", "Monksland", "Lakepoint Park").
  county: string;
  town: string;
  area?: string;
  source?: SharedDataSource;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  // Display name of updatedBy, filled by the repository on read (not stored).
  updatedByName?: string;
  streetGrade: "S" | "A" | "B" | "C" | "Watch";
  locationScore: number;
  commuteScore: number;
  commuteMinutes: number;
  // Geocoding cache for the distance feature (all optional; old rows lack them).
  lat?: number;
  lng?: number;
  geocodedAt?: string;
  // "ppr" = located via a sold address on the street; "approximate" = fell
  // back to the street's town centroid because nothing more precise matched.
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
  // Default price band derived from this street's PPR sales. Read-time view of
  // the streets.ppr_* columns (importer / manual sample writes keep them
  // current), never part of the stored JSON; shown when the manual bands
  // above are 0.
  pprStats?: PprBandStats;
  // Town- and county-level fallbacks for streets with too few sales. Read-time
  // only (from ppr_stats), never stored on the row.
  areaStats?: { town?: PprBandStats; county?: PprBandStats };
  newBuildCompare: "None" | "Low" | "Medium" | "High";
  planningRisk: string[];
  planningRiskDetail: string;
  evidenceStrength: "High" | "Medium" | "Low";
  buyerNotes: string;
  lastReviewedAt: string;
  checklist: string[];
}

// Price statistics over PPR sales of one scope (street / town / county) for
// the trailing 36 months up to the newest sale in the database: not-full-
// market rows excluded, VAT-exclusive prices grossed up 13.5%, nominal (not
// RPPI-indexed). Computed by scripts/import_ppr.py after each import and by
// PprService after a manual sample write.
export interface PprBandStats {
  count: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
  latestDate: string | null;
  periodMonths: number;
  // Filled for town/county fallbacks so the UI can name the scope.
  label?: string;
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
  // "ppr" for importer rows, "manual" for user-added samples, "seed" for the
  // starter samples.
  source?: string;
  createdBy?: string;
  createdAt?: string;
  // Location/detail columns filled by the importer (manual samples inherit
  // county/town from their street).
  county?: string;
  town?: string;
  area?: string;
  eircode?: string;
  isNew?: boolean;
  sizeDesc?: string;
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
  // Reference-only fallback shown when the price basis is unreliable: the
  // nearest PPR band with enough sales (street default band, else town, else
  // county). Never feeds the fair/probe/max prices.
  areaReference: { level: "street" | "town" | "county"; label: string; stats: PprBandStats } | null;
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
// the RPPI deflators. Assembled from the cso_series cache; updatedAt is null
// when no CSO data has been cached yet.
export interface MarketSnapshot {
  updatedAt: string | null;
  area: string;
  areas: CsoAreaOption[];
  // HPM08 rolling 12-month median sale price (executions) for `area`.
  median: MarketSeriesPoint[];
  medianFtb: MarketSeriesPoint[];
  // Former owner-occupiers (movers) — empty until the first CSO refresh that
  // includes the series (caches written before it self-heal on next refresh).
  medianMover: MarketSeriesPoint[];
  medianNew: MarketSeriesPoint[];
  medianExisting: MarketSeriesPoint[];
  // HPM09 house RPPI (2015=100) per region code (lib/rppi.ts) — the valuation
  // deflates each street's PPR sales with its county's region.
  rppiHouses: Record<string, MarketSeriesPoint[]>;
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

// Monthly aggregates of the locally imported PPR rows for one scope.
// Months between the first and last sale are gap-filled (count 0, null prices).
export interface PprMonthlyStat {
  month: string;
  count: number;
  newCount: number;
  secondHandCount: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
}

// scope: "national" | "county:<Name>" | "town:<County>/<Town>" | "street:<key>"
export interface PprStatsResult {
  scope: string;
  latestDate: string | null;
  years: PprYearlyStat[];
  months: PprMonthlyStat[];
  // Last successful in-app PPR refresh; null before the first one.
  refreshedAt?: string | null;
}

// A user's point of interest (campus, workplace, school...) that street
// distances are computed against. Private per user (userId); the Athlone
// seed rows belong to the owner account.
export interface Poi {
  id: string;
  userId?: string;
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

// One journaled change to a shared row (streets / ppr / pois). `before` and
// `after` hold the full JSON of the row so any edit can be inspected or
// restored; deletes have after = null, creates have before = null.
export interface SharedRevision {
  id: number;
  entity: "street" | "ppr" | "poi";
  entityKey: string;
  action: "create" | "update" | "delete" | "restore";
  changedBy: string;
  changedByName?: string;
  changedAt: string;
  before: unknown | null;
  after: unknown | null;
}

// Client-side view models shared by the UI components.
export type StreetListResult = { items: StreetProfile[]; total: number; page: number; pageSize: number };
export type PprListResult = { items: PprComparable[]; total: number; page: number; pageSize: number };
export type StreetLookupItem = { selectKey: string; name: string; county: string; town: string; area?: string };
export type EvaluatedListing = { listing: Listing; street?: StreetProfile; evaluation: ListingEvaluation | null };
