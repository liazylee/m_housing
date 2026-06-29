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
  street("the-glen", "The Glen", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Large", 285000, 335000, 340000, 430000, 105, 135, "Low", ["None Known"], "成熟家庭型 estate；道路与房型差异大。通勤约 8-15 分钟，需按高峰实测。", "Medium", ["户型", "是否临路", "后院朝向", "年代与翻新质量"]),
  street("auburn-heights", "Auburn Heights", "Coosan", "B", 4, 4, 12, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Medium", 235000, 285000, 285000, 350000, 92, 118, "Low", ["None Known"], "成熟旧 estate；价格敏感。房况与 BER 差距大，通勤约 8-15 分钟。", "Medium", ["BER/油炉", "保温", "长期挂牌原因", "潮湿迹象"]),
  street("coolevin", "Coolevin", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Large", 280000, 330000, 335000, 425000, 102, 132, "Low", ["None Known"], "成熟家庭住宅区；居住感和成熟花园可能胜过新房，停车须逐户看。", "Medium", ["具体位置", "花园私密性", "房龄差", "维修记录"]),
  street("beechpark", "Beechpark", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Large", 290000, 345000, 350000, 445000, 105, 138, "Low", ["None Known"], "成熟、偏家庭型，供应相对少。需避免为名声付过高溢价。", "Medium", ["实际面积", "BER", "花园", "安静度", "转售吸引力"]),
  street("the-elms", "The Elms", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 275000, 325000, 325000, 410000, 100, 128, "Low", ["None Known"], "成熟 estate，逐门牌差异大；适合长期自住筛选。", "Medium", ["花园是否够深", "是否临主路", "翻修质量", "停车"]),

  street("woodville-lawns", "Woodville Lawns", "East Bank", "A", 4, 5, 9, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 260000, 315000, 315000, 390000, 98, 125, "Medium", ["None Known"], "成熟二手 estate；靠 TUS/市区，成熟社区转售便利。", "Medium", ["停车", "临路", "房屋翻新历史", "花园真实尺寸"]),
  street("woodville-grange", "Woodville Grange", "East Bank", "A", 4, 5, 9, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Medium", 265000, 320000, 320000, 395000, 98, 126, "Medium", ["None Known"], "成熟家庭 estate；靠 TUS、成熟配置，二手和新房错位较小。", "Medium", ["房龄", "布局", "BER", "维修记录"]),
  street("the-orchard", "The Orchard", "East Bank", "B", 4, 5, 9, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Mixed", 235000, 290000, 290000, 355000, 88, 112, "Medium", ["None Known"], "成熟 estate；排屋与半独立混合，停车要实测。", "Medium", ["排屋隔音", "花园深度", "停车", "管理状况"]),
  street("cartron-drive", "Cartron Drive", "East Bank", "A", 4, 5, 8, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Mixed", 245000, 300000, 300000, 365000, 92, 118, "Medium", ["None Known"], "成熟、通勤友好 estate；TUS 通勤优势强，预算更可控。", "Medium", ["花园规模", "是否临路", "C/D BER 细节", "供暖"]),
  street("roslevin-lawn", "Roslevin Lawn", "East Bank", "C", 3, 5, 8, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Small", 205000, 255000, 250000, 315000, 82, 105, "Medium", ["None Known"], "较旧 estate，入场价敏感；多为较紧凑的 2-3 房排屋/半独立。", "Medium", ["面积小", "油炉/BER", "布局", "转售圈层"]),
  street("cloghanboy-avenue", "Cloghanboy Avenue", "East Bank", "B", 4, 5, 8, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 245000, 300000, 300000, 370000, 94, 120, "Medium", ["Road Works"], "成熟、靠主干道服务设施；停车与交通噪音逐户差异。", "Medium", ["Ballymahon Road 噪音", "后院", "车流", "门牌位置"]),
  street("ballymahon-road-residential", "Ballymahon Road 住宅支路", "East Bank", "C", 3, 5, 8, ["pre-1980", "1980-99", "Mixed"], ["C", "D", "E+", "Mixed"], "Mixed", 210000, 280000, 275000, 360000, 90, 118, "Medium", ["Road Works", "Commercial"], "主路周边的旧/混合住宅；个体差异非常大。", "Low", ["主路噪音", "出入口", "逆光", "停车", "后院"]),

  street("brawny-drive", "Brawny Drive", "East Bank", "B", 4, 4, 10, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Medium", 245000, 300000, 300000, 360000, 95, 120, "High", ["New Build", "Road Works"], "成熟 estate，但处于东部供应走廊；老房与新盘强对照。", "Medium", ["后院边界", "道路连接", "施工路线", "油炉/BER"]),
  street("brawny-square", "Brawny Square", "East Bank", "Watch", 3, 4, 10, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Mixed", 220000, 275000, 275000, 340000, 88, 112, "High", ["New Build", "Road Works"], "成熟 estate，可能受路网变化感知影响；入场价较低。", "Medium", ["道路组织", "施工临近性", "私密性", "停车"]),
  street("brawny-road", "Brawny Road", "East Bank", "Watch", 3, 4, 10, ["pre-1980", "1980-99", "2020+", "Mixed"], ["A-B", "C", "D", "Mixed"], "Mixed", 225000, 295000, 290000, 375000, 92, 120, "High", ["New Build", "Road Works"], "较直接面对东部新开发走廊；老房与新建界面混合。", "Low", ["建筑界面", "视线", "噪音", "施工路线", "道路连接"]),
  street("drumaconn", "Drumaconn", "East Bank", "B", 4, 4, 10, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Medium", 235000, 290000, 290000, 355000, 92, 118, "High", ["New Build", "Road Works"], "成熟 estate，靠东部扩张地带；需核 Cornamaddy 94 边界/通行路线。", "Medium", ["Cornamaddy 94 边界", "施工期", "新房竞争", "通行路线"]),
  street("cornamaddy-court", "Cornamaddy Court", "East Bank", "A", 4, 4, 10, ["2020+"], ["A-B"], "Small", 315000, 365000, 365000, 455000, 95, 125, "High", ["New Build"], "新房/A 级对照，不与旧房混为一谈；按开发商实际库存核。", "Medium", ["实际交付期", "附加项目", "地块朝向", "服务费"]),

  street("bonavalley-drive", "Bonavalley Drive", "East Bank", "B", 4, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 245000, 300000, 300000, 375000, 95, 122, "Low", ["None Known"], "成熟、安静型住宅区；相对安静，生活感较稳。", "Medium", ["房龄", "供暖", "保温", "步行便利"]),
  street("meadowbrook", "Meadowbrook", "East Bank", "C", 3, 4, 12, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Mixed", 205000, 260000, 260000, 330000, 85, 110, "Low", ["None Known"], "成熟旧 estate，价格敏感；2-4 房混合。", "Medium", ["BER", "屋面", "油炉", "停车", "内部状态"]),
  street("willow-park", "Willow Park", "East Bank", "C", 3, 4, 12, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Mixed", 200000, 255000, 255000, 325000, 84, 108, "Low", ["None Known"], "成熟旧 estate，预算敏感；适合做价值比较。", "Medium", ["房屋升级", "邻近设施", "转售面", "停车"]),
  street("st-kierans-terrace", "St Kieran's Terrace", "East Bank", "C", 3, 5, 8, ["pre-1980"], ["D", "E+", "Mixed"], "Small", 170000, 230000, 225000, 290000, 78, 100, "None", ["Commercial", "Other"], "靠中心的旧排屋街段；入场总价低、接近市区。", "Low", ["停车", "潮湿", "隔音", "产权", "短期出租影响"]),
  street("battery-heights", "Battery Heights", "East Bank", "B", 4, 5, 9, ["pre-1980", "1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 240000, 300000, 300000, 380000, 95, 122, "Low", ["None Known"], "成熟住宅街区，离中心较近；中心便利与通勤之间平衡。", "Medium", ["停车", "主路", "建筑状态", "安静度"]),

  street("sli-an-choiste", "Slí An Choiste", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 230000, 285000, 285000, 350000, 92, 118, "High", ["New Build", "Road Works"], "成熟大 estate；部分门牌直接受未来开发影响，跨河高峰需实测。", "Medium", ["是否靠新项目边界", "施工入口", "Old Tuam Road 交通", "跨河通勤"]),
  street("lus-na-greine", "Lus na Gréine", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 235000, 290000, 290000, 355000, 92, 118, "Medium", ["New Build"], "成熟 estate，规模较小；相对成熟、家庭用途明确。", "Medium", ["跨河通勤", "周边新增供给", "房龄", "停车"]),
  street("monksfield", "Monksfield", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 240000, 295000, 295000, 365000, 94, 122, "Medium", ["New Build"], "规模较大的家庭型 estate；选择多、成熟生活圈。", "Medium", ["跨河拥堵", "具体街段", "维修差异", "BER"]),
  street("ros-ard", "Ros Ard", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 235000, 290000, 290000, 355000, 92, 118, "Medium", ["New Build"], "成熟 estate；相对成熟、家庭导向。", "Medium", ["跨河通勤", "BER", "花园私密性", "房况"]),
  street("barleyfields", "Barleyfields", "Monksland", "B", 3, 3, 16, ["2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 250000, 305000, 305000, 375000, 96, 124, "Medium", ["New Build"], "较新/中龄 estate，房型更一致；家庭用途明确。", "Medium", ["高峰过桥", "具体地块", "BER", "停车"]),
  street("forest-mill", "Forest Mill", "Monksland", "C", 3, 3, 16, ["2000-09", "Mixed"], ["C", "D", "Mixed"], "Mixed", 220000, 275000, 275000, 340000, 88, 112, "Medium", ["New Build"], "规模较小的 estate，供应不连续；入场价可能相对可控。", "Medium", ["跨河通勤", "花园大小", "房况", "停车"])
];

export const defaultPpr: PprComparable[] = [
  ppr("ppr-1", "brawny-drive", "Brawny Drive sample 3-bed", "2025-11-12", 278000, 3, "样例 PPR，对比前需核实面积和状态"),
  ppr("ppr-2", "brawny-drive", "Brawny Drive sample 4-bed", "2025-08-02", 332000, 4, "样例 PPR"),
  ppr("ppr-3", "the-glen", "The Glen sample 4-bed", "2025-10-19", 365000, 4, "样例 PPR，对比前需核实面积和状态"),
  ppr("ppr-4", "sli-an-choiste", "Slí An Choiste sample 3-bed", "2026-01-15", 258000, 3, "样例 PPR，对比前需核实面积和状态")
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

function street(
  selectKey: string,
  name: string,
  region: StreetProfile["region"],
  streetGrade: StreetProfile["streetGrade"],
  locationScore: number,
  commuteScore: number,
  commuteMinutes: number,
  typicalBuildEra: string[],
  typicalBER: string[],
  typicalGarden: StreetProfile["typicalGarden"],
  bed3Low: number,
  bed3High: number,
  bed4Low: number,
  bed4High: number,
  bed3RefSqm: number,
  bed4RefSqm: number,
  newBuildCompare: StreetProfile["newBuildCompare"],
  planningRisk: string[],
  planningRiskDetail: string,
  evidenceStrength: StreetProfile["evidenceStrength"],
  checklist: string[]
): StreetProfile {
  return {
    selectKey,
    name,
    region,
    streetGrade,
    locationScore,
    commuteScore,
    commuteMinutes,
    typicalBuildEra,
    typicalBER,
    typicalGarden,
    bed3Low,
    bed3High,
    bed4Low,
    bed4High,
    bed3RefSqm,
    bed4RefSqm,
    newBuildCompare,
    planningRisk,
    planningRiskDetail,
    evidenceStrength,
    buyerNotes: "",
    lastReviewedAt: "2026-06-29",
    checklist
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
