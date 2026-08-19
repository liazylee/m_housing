import { messages, type Lang } from "./i18n";
import type {
  BudgetResult,
  BudgetScenario,
  BuyerSetting,
  GeneralParams,
  Listing,
  ListingEvaluation,
  MarketSeriesPoint,
  PprComparable,
  RedFlag,
  ScorePreference,
  StreetProfile
} from "./types";

const berRank: Record<string, number> = { A: 7, B: 6, C: 5, D: 4, E: 3, F: 2, G: 1 };
const gardenRank: Record<string, number> = { very_small: 1, small: 2, medium: 3, large: 4, very_large: 5 };
const renovationRank: Record<string, number> = {
  move_in_ready: 1,
  minor_refresh: 2,
  moderate_renovation: 3,
  major_renovation: 4,
  structural_concern: 5
};
const minPprSamplesForAnchor = 3;
const minPprEvidenceWeight = 1.5;
const maxRecentPprSamples = 12;
const pprVatExclusiveGrossUpRate = 0.135;
const pprAnchorStrength = 3;
const maxPprAnchorShare = 0.65;
// Sales older than this never enter the reference: index ratios over such
// spans (2-3x) turn crash-era or site/distressed prices into fake comparables.
const maxPprSampleAgeDays = 8 * 365;
// With enough samples, drop indexed prices this far off the sample median —
// unflagged non-market sales (sites, partial interests) survive the
// notFullMarketPrice filter and otherwise sway small averages.
const pprOutlierMinSamples = 4;
const pprOutlierMaxDeviation = 0.4;

export function activeScenario(setting: BuyerSetting): BudgetScenario {
  return setting.scenarios.find((scenario) => scenario.key === setting.activeScenario) ?? setting.scenarios[0];
}

export function calculateBudget(scenario: BudgetScenario, price: number): BudgetResult {
  const transactionCosts =
    scenario.legalAndClosingCost + scenario.surveyCost + scenario.movingCost + scenario.furnitureBudget;
  const loanLimit = scenario.aipLoan / scenario.maxLtv;
  const usableCash = scenario.savings - transactionCosts - scenario.targetCashBuffer;
  // Up to loanLimit each euro of price needs (1 - LTV + stamp) cash; above it
  // the loan is pinned at AIP, so every extra euro of price is cash-funded.
  // The two segments are continuous at loanLimit.
  const ltvBoundCashLimit = usableCash / (1 - scenario.maxLtv + scenario.stampDutyRate);
  const cashLimit =
    ltvBoundCashLimit <= loanLimit
      ? ltvBoundCashLimit
      : (usableCash + scenario.aipLoan) / (1 + scenario.stampDutyRate);
  const absoluteLimit = Math.max(0, cashLimit);
  const comfortablePrice = Math.max(0, absoluteLimit - scenario.stretchAmount);
  const requiredLoanAtPrice = Math.min(scenario.aipLoan, price * scenario.maxLtv);
  const requiredDepositAtPrice = Math.max(0, price - requiredLoanAtPrice);
  const remainingCashAtPrice =
    scenario.savings -
    transactionCosts -
    price * scenario.stampDutyRate -
    requiredDepositAtPrice;

  let status: BudgetResult["status"] = "Over budget";
  if (price <= comfortablePrice) status = "Comfortable";
  else if (price <= absoluteLimit && scenario.key === "stretch") status = "Stretch";
  else if (price <= absoluteLimit) status = "Within limit";

  return { loanLimit, cashLimit, absoluteLimit, comfortablePrice, remainingCashAtPrice, status };
}

