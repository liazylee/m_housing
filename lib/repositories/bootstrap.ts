import "server-only";

import { sqlite, getMeta, setMeta } from "../db";
import { defaultBuyerSetting, defaultGeneralParams, defaultPois, defaultPpr, defaultStreets } from "../seed";
import { getStreetData, upsertStreet, deleteStreet } from "./StreetRepository";
import { upsertPpr, deletePprForStreet, recomputeAllBandStats } from "./PprRepository";
import { hasListingsForStreet } from "./ListingRepository";
import { getOwnerUserId, getPoi, upsertPoi } from "./PoiRepository";
import { wasDeletedByUser } from "./RevisionRepository";

// One-time database seeding and street-catalog migration. Called by services
// before serving reads so first access lazily seeds the database.

// Bumping this re-runs the starter-catalog sync, which only INSERTS missing
// rows: shared street data is collaboratively edited, so an existing profile
// (however it was changed) is never overwritten by the seed again.
const streetCatalogVersion = "2026-08-17-nationwide-keys-v3";
const staleSeedStreetKeys = ["coosan-road", "monksland-estates"];
const poiSeedVersion = "2026-07-27-default-pois-v1";

// One-shot fill of the PPR band columns / ppr_stats after the typed PPR
// schema landed (the importer keeps them current afterwards).
const pprBandStatsVersion = "2026-08-17-bands-v1";

function ensurePprBandStats() {
  if (getMeta<string>("pprBandStatsVersion") === pprBandStatsVersion) return;
  // The importer stamps pprStatsVersion after its own recompute; skip the
  // (nationwide: multi-second) pass when it has already run.
  if (!getMeta<string>("pprStatsVersion")) recomputeAllBandStats();
  setMeta("pprBandStatsVersion", pprBandStatsVersion);
}

export function ensureSeeded() {
  const seeded = getMeta<boolean>("seeded");
  if (seeded) {
    ensureStreetCatalog();
    ensureDefaultPois();
    ensurePprBandStats();
    return;
  }

  const seed = sqlite.transaction(() => {
    setMeta("seeded", true);
    setMeta("streetCatalogVersion", streetCatalogVersion);
    setMeta("buyerSetting", defaultBuyerSetting);
    setMeta("generalParams", defaultGeneralParams);
    defaultStreets.forEach((street) => upsertStreet(street));
    defaultPpr.forEach((item) => {
      const street = defaultStreets.find((candidate) => candidate.selectKey === item.streetKey);
      upsertPpr({ ...item, source: "seed" }, { county: street?.county ?? "", town: street?.town ?? "", area: street?.area ?? "" });
    });
  });

  seed();
  ensureDefaultPois();
  ensurePprBandStats();
}

// One-shot POI seeding (insert-if-absent behind a version marker) so existing
// databases pick the defaults up once and user deletions are never resurrected.
function ensureDefaultPois() {
  if (getMeta<string>("poiSeedVersion") === poiSeedVersion) return;

  // The Athlone starter POIs belong to the owner (unclaimed until one exists,
  // then claimLegacyData hands them over).
  const owner = getOwnerUserId() ?? "";
  const sync = sqlite.transaction(() => {
    defaultPois.forEach((poi) => {
      if (!getPoi(poi.id)) upsertPoi({ ...poi, userId: owner });
    });
    setMeta("poiSeedVersion", poiSeedVersion);
  });

  sync();
}

function ensureStreetCatalog() {
  if (getMeta<string>("streetCatalogVersion") === streetCatalogVersion) return;

  const sync = sqlite.transaction(() => {
    defaultStreets.forEach((street) => {
      if (getStreetData(street.selectKey) || wasDeletedByUser("street", street.selectKey)) return;
      upsertStreet(street);
    });
    // Sample PPR rows are seeded on the fresh-DB path only (ensureSeeded):
    // users delete them once real sales are in, and they must stay gone.
    staleSeedStreetKeys.forEach((selectKey) => {
      if (hasListingsForStreet(selectKey)) return;
      deletePprForStreet(selectKey);
      deleteStreet(selectKey);
    });
    setMeta("streetCatalogVersion", streetCatalogVersion);
  });

  sync();
}
