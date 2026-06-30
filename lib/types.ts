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
  streetGrade: "S" | "A" | "B" | "C" | "Watch";
  locationScore: number;
  commuteScore: number;
  commuteMinutes: number;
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
}

export interface AppBackup {
  exportedAt: string;
  buyerSetting: BuyerSetting;
  generalParams: GeneralParams;
  streets: StreetProfile[];
  ppr: PprComparable[];
  listings: Listing[];
  lastBackupAt?: string;
}