export function evaluateListing(
  listing: Listing,
  street: StreetProfile,
  setting: BuyerSetting,
  params: GeneralParams,
  ppr: PprComparable[],
  lang: Lang = "en",
  priceIndex?: MarketSeriesPoint[] | null
): ListingEvaluation {
  const vm = messages[lang].valuation;
  const scenario = activeScenario(setting);
  const budget = calculateBudget(scenario, listing.listingPrice);
  const bedrooms = listing.bedrooms === 4 || listing.bedrooms === 5 ? 4 : 3;
  const low = bedrooms === 4 ? street.bed4Low : street.bed3Low;
  const high = bedrooms === 4 ? street.bed4High : street.bed3High;
  const refSqm = bedrooms === 4 ? street.bed4RefSqm : street.bed3RefSqm;
  const bandMid = low > 0 && high > 0 ? (low + high) / 2 : 0;
  const indexLookup = buildPriceIndexLookup(priceIndex);
  const pprReference = calculatePprReference(ppr, street.selectKey, bedrooms, indexLookup);
  const anchor = calculateValuationAnchor(bandMid, pprReference.referencePrice, pprReference.totalWeight);
  const valuationBase = anchor.price;
  const sqmDelta = typeof listing.sqm === "number" && refSqm > 0 ? listing.sqm - refSqm : 0;
  const sqmAdjustment =
    sqmDelta >= 0
      ? sqmDelta * params.sqmAdjustPerUnit * params.sqmDiminishingFactor
      : sqmDelta * params.sqmAdjustPerUnit;
  const percentageAdjustments =
    adjustmentForBer(listing.ber) +
    adjustmentForRenovation(listing.renovation) +
    adjustmentForGarden(listing.garden) +
    adjustmentForParking(listing.parking) +
    adjustmentForPlanning(listing.planningRisk);
  const repairCost = listing.repairCost ?? 0;
  const propertyAdjustment = sqmAdjustment + valuationBase * percentageAdjustments - repairCost;
  const modelFairPrice = Math.max(0, valuationBase + propertyAdjustment);
  const suggestedMaxPrice = Math.min(modelFairPrice + params.maxPriceElasticity, budget.absoluteLimit);
  // Never suggest opening negotiations above the hard ceiling.
  const probePrice = Math.max(0, Math.min(modelFairPrice - params.probePriceDiscount, suggestedMaxPrice));
  const listingGap = listing.listingPrice - modelFairPrice;
  const pprSampleCount = pprReference.usedCount;
  const hasEnoughPprEvidence =
    pprReference.usedCount >= minPprSamplesForAnchor && pprReference.totalWeight >= minPprEvidenceWeight;
  // Without a maintained street band the anchor rests entirely on PPR, so weak
  // PPR evidence means the fair/probe/max prices have no reliable basis.
  const priceBasisReliable = hasEnoughPprEvidence || bandMid > 0;
  const flags = collectFlags(listing, street, setting, budget, hasEnoughPprEvidence, lang);
  const score = calculateScore(listing, street, setting.preferences);
  const grade = score >= 85 ? "A" : score >= 75 ? "B" : score >= 65 ? "C" : "D";
  const hasCritical = flags.some((flag) => flag.severity === "Critical");
  const hasHigh = flags.some((flag) => flag.severity === "High");
  const isWorthPrice = listing.listingPrice <= suggestedMaxPrice;
  // Price-derived branches (priority review / proceed cautiously) only run on
  // a reliable price basis; otherwise the evidence gap is the conclusion.
  const conclusion = hasCritical
    ? vm.conclusions.paused
    : !priceBasisReliable
      ? vm.conclusions.insufficientInfo
      : score >= 75 && !hasHigh && isWorthPrice
        ? vm.conclusions.priorityReview
        : score >= 65 && listingGap <= 10000
          ? vm.conclusions.proceedCautiously
          : !hasEnoughPprEvidence
            ? vm.conclusions.insufficientInfo
            : vm.conclusions.notPriority;
  const reasons = buildReasons(listing, street, budget, flags, lang);
  const nextStep = buildNextStep(flags, hasEnoughPprEvidence, lang);

  return {
    modelFairPrice,
    probePrice,
    suggestedMaxPrice,
    listingGap,
    streetReferencePrice: bandMid,
    pprReferencePrice: pprReference.referencePrice,
    pprUsedCount: pprReference.usedCount,
    pprWeight: pprReference.totalWeight,
    propertyAdjustment,
    valuationAnchor: anchor.source,
    score,
    grade,
    conclusion,
    reasons,
    nextStep,
    budget,
    flags,
    pprSampleCount,
    pprEvidence: hasEnoughPprEvidence ? "Enough" : "Insufficient",
    pprIndexed: indexLookup !== null,
    priceBasisReliable,
    areaReference: pickAreaReference(street)
  };
}

// Reference-only band for the evaluation card when the price basis is thin:
// the street's own PPR band when it has enough sales, else the town's, else
// the county's. Purely informational (never an anchor).
const minAreaReferenceSamples = 3;

