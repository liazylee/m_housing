// CSO HPM09 "Residential Property Price Index" region codes (houses) and the
// county -> region mapping (NUTS3 2016 as used by the CSO RPPI). Pure data,
// shared by the server (snapshot assembly) and the client (per-street
// deflator choice in the valuation).

export const RPPI_NATIONAL_HOUSES = "01";

export const RPPI_HOUSE_REGIONS: Record<string, string> = {
  "01": "National - houses",
  "06": "Dublin - houses",
  "21": "Border - houses",
  "14": "Midland - houses",
  "15": "West - houses",
  "22": "Mid-East - houses",
  "23": "Mid-West - houses",
  "24": "South-East - houses",
  "19": "South-West - houses"
};

const countyRegion: Record<string, string> = {
  Dublin: "06",
  Cavan: "21", Donegal: "21", Leitrim: "21", Monaghan: "21", Sligo: "21",
  Laois: "14", Longford: "14", Offaly: "14", Westmeath: "14",
  Galway: "15", Mayo: "15", Roscommon: "15",
  Kildare: "22", Louth: "22", Meath: "22", Wicklow: "22",
  Clare: "23", Limerick: "23", Tipperary: "23",
  Carlow: "24", Kilkenny: "24", Waterford: "24", Wexford: "24",
  Cork: "19", Kerry: "19"
};

// Region code for a county; unknown/empty counties fall back to the national
// houses index.
export function rppiRegionForCounty(county: string | undefined): string {
  return (county && countyRegion[county]) || RPPI_NATIONAL_HOUSES;
}
