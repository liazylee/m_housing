// Dropdown option keys for the listing form. Labels come from lib/i18n.ts or
// are prettified from the key; these arrays define the allowed stored values.
export const optionSets = {
  bedrooms: ["unknown", "2", "3", "4", "5"],
  propertyType: ["unknown", "detached", "semi_detached", "terraced", "end_terrace", "duplex", "apartment", "bungalow"],
  ber: ["Unknown", "A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3", "D1", "D2", "E1", "E2", "F", "G"],
  heating: ["unknown", "gas", "oil", "electric", "heat_pump", "solid_fuel", "mixed"],
  renovation: ["unknown", "move_in_ready", "minor_refresh", "moderate_renovation", "major_renovation", "structural_concern"],
  garden: ["unknown", "none", "very_small", "small", "medium", "large", "very_large"],
  orientation: ["Unknown", "North", "East", "South", "West", "Mixed"],
  parking: ["unknown", "street_only", "one_driveway", "two_plus_driveway", "garage", "allocated"],
  impression: ["unknown", "excellent", "good", "average", "poor"],
  noise: ["unknown", "very_quiet", "quiet", "average", "busy", "very_busy"],
  planning: ["Unknown", "None Known", "Possible Nearby", "In Construction Nearby", "Directly Adjacent"],
  heat: ["unknown", "no_visible_interest", "some_interest", "busy_viewing", "multiple_offers_claimed"],
  status: [
    "Watching",
    "Viewing Booked",
    "Viewed",
    "Revisit Needed",
    "Offer Planned",
    "Offer Submitted",
    "Countered",
    "Rejected",
    "Sale Agreed",
    "Lost",
    "Purchased",
    "Withdrawn",
    "Not pursuing"
  ],
  rejectedReasons: [
    "overpriced",
    "garden_small",
    "low_ber",
    "renovation_risk",
    "planning_risk",
    "location_commute",
    "layout_unsuitable",
    "too_competitive",
    "insufficient_info",
    "other"
  ]
};

export const regionOptions = ["Coosan", "East Bank", "West Bank", "Monksland", "Other"];
export const gradeOptions = ["S", "A", "B", "C", "Watch"];