function pickAreaReference(street: StreetProfile): ListingEvaluation["areaReference"] {
  const streetStats = street.pprStats;
  if (streetStats && streetStats.count >= minAreaReferenceSamples && streetStats.median !== null) {
    return { level: "street", label: street.name, stats: streetStats };
  }
  const town = street.areaStats?.town;
  if (town && town.count >= minAreaReferenceSamples && town.median !== null) {
    return { level: "town", label: town.label ?? street.town, stats: town };
  }
  const county = street.areaStats?.county;
  if (county && county.count >= minAreaReferenceSamples && county.median !== null) {
    return { level: "county", label: county.label ?? street.county, stats: county };
  }
  return null;
}

// Month ("2026-05") -> index value, plus the latest available value. Built
// from the cached CSO RPPI series; null when no series is available.
type PriceIndexLookup = { byMonth: Map<string, number>; latest: number };

function buildPriceIndexLookup(series?: MarketSeriesPoint[] | null): PriceIndexLookup | null {
  if (!series || series.length === 0) return null;
  const byMonth = new Map<string, number>();
  let latest = 0;
  for (const point of series) {
    if (typeof point.value === "number" && point.value > 0) {
      byMonth.set(point.month, point.value);
      latest = point.value;
    }
  }
  return latest > 0 ? { byMonth, latest } : null;
}

function calculatePprReference(
  ppr: PprComparable[],
  streetKey: string,
  bedrooms: 3 | 4,
  indexLookup: PriceIndexLookup | null
): { referencePrice: number | null; usedCount: number; totalWeight: number } {
  const streetSamples = ppr.filter((item) => isUsablePprSample(item, streetKey));
  const exactBedrooms = streetSamples.filter((item) => item.bedrooms === bedrooms);
  const unknownBedrooms = streetSamples.filter((item) => item.bedrooms === "unknown");
  const candidateSamples = exactBedrooms.length >= minPprSamplesForAnchor
    ? exactBedrooms
    : [...exactBedrooms, ...unknownBedrooms];
  const recentSamples = candidateSamples
    .filter((item) => pprRecencyWeight(item.date) > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, maxRecentPprSamples);
  const weighted = weightedAveragePpr(recentSamples, indexLookup);

  return { referencePrice: weighted.price, usedCount: weighted.usedCount, totalWeight: weighted.totalWeight };
}

function calculateValuationAnchor(
  streetReferencePrice: number,
  pprReferencePrice: number | null,
  pprWeight: number
): { price: number; source: ListingEvaluation["valuationAnchor"] } {
  if (pprReferencePrice === null || pprWeight <= 0) {
    return { price: streetReferencePrice, source: "street_band" };
  }
  if (streetReferencePrice <= 0) {
    return { price: pprReferencePrice, source: "ppr" };
  }

  const pprShare = Math.min(maxPprAnchorShare, pprWeight / (pprWeight + pprAnchorStrength));
  return { price: streetReferencePrice * (1 - pprShare) + pprReferencePrice * pprShare, source: "blended" };
}

function isUsablePprSample(item: PprComparable, streetKey: string): boolean {
  return item.streetKey === streetKey && item.price > 0 && item.notFullMarketPrice !== true;
}

function pprPriceForValuation(item: PprComparable, indexLookup: PriceIndexLookup | null): number {
  const grossPrice = item.vatExclusive === true ? item.price * (1 + pprVatExclusiveGrossUpRate) : item.price;
  if (!indexLookup) return grossPrice;
  // Index the sale price to the latest month so a 2021 sale competes on
  // today's price level instead of dragging the anchor down.
  const saleMonthIndex = indexLookup.byMonth.get(item.date.slice(0, 7));
  return saleMonthIndex ? grossPrice * (indexLookup.latest / saleMonthIndex) : grossPrice;
}

function weightedAveragePpr(
  samples: PprComparable[],
  indexLookup: PriceIndexLookup | null
): { price: number | null; totalWeight: number; usedCount: number } {
  const weighted = samples
    .map((sample) => ({ price: pprPriceForValuation(sample, indexLookup), weight: pprRecencyWeight(sample.date) }))
    .filter((sample) => sample.weight > 0);
  const kept = dropPprOutliers(weighted);
  const totalWeight = kept.reduce((sum, sample) => sum + sample.weight, 0);
  if (totalWeight <= 0) return { price: null, totalWeight: 0, usedCount: 0 };
  const price = kept.reduce((sum, sample) => sum + sample.price * sample.weight, 0) / totalWeight;
  return { price, totalWeight, usedCount: kept.length };
}

