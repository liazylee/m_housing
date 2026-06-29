import type {
  BudgetResult,
  BudgetScenario,
  BuyerSetting,
  GeneralParams,
  Listing,
  ListingEvaluation,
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

export function activeScenario(setting: BuyerSetting): BudgetScenario {
  return setting.scenarios.find((scenario) => scenario.key === setting.activeScenario) ?? setting.scenarios[0];
}

export function calculateBudget(scenario: BudgetScenario, price: number): BudgetResult {
  const transactionCosts =
    scenario.legalAndClosingCost + scenario.surveyCost + scenario.movingCost + scenario.furnitureBudget;
  const loanLimit = scenario.aipLoan / scenario.maxLtv;
  const usableCash = scenario.savings - transactionCosts - scenario.targetCashBuffer;
  const cashLimit = usableCash / (1 - scenario.maxLtv + scenario.stampDutyRate);
  const absoluteLimit = Math.max(0, Math.min(loanLimit, cashLimit));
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
  ppr: PprComparable[]
): ListingEvaluation {
  const scenario = activeScenario(setting);
  const budget = calculateBudget(scenario, listing.listingPrice);
  const bedrooms = listing.bedrooms === 4 || listing.bedrooms === 5 ? 4 : 3;
  const low = bedrooms === 4 ? street.bed4Low : street.bed3Low;
  const high = bedrooms === 4 ? street.bed4High : street.bed3High;
  const refSqm = bedrooms === 4 ? street.bed4RefSqm : street.bed3RefSqm;
  const bandMid = (low + high) / 2;
  const sqmDelta = typeof listing.sqm === "number" ? listing.sqm - refSqm : 0;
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
  const modelFairPrice = Math.max(0, bandMid + sqmAdjustment + bandMid * percentageAdjustments - repairCost);
  const probePrice = Math.max(0, modelFairPrice - params.probePriceDiscount);
  const suggestedMaxPrice = Math.min(modelFairPrice + params.maxPriceElasticity, budget.absoluteLimit);
  const listingGap = listing.listingPrice - modelFairPrice;
  const flags = collectFlags(listing, street, setting, budget, ppr);
  const score = calculateScore(listing, street, setting.preferences);
  const grade = score >= 85 ? "A" : score >= 75 ? "B" : score >= 65 ? "C" : "D";
  const pprSampleCount = ppr.filter((item) => item.streetKey === street.selectKey).length;
  const hasCritical = flags.some((flag) => flag.severity === "Critical");
  const hasHigh = flags.some((flag) => flag.severity === "High");
  const isWorthPrice = listing.listingPrice <= suggestedMaxPrice;
  const conclusion = hasCritical
    ? "暂停 / 放弃"
    : score >= 75 && !hasHigh && isWorthPrice
      ? "优先复看"
      : score >= 65 && listingGap <= 10000
        ? "谨慎推进"
        : pprSampleCount < 3
          ? "信息不足"
          : "非优先";
  const reasons = buildReasons(listing, street, budget, flags);
  const nextStep = buildNextStep(flags, pprSampleCount);

  return {
    modelFairPrice,
    probePrice,
    suggestedMaxPrice,
    listingGap,
    score,
    grade,
    conclusion,
    reasons,
    nextStep,
    budget,
    flags,
    pprSampleCount,
    pprEvidence: pprSampleCount >= 3 ? "Enough" : "Insufficient"
  };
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
  ppr: PprComparable[]
): RedFlag[] {
  const flags: RedFlag[] = [];
  const rules = setting.hardRules;
  const berLetter = listing.ber.slice(0, 1).toUpperCase();

  if (rules.rejectOverAbsoluteBudget && listing.listingPrice > budget.absoluteLimit) {
    flags.push(flag("budget-over", "Critical", "超预算", "挂牌价高于当前情景绝对上限。除非 AIP、现金或交易条件已真实改变，否则不要把喜欢误写成预算。", "暂停报价，先更新预算情景或放弃。"));
  }
  if (budget.remainingCashAtPrice < 0) {
    flags.push(flag("cash-negative", "Critical", "现金不足", "买入后现金为负，交易费用或首付无法被当前现金覆盖。", "不要报价，先修正现金与贷款假设。"));
  } else if (budget.remainingCashAtPrice < rules.minCashBuffer) {
    flags.push(flag("cash-buffer", "High", "现金缓冲不足", "买入后现金缓冲过薄。任何锅炉、漏水或搬家费用都可能把交易从兴奋变成事故报告。", "降低最高价或保留更高现金缓冲。"));
  }
  if (listing.bedrooms !== "unknown" && listing.bedrooms < rules.minBedrooms) {
    flags.push(flag("bedrooms", "Critical", "卧室数不足", "卧室数低于硬规则最低要求。", "除非生活需求改变，否则不进入 shortlist。"));
  }
  if (berRank[berLetter] && berRank[berLetter] < berRank[rules.minBer]) {
    flags.push(flag("ber-low", berLetter === "E" || berLetter === "F" || berLetter === "G" ? "High" : "Medium", "BER 低于要求", "能源等级偏低：运行成本和未来升级压力可能明显高于 C 级及以上房屋。请把升级路径和成本写进报价，而不是假装它不存在。", "取得 BER 证书并估算升级成本。"));
  }
  if (renovationRank[listing.renovation] && renovationRank[listing.renovation] > renovationRank[rules.maxRenovation]) {
    const severe = listing.renovation === "structural_concern";
    flags.push(flag(severe ? "structural" : "renovation", severe ? "Critical" : "High", severe ? "疑似结构性问题" : "翻修超过容忍度", severe ? "疑似结构性问题：停止依赖中介口头说明，报价前应由 surveyor 判断。" : "需要大翻修：装修不是换窗帘。报价应扣除时间、预算超支和居住不便。", "复看并请专业人士判断。"));
  }
  if (gardenRank[listing.garden] && gardenRank[listing.garden] < gardenRank[rules.minGarden]) {
    flags.push(flag("garden", "Medium", "花园不符合偏好", "花园低于当前最低可接受设置。", "复看时确认真实可用面积和私密性。"));
  }
  if (street.commuteMinutes > rules.maxCommuteMinutes) {
    flags.push(flag("commute", "Medium", "通勤超限", "该街道默认通勤时间超过当前硬规则。", "用高峰时段实测一次。"));
  }
  if (listing.planningRisk === "Directly Adjacent" && rules.directPlanningAdjacent !== "allow") {
    flags.push(flag("planning-adjacent", rules.directPlanningAdjacent === "reject" ? "High" : "Medium", "直接邻接大型项目", "直接邻接大型项目：施工、私密性、道路和未来转售感受需单独评估。", "核对规划边界、施工入口和道路连接点。"));
  }
  if ((listing.repairCost ?? 0) >= rules.repairRedFlagThreshold) {
    flags.push(flag("repair-cost", "High", "维修预算过高", "初步维修预算已达到红旗阈值。请确认这是保守估计，还是尚未发现的问题的开场白。", "报价中扣除维修、时间和风险。"));
  }
  if (listing.heating === "oil") {
    flags.push(flag("oil-heating", "Medium", "油炉供暖", "油炉可接受但需要考虑运行成本、锅炉年龄和未来升级路径。", "看锅炉记录并估算升级成本。"));
  }
  if (ppr.filter((item) => item.streetKey === street.selectKey).length < 3) {
    flags.push(flag("ppr-low", "Info", "可比成交不足", "近期可比成交不足三笔，模型只能做粗略护栏。报价前需要扩大比较范围或等待更多证据。", "补充同区域、同房型、近 12 个月成交。"));
  }
  if (listing.ber === "Unknown" || !listing.sqm) {
    flags.push(flag("missing-data", "Info", "资料未核实", "BER 或面积仍是 Unknown，当前结果只能作为现场记录护栏。", "取得 BER、面积、PPR 和规划信息。"));
  }

  return flags;
}

function buildReasons(listing: Listing, street: StreetProfile, budget: BudgetResult, flags: RedFlag[]): string {
  const positives = [
    street.locationScore >= 4 ? "地段评分较高" : "",
    scoreGarden(listing.garden) >= 3 ? "花园基本符合偏好" : "",
    street.commuteScore >= 3 ? "通勤可接受" : "",
    budget.status !== "Over budget" ? "当前情景预算可覆盖" : ""
  ].filter(Boolean);
  const concerns = flags.filter((flagItem) => flagItem.severity !== "Info").map((flagItem) => flagItem.title);
  return [...positives, ...concerns.map((item) => `但存在${item}`)].slice(0, 4).join("，") || "资料不足，需要先补证据。";
}

function buildNextStep(flags: RedFlag[], pprSampleCount: number): string {
  if (flags.some((item) => item.severity === "Critical")) return "先停止报价，核实预算、结构或卧室等硬规则问题。";
  if (flags.some((item) => item.id === "planning-adjacent")) return "复看后花园，核对规划边界、施工入口和道路连接点。";
  if (pprSampleCount < 3) return "补足近 12 个月 PPR、BER 证书、面积和规划信息后再定最高价。";
  return "安排第二次看房，核对 BER、PPR、维修项和报价上限。";
}

function flag(id: string, severity: RedFlag["severity"], title: string, message: string, action: string): RedFlag {
  return { id, severity, title, message, action };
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
