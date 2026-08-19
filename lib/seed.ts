import type { BuyerSetting, GeneralParams, Listing, Poi, PprComparable, StreetProfile } from "./types";
import { buildStreetKey } from "./streetKey";

// crypto.randomUUID only exists in secure contexts (https / localhost); the
// deployed site is served over plain http, where only getRandomValues is
// available, so fall back to assembling a v4 UUID by hand.
function safeUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const defaultBuyerSetting: BuyerSetting = {
  activeScenario: "conservative",
  mainWorkplace: "tus",
  scenarios: [
    scenario("conservative", "Conservative", 270000, 40000, 5000, 0),
    scenario("base", "Base", 280000, 40000, 5000, 10000),
    scenario("stretch", "Stretch", 285000, 40000, 3000, 15000)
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

// Seed POIs for the owner account ("tus" is the default mainWorkplace). Coordinates
// verified against Nominatim 2026-07 (the campus is still mapped in OSM under
// its pre-TUS name "Athlone Institute of Technology").
export const defaultPois: Poi[] = [
  { id: "tus", label: "TUS Athlone", address: "TUS Athlone Campus (AIT), Dublin Road, Athlone", lat: 53.41570, lng: -7.89999, source: "seed", createdAt: "2026-07-27T00:00:00.000Z" },
  { id: "ida", label: "IDA Business & Technology Park", address: "Garrycastle, Athlone", lat: 53.41830, lng: -7.89680, source: "seed", createdAt: "2026-07-27T00:00:00.000Z" },
  { id: "town_centre", label: "Athlone Town Centre", address: "Athlone, Co. Westmeath", lat: 53.42284, lng: -7.94259, source: "seed", createdAt: "2026-07-27T00:00:00.000Z" }
];

// Curated Athlone starter catalog. The first argument of street() is the
// pre-2026-08 key; profiles now carry the nationwide
// `<county>--<town>--<street>` key and the old one is kept only so the boot
// migration can rename rows in existing databases (see lib/db.ts).
export const legacySeedStreetKeys: Record<string, string> = {};

export const defaultStreets: StreetProfile[] = [
  street("the-glen", "The Glen", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Large", 285000, 335000, 340000, 430000, 105, 135, "Low", ["None Known"], "Mature family estate; roads and house types vary widely. Commute ~8-15 min, verify at peak.", "Medium", ["Layout", "Roadside or not", "Rear garden orientation", "Era & refurb quality"]),
  street("auburn-heights", "Auburn Heights", "Coosan", "B", 4, 4, 12, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Medium", 235000, 285000, 285000, 350000, 92, 118, "Low", ["None Known"], "Mature older estate; price-sensitive. Wide spread in condition and BER, commute ~8-15 min.", "Medium", ["BER / oil heating", "Insulation", "Reason for long listing", "Damp signs"]),
  street("coolevin", "Coolevin", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Large", 280000, 330000, 335000, 425000, 102, 132, "Low", ["None Known"], "Mature family residential area; livability and mature gardens may beat new builds, check parking per house.", "Medium", ["Exact location", "Garden privacy", "Age difference", "Maintenance records"]),
  street("beechpark", "Beechpark", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Large", 290000, 345000, 350000, 445000, 105, 138, "Low", ["None Known"], "Mature, family-oriented, relatively low supply. Avoid overpaying a premium for reputation.", "Medium", ["Actual area", "BER", "Garden", "Quietness", "Resale appeal"]),
  street("the-elms", "The Elms", "Coosan", "A", 5, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 275000, 325000, 325000, 410000, 100, 128, "Low", ["None Known"], "Mature estate, big house-by-house variation; suits long-term owner-occupier screening.", "Medium", ["Garden depth", "On a main road?", "Refurb quality", "Parking"]),

  street("woodville-lawns", "Woodville Lawns", "East Bank", "A", 4, 5, 9, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 260000, 315000, 315000, 390000, 98, 125, "Medium", ["None Known"], "Mature second-hand estate; near TUS/town, easy resale in an established community.", "Medium", ["Parking", "Roadside", "Refurb history", "Real garden size"]),
  street("woodville-grange", "Woodville Grange", "East Bank", "A", 4, 5, 9, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Medium", 265000, 320000, 320000, 395000, 98, 126, "Medium", ["None Known"], "Mature family estate; near TUS, established spec, small gap between second-hand and new builds.", "Medium", ["Age", "Layout", "BER", "Maintenance records"]),
  street("the-orchard", "The Orchard", "East Bank", "B", 4, 5, 9, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Mixed", 235000, 290000, 290000, 355000, 88, 112, "Medium", ["None Known"], "Mature estate; mix of terraced and semi-detached, verify parking on site.", "Medium", ["Terrace sound insulation", "Garden depth", "Parking", "Management condition"]),
  street("cartron-drive", "Cartron Drive", "East Bank", "A", 4, 5, 8, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Mixed", 245000, 300000, 300000, 365000, 92, 118, "Medium", ["None Known"], "Mature, commute-friendly estate; strong TUS commute, more controllable budget.", "Medium", ["Garden size", "On a main road?", "C/D BER details", "Heating"]),
  street("roslevin-lawn", "Roslevin Lawn", "East Bank", "C", 3, 5, 8, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Small", 205000, 255000, 250000, 315000, 82, 105, "Medium", ["None Known"], "Older estate, entry-price sensitive; mostly compact 2-3 bed terraced/semi.", "Medium", ["Small area", "Oil heating / BER", "Layout", "Resale segment"]),
  street("cloghanboy-avenue", "Cloghanboy Avenue", "East Bank", "B", 4, 5, 8, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 245000, 300000, 300000, 370000, 94, 120, "Medium", ["Road Works"], "Mature, near main-road amenities; parking and traffic noise vary house by house.", "Medium", ["Ballymahon Road noise", "Rear garden", "Traffic", "House position"]),
  street("ballymahon-road-residential", "Ballymahon Road residential spur", "East Bank", "C", 3, 5, 8, ["pre-1980", "1980-99", "Mixed"], ["C", "D", "E+", "Mixed"], "Mixed", 210000, 280000, 275000, 360000, 90, 118, "Medium", ["Road Works", "Commercial"], "Older/mixed housing around the main road; very large individual variation.", "Low", ["Main-road noise", "Access", "Backlight", "Parking", "Rear garden"]),

  street("brawny-drive", "Brawny Drive", "East Bank", "B", 4, 4, 10, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Medium", 245000, 300000, 300000, 360000, 95, 120, "High", ["New Build", "Road Works"], "Mature estate, but in the eastern supply corridor; strong contrast between old houses and new schemes.", "Medium", ["Rear garden boundary", "Road connection", "Construction route", "Oil heating / BER"]),
  street("brawny-square", "Brawny Square", "East Bank", "Watch", 3, 4, 10, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Mixed", 220000, 275000, 275000, 340000, 88, 112, "High", ["New Build", "Road Works"], "Mature estate, may be affected by perceived road-network changes; lower entry price.", "Medium", ["Road layout", "Proximity to construction", "Privacy", "Parking"]),
  street("brawny-road", "Brawny Road", "East Bank", "Watch", 3, 4, 10, ["pre-1980", "1980-99", "2020+", "Mixed"], ["A-B", "C", "D", "Mixed"], "Mixed", 225000, 295000, 290000, 375000, 92, 120, "High", ["New Build", "Road Works"], "Faces the eastern new-development corridor more directly; mixed old-house and new-build interface.", "Low", ["Building interface", "Sightlines", "Noise", "Construction route", "Road connection"]),
  street("drumaconn", "Drumaconn", "East Bank", "B", 4, 4, 10, ["1980-99", "2000-09", "Mixed"], ["C", "D", "Mixed"], "Medium", 235000, 290000, 290000, 355000, 92, 118, "High", ["New Build", "Road Works"], "Mature estate, near the eastern expansion zone; check Cornamaddy 94 boundary/access route.", "Medium", ["Cornamaddy 94 boundary", "Construction period", "New-build competition", "Access route"]),
  street("cornamaddy-court", "Cornamaddy Court", "East Bank", "A", 4, 4, 10, ["2020+"], ["A-B"], "Small", 315000, 365000, 365000, 455000, 95, 125, "High", ["New Build"], "New-build / A-rated comparison, don't lump in with older houses; check against the developer's actual stock.", "Medium", ["Actual delivery date", "Add-on items", "Plot orientation", "Service charge"]),

  street("bonavalley-drive", "Bonavalley Drive", "East Bank", "B", 4, 4, 12, ["1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 245000, 300000, 300000, 375000, 95, 122, "Low", ["None Known"], "Mature, quiet residential area; relatively quiet and stable feel.", "Medium", ["Age", "Heating", "Insulation", "Walkability"]),
  street("meadowbrook", "Meadowbrook", "East Bank", "C", 3, 4, 12, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Mixed", 205000, 260000, 260000, 330000, 85, 110, "Low", ["None Known"], "Mature older estate, price-sensitive; mix of 2-4 bed.", "Medium", ["BER", "Roof", "Oil heating", "Parking", "Interior condition"]),
  street("willow-park", "Willow Park", "East Bank", "C", 3, 4, 12, ["pre-1980", "1980-99", "Mixed"], ["D", "E+", "Mixed"], "Mixed", 200000, 255000, 255000, 325000, 84, 108, "Low", ["None Known"], "Mature older estate, budget-sensitive; good for value comparison.", "Medium", ["House upgrades", "Nearby amenities", "Resale aspect", "Parking"]),
  street("st-kierans-terrace", "St Kieran's Terrace", "East Bank", "C", 3, 5, 8, ["pre-1980"], ["D", "E+", "Mixed"], "Small", 170000, 230000, 225000, 290000, 78, 100, "None", ["Commercial", "Other"], "Older terraced section near the centre; low total entry price, close to town.", "Low", ["Parking", "Damp", "Sound insulation", "Title", "Short-let impact"]),
  street("battery-heights", "Battery Heights", "East Bank", "B", 4, 5, 9, ["pre-1980", "1980-99", "Mixed"], ["C", "D", "Mixed"], "Medium", 240000, 300000, 300000, 380000, 95, 122, "Low", ["None Known"], "Mature residential block, fairly close to the centre; balance of central convenience and commute.", "Medium", ["Parking", "Main road", "Building condition", "Quietness"]),

  street("sli-an-choiste", "Slí An Choiste", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 230000, 285000, 285000, 350000, 92, 118, "High", ["New Build", "Road Works"], "Large mature estate; some houses are directly affected by future development, verify cross-river peak commute.", "Medium", ["Near a new-project boundary?", "Construction access", "Old Tuam Road traffic", "Cross-river commute"]),
  street("lus-na-greine", "Lus na Gréine", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 235000, 290000, 290000, 355000, 92, 118, "Medium", ["New Build"], "Mature, smaller-scale estate; relatively established, clearly family-oriented.", "Medium", ["Cross-river commute", "Nearby new supply", "Age", "Parking"]),
  street("monksfield", "Monksfield", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 240000, 295000, 295000, 365000, 94, 122, "Medium", ["New Build"], "Larger family estate; lots of choice, established living area.", "Medium", ["Cross-river congestion", "Exact section", "Maintenance variation", "BER"]),
  street("ros-ard", "Ros Ard", "Monksland", "B", 3, 3, 16, ["2000-09", "2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 235000, 290000, 290000, 355000, 92, 118, "Medium", ["New Build"], "Mature estate; relatively established, family-oriented.", "Medium", ["Cross-river commute", "BER", "Garden privacy", "Condition"]),
  street("barleyfields", "Barleyfields", "Monksland", "B", 3, 3, 16, ["2010-19", "Mixed"], ["B", "C", "Mixed"], "Medium", 250000, 305000, 305000, 375000, 96, 124, "Medium", ["New Build"], "Newer/mid-age estate, more consistent house types; clearly family-oriented.", "Medium", ["Bridge at peak", "Exact plot", "BER", "Parking"]),
  street("forest-mill", "Forest Mill", "Monksland", "C", 3, 3, 16, ["2000-09", "Mixed"], ["C", "D", "Mixed"], "Mixed", 220000, 275000, 275000, 340000, 88, 112, "Medium", ["New Build"], "Smaller estate, intermittent supply; entry price may be relatively controllable.", "Medium", ["Cross-river commute", "Garden size", "Condition", "Parking"])
];

export const defaultPpr: PprComparable[] = [
  ppr("ppr-1", legacySeedStreetKeys["brawny-drive"], "Brawny Drive sample 3-bed", "2025-11-12", 278000, 3, "Sample PPR; verify area and condition before comparing"),
  ppr("ppr-2", legacySeedStreetKeys["brawny-drive"], "Brawny Drive sample 4-bed", "2025-08-02", 332000, 4, "Sample PPR"),
  ppr("ppr-3", legacySeedStreetKeys["the-glen"], "The Glen sample 4-bed", "2025-10-19", 365000, 4, "Sample PPR; verify area and condition before comparing"),
  ppr("ppr-4", legacySeedStreetKeys["sli-an-choiste"], "Slí An Choiste sample 3-bed", "2026-01-15", 258000, 3, "Sample PPR; verify area and condition before comparing")
];

export const emptyListing = (): Listing => {
  const now = new Date().toISOString();
  return {
    id: safeUUID(),
    // No default street: the catalog is nationwide, the user picks one.
    streetKey: "",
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
      parking: "unverified",
      road: "unverified",
      privacy: "unverified",
      constructionBehind: "unverified",
      maintenance: "unverified",
      damp: "unverified",
      cracks: "unverified",
      roof: "unverified",
      windows: "unverified",
      boiler: "unverified",
      electrics: "unverified",
      berSeen: "no",
      sqmChecked: "no",
      titleAsked: "no",
      planningChecked: "no",
      pprChecked: "no",
      secondViewing: "no",
      surveyorNeed: "recommended"
    },
    starred: false,
    rejectedReasons: [],
    flagStatus: {},
    createdAt: now,
    updatedAt: now
  };
};

// Blank street for the editor; the server assigns selectKey from
// county/town/name on create.
export function emptyStreet(): StreetProfile {
  return {
    selectKey: "",
    name: "",
    county: "",
    town: "",
    area: "",
    source: "manual",
    streetGrade: "C",
    locationScore: 3,
    commuteScore: 3,
    commuteMinutes: 15,
    typicalBuildEra: ["Mixed"],
    typicalBER: ["Mixed"],
    typicalGarden: "Mixed",
    bed3Low: 0,
    bed3High: 0,
    bed4Low: 0,
    bed4High: 0,
    bed3RefSqm: 95,
    bed4RefSqm: 120,
    newBuildCompare: "Medium",
    planningRisk: ["None Known"],
    planningRiskDetail: "",
    evidenceStrength: "Low",
    buyerNotes: "",
    lastReviewedAt: new Date().toISOString().slice(0, 10),
    checklist: []
  };
}

export function emptyPpr(streetKey: string): PprComparable {
  const id = safeUUID();
  return {
    id: `ppr-${id}`,
    streetKey,
    address: "",
    date: new Date().toISOString().slice(0, 10),
    price: 0,
    bedrooms: "unknown",
    notes: ""
  };
}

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
  legacyKey: string,
  name: string,
  area: "Coosan" | "East Bank" | "West Bank" | "Monksland",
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
  // Athlone straddles the Shannon: the west bank and Monksland are Co.
  // Roscommon, everything else Co. Westmeath.
  const county = area === "West Bank" || area === "Monksland" ? "Roscommon" : "Westmeath";
  const town = "Athlone";
  const selectKey = buildStreetKey(county, town, name);
  legacySeedStreetKeys[legacyKey] = selectKey;
  return {
    selectKey,
    name,
    county,
    town,
    area,
    source: "seed",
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