// Drop samples whose (indexed) price sits far off the sample median. Only
// engages with enough samples for the median to mean something.
function dropPprOutliers(samples: Array<{ price: number; weight: number }>): Array<{ price: number; weight: number }> {
  if (samples.length < pprOutlierMinSamples) return samples;
  const sorted = samples.map((sample) => sample.price).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  if (median <= 0) return samples;
  return samples.filter((sample) => Math.abs(sample.price - median) / median <= pprOutlierMaxDeviation);
}

function pprRecencyWeight(date: string): number {
  const soldAt = new Date(date);
  if (Number.isNaN(soldAt.getTime())) return 0;
  const ageDays = Math.max(0, (Date.now() - soldAt.getTime()) / 86_400_000);
  if (ageDays > maxPprSampleAgeDays) return 0;
  if (ageDays <= 365) return 1;
  if (ageDays <= 730) return 0.5;
  return 0.1;
}

export function normalizedWeights(preferences: ScorePreference): Record<keyof ScorePreference, number> {
  const total = Object.values(preferences).reduce((sum, value) => sum + value, 0) || 1;
  return Object.fromEntries(
    Object.entries(preferences).map(([key, value]) => [key, (value / total) * 100])
  ) as Record<keyof ScorePreference, number>;
}

function calculateScore(listing: Listing, street: StreetProfile, preferences: ScorePreference): number {
  const weights = normalizedWeights(preferences);
  const components: Record<keyof ScorePreference, number> = {
    location: street.locationScore,
    garden: scoreGarden(listing.garden),
    ber: scoreBer(listing.ber),
    planning: scorePlanning(listing.planningRisk),
    commute: street.commuteScore,
    layout: listing.layoutScore === "unknown" ? 3 : listing.layoutScore,
    parking: scoreParking(listing.parking),
    resale: listing.resaleScore === "unknown" ? 3 : listing.resaleScore
  };
  const score = Object.entries(components).reduce((sum, [key, value]) => {
    return sum + (value / 5) * weights[key as keyof ScorePreference];
  }, 0);
  return Math.round(score);
}

function collectFlags(
  listing: Listing,
  street: StreetProfile,
  setting: BuyerSetting,
  budget: BudgetResult,
  hasEnoughPprEvidence: boolean,
  lang: Lang
): RedFlag[] {
  const flags: RedFlag[] = [];
  const rules = setting.hardRules;
  const berLetter = listing.ber.slice(0, 1).toUpperCase();
  const text = messages[lang].valuation.flags;
  const flag = (id: keyof typeof text, severity: RedFlag["severity"]): RedFlag => ({
    id,
    severity,
    title: text[id].title,
    message: text[id].message,
    action: text[id].action
  });

  if (rules.rejectOverAbsoluteBudget && listing.listingPrice > budget.absoluteLimit) {
    flags.push(flag("budget-over", "Critical"));
  }
  if (budget.remainingCashAtPrice < 0) {
    flags.push(flag("cash-negative", "Critical"));
  } else if (budget.remainingCashAtPrice < rules.minCashBuffer) {
    flags.push(flag("cash-buffer", "High"));
  }
  if (listing.bedrooms !== "unknown" && listing.bedrooms < rules.minBedrooms) {
    flags.push(flag("bedrooms", "Critical"));
  }
  if (berRank[berLetter] && berRank[berLetter] < berRank[rules.minBer]) {
    flags.push(flag("ber-low", berLetter === "E" || berLetter === "F" || berLetter === "G" ? "High" : "Medium"));
  }
  if (renovationRank[listing.renovation] && renovationRank[listing.renovation] > renovationRank[rules.maxRenovation]) {
    const severe = listing.renovation === "structural_concern";
    flags.push(flag(severe ? "structural" : "renovation", severe ? "Critical" : "High"));
  }
  if (gardenRank[listing.garden] && gardenRank[listing.garden] < gardenRank[rules.minGarden]) {
    flags.push(flag("garden", "Medium"));
  }
  // commuteMinutes <= 0 means the street's commute has not been measured yet.
  if (street.commuteMinutes > 0 && street.commuteMinutes > rules.maxCommuteMinutes) {
    flags.push(flag("commute", "Medium"));
  }
  if (listing.planningRisk === "Directly Adjacent" && rules.directPlanningAdjacent !== "allow") {
    flags.push(flag("planning-adjacent", rules.directPlanningAdjacent === "reject" ? "High" : "Medium"));
  }
  if ((listing.repairCost ?? 0) >= rules.repairRedFlagThreshold) {
    flags.push(flag("repair-cost", "High"));
  }
  if (listing.heating === "oil") {
    flags.push(flag("oil-heating", "Medium"));
  }
  if (!hasEnoughPprEvidence) {
    flags.push(flag("ppr-low", "Info"));
  }
  if (listing.ber === "Unknown" || !listing.sqm) {
    flags.push(flag("missing-data", "Info"));
  }

  return flags;
}

