import type { BuyerSetting, GeneralParams, Listing, PprComparable, StreetProfile } from "./types";

export const defaultBuyerSetting: BuyerSetting = {
  activeScenario: "conservative",
  mainWorkplace: "tus",
  scenarios: [
    scenario("conservative", "保守", 270000, 40000, 5000, 0),
    scenario("base", "基准", 280000, 40000, 5000, 10000),
    scenario("stretch", "拉伸", 285000, 40000, 3000, 15000)
  ],
  preferences: {
    location: 5,
    garden: 5,
    ber: 4,
    planning: 4,
    commute: 3,
    layout: 2,
    parking: 1,
    resale: 1
  },
  hardRules: {
    minBedrooms: 3,
    minBer: "D",
    minGarden: "medium",
    maxCommuteMinutes: 15,
    maxRenovation: "minor_refresh",
    directPlanningAdjacent: "reject",
    rejectOverAbsoluteBudget: true,
    repairRedFlagThreshold: 20000,
    minCashBuffer: 5000
  }
};

export const defaultGeneralParams: GeneralParams = {
  sqmAdjustPerUnit: 1000,
  sqmDiminishingFactor: 0.7,
  probePriceDiscount: 7500,
  maxPriceElasticity: 5000
};

export const defaultStreets: StreetProfile[] = [
  {
    selectKey: "brawny-drive",
    name: "Brawny Drive",
    region: "Coosan",
    streetGrade: "A",
    locationScore: 5,
    commuteScore: 4,
    commuteMinutes: 12,
    typicalBuildEra: ["1980-99", "2000-09"],
    typicalBER: ["C", "D", "Mixed"],
    typicalGarden: "Medium",
    bed3Low: 255000,
    bed3High: 300000,
    bed4Low: 300000,
    bed4High: 360000,
    bed3RefSqm: 95,
    bed4RefSqm: 120,
    newBuildCompare: "Medium",
    planningRisk: ["None Known"],
    planningRiskDetail: "默认样例数据，正式报价前需要核对规划 portal 与近期 PPR。",
    evidenceStrength: "Medium",
    buyerNotes: "",
    lastReviewedAt: "2026-06-29",
    checklist: ["核对后花园私密性", "确认停车便利度", "看近 12 个月 PPR"]
  },
  {
    selectKey: "coosan-road",
    name: "Coosan Road",
    region: "Coosan",
    streetGrade: "S",
    locationScore: 5,
    commuteScore: 4,
    commuteMinutes: 11,
    typicalBuildEra: ["Mixed"],
    typicalBER: ["C", "D", "Mixed"],
    typicalGarden: "Large",
    bed3Low: 280000,
    bed3High: 345000,
    bed4Low: 340000,
    bed4High: 440000,
    bed3RefSqm: 105,
    bed4RefSqm: 135,
    newBuildCompare: "Low",
    planningRisk: ["Road Works", "Other"],
    planningRiskDetail: "路段差异大，需按具体门牌判断噪音、出入和边界。",
    evidenceStrength: "Low",
    buyerNotes: "",
    lastReviewedAt: "2026-06-29",
    checklist: ["分时段听噪音", "确认道路出入口", "确认边界和排水"]
  },
  {
    selectKey: "monksland-estates",
    name: "Monksland Estates",
    region: "Monksland",
    streetGrade: "B",
    locationScore: 3,
    commuteScore: 3,
    commuteMinutes: 18,
    typicalBuildEra: ["2000-09", "2010-19", "Mixed"],
    typicalBER: ["B", "C", "Mixed"],
    typicalGarden: "Small",
    bed3Low: 230000,
    bed3High: 280000,
    bed4Low: 275000,
    bed4High: 335000,
    bed3RefSqm: 92,
    bed4RefSqm: 118,
    newBuildCompare: "High",
    planningRisk: ["New Build", "Commercial"],
    planningRiskDetail: "新房供应和道路变化需要单独核实，避免只看挂牌价。",
    evidenceStrength: "Medium",
    buyerNotes: "",
    lastReviewedAt: "2026-06-29",
    checklist: ["核对新房竞争", "确认通勤高峰时间", "看花园真实尺寸"]
  }
];

export const defaultPpr: PprComparable[] = [
  ppr("ppr-1", "brawny-drive", "Brawny Drive sample 3-bed", "2025-11-12", 278000, 3, "样例 PPR，对比前需核实面积和状态"),
  ppr("ppr-2", "brawny-drive", "Brawny Drive sample 4-bed", "2025-08-02", 332000, 4, "样例 PPR"),
  ppr("ppr-3", "coosan-road", "Coosan Road sample", "2025-10-19", 365000, 4, "样例 PPR"),
  ppr("ppr-4", "monksland-estates", "Monksland sample", "2026-01-15", 258000, 3, "样例 PPR")
];

export const emptyListing = (): Listing => {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    streetKey: defaultStreets[0].selectKey,
    visitDate: new Date().toISOString().slice(0, 10),
    address: "",
    listingPrice: 0,
    bedrooms: "unknown",
    propertyType: "unknown",
    ber: "Unknown",
    heating: "unknown",
    renovation: "unknown",
    garden: "unknown",
    gardenOrientation: "Unknown",
    parking: "unknown",
    light: "unknown",
    noise: "unknown",
    neighbourImpression: "unknown",
    layoutScore: "unknown",
    resaleScore: "unknown",
    planningRisk: "Unknown",
    viewingHeat: "unknown",
    offerStatus: "Watching",
    checklist: {
      parking: "未核实",
      road: "未核实",
      privacy: "未核实",
      constructionBehind: "未核实",
      maintenance: "未核实",
      damp: "未核实",
      cracks: "未核实",
      roof: "未核实",
      windows: "未核实",
      boiler: "未核实",
      electrics: "未核实",
      berSeen: "否",
      sqmChecked: "否",
      titleAsked: "否",
      planningChecked: "否",
      pprChecked: "否",
      secondViewing: "否",
      surveyorNeed: "建议做"
    },
    starred: false,
    rejectedReasons: [],
    flagStatus: {},
    createdAt: now,
    updatedAt: now
  };
};

function scenario(
  key: "conservative" | "base" | "stretch",
  name: string,
  aipLoan: number,
  savings: number,
  targetCashBuffer: number,
  stretchAmount: number
) {
  return {
    key,
    name,
    aipLoan,
    savings,
    maxLtv: 0.9,
    stampDutyRate: 0.01,
    legalAndClosingCost: 2500,
    surveyCost: 700,
    movingCost: 1500,
    furnitureBudget: 4000,
    targetCashBuffer,
    stretchAmount,
    enabled: true
  };
}

function ppr(
  id: string,
  streetKey: string,
  address: string,
  date: string,
  price: number,
  bedrooms: 3 | 4,
  notes: string
): PprComparable {
  return { id, streetKey, address, date, price, bedrooms, notes };
}