function buildReasons(listing: Listing, street: StreetProfile, budget: BudgetResult, flags: RedFlag[], lang: Lang): string {
  const vm = messages[lang].valuation;
  const positives = [
    street.locationScore >= 4 ? vm.reasonPositives.highLocation : "",
    scoreGarden(listing.garden) >= 3 ? vm.reasonPositives.gardenOk : "",
    street.commuteScore >= 3 ? vm.reasonPositives.commuteOk : "",
    budget.status !== "Over budget" ? vm.reasonPositives.budgetCovers : ""
  ].filter(Boolean);
  const concerns = flags.filter((flagItem) => flagItem.severity !== "Info").map((flagItem) => flagItem.title);
  return [...positives, ...concerns.map((item) => `${vm.reasonButPrefix}${item}`)].slice(0, 4).join(vm.reasonJoin) || vm.reasonFallback;
}

function buildNextStep(flags: RedFlag[], hasEnoughPprEvidence: boolean, lang: Lang): string {
  const vm = messages[lang].valuation;
  if (flags.some((item) => item.severity === "Critical")) return vm.nextSteps.critical;
  if (flags.some((item) => item.id === "planning-adjacent")) return vm.nextSteps.planningAdjacent;
  if (!hasEnoughPprEvidence) return vm.nextSteps.lowPpr;
  return vm.nextSteps.default;
}

function adjustmentForBer(value: string): number {
  const letter = value.slice(0, 1).toUpperCase();
  if (letter === "A" || letter === "B") return 0.04;
  if (letter === "C") return 0.01;
  if (letter === "E") return -0.05;
  if (letter === "F" || letter === "G") return -0.1;
  return 0;
}

function adjustmentForRenovation(value: string): number {
  return (
    {
      move_in_ready: 0,
      minor_refresh: -0.02,
      moderate_renovation: -0.05,
      major_renovation: -0.09,
      structural_concern: -0.15
    }[value] ?? 0
  );
}

function adjustmentForGarden(value: string): number {
  return ({ very_small: -0.05, none: -0.05, small: -0.03, medium: 0, large: 0.04, very_large: 0.06 }[value] ?? 0);
}

function adjustmentForParking(value: string): number {
  return ({ street_only: -0.02, one_driveway: 0, two_plus_driveway: 0.02, garage: 0.03, allocated: 0 }[value] ?? 0);
}

function adjustmentForPlanning(value: string): number {
  return ({ "None Known": 0, "Possible Nearby": -0.01, "In Construction Nearby": -0.04, "Directly Adjacent": -0.08 }[value] ?? 0);
}

function scoreBer(value: string): number {
  const letter = value.slice(0, 1).toUpperCase();
  if (letter === "A" || letter === "B") return 5;
  if (letter === "C") return 4;
  if (letter === "D") return 3;
  if (letter === "E") return 1;
  if (letter === "F" || letter === "G") return 0;
  return 3;
}

function scoreGarden(value: string): number {
  return ({ none: 0, very_small: 0, small: 1, medium: 3, large: 5, very_large: 5 }[value] ?? 3);
}

function scoreParking(value: string): number {
  return ({ street_only: 1, one_driveway: 3, two_plus_driveway: 5, garage: 5, allocated: 3 }[value] ?? 3);
}

function scorePlanning(value: string): number {
  return ({ "None Known": 5, "Possible Nearby": 3, "In Construction Nearby": 2, "Directly Adjacent": 0 }[value] ?? 3);
}
