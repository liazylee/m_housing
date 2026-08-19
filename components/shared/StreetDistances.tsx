"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, MapPinned, RefreshCw } from "lucide-react";
import { useT } from "@/components/i18n";
import { apiJson } from "@/lib/api";
import type { BuyerSetting, StreetDistancesResult, StreetProfile } from "@/lib/types";

function formatMeters(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`;
}

// Distance chips for one street. The GET is a pure cache read (no external
// calls), so it can run on every street selection; the POST triggers the
// server-side Nominatim/OSRM round trip and is always user-initiated.
export function StreetDistances({
  streetKey,
  street,
  className = "panel"
}: {
  streetKey: string;
  // Full profile of the same street; enables the "set as commute minutes"
  // shortcut on the row matching BuyerSetting.mainWorkplace.
  street?: StreetProfile;
  className?: string;
}) {
  const t = useT();
  const d = t.distances;
  const queryClient = useQueryClient();
  // Shares the workbench's ["settings"] cache entry; resolves instantly.
  const settingQuery = useQuery({ queryKey: ["settings"], queryFn: () => apiJson<BuyerSetting>("/api/settings") });
  const mainWorkplace = settingQuery.data?.mainWorkplace;
  const applyCommute = useMutation({
    mutationFn: (minutes: number) =>
      apiJson<StreetProfile>("/api/streets", { method: "PUT", body: JSON.stringify({ ...street, commuteMinutes: minutes }) }),
    // A 409 means someone else saved this street since it was loaded; the
    // invalidation refetches the fresh copy so the next click applies to it.
    onSettled: () => queryClient.invalidateQueries()
  });
  const applyStale = applyCommute.isError && (applyCommute.error as { code?: string } | null)?.code === "stale";
  const query = useQuery({
    queryKey: ["street-distances", streetKey],
    enabled: Boolean(streetKey),
    queryFn: () => apiJson<StreetDistancesResult>(`/api/streets/${encodeURIComponent(streetKey)}/distances`)
  });
  const compute = useMutation({
    mutationFn: (options: { force?: boolean; regeocode?: boolean }) => {
      const params = new URLSearchParams();
      if (options.force) params.set("force", "1");
      if (options.regeocode) params.set("regeocode", "1");
      const suffix = params.size ? `?${params.toString()}` : "";
      return apiJson<StreetDistancesResult>(`/api/streets/${encodeURIComponent(streetKey)}/distances${suffix}`, { method: "POST" });
    },
    // A geocode miss is a 422, but the failure timestamp is persisted
    // server-side — refetching after either outcome shows the right state.
    // The streets cache must refresh too: geocoding rewrites the street
    // record, and saving a stale street prop later (e.g. apply-commute)
    // would write old coordinates back over the fresh ones.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["street-distances", streetKey] });
      void queryClient.invalidateQueries({ queryKey: ["streets"] });
    }
  });

  // Unknown street (404) or nothing selected: render nothing rather than an error.
  if (!streetKey || query.isError) return null;
  const result = query.data;
  if (!result) {
    return (
      <div className={className}>
        <h3 className="text-base font-semibold">{d.title}</h3>
        <p className="mt-2 text-sm text-ink/50">…</p>
      </div>
    );
  }

  const hasOsrmError = result.items.some((item) => item.distance?.error);
  // Located only at the town-centroid fallback: distances exist but are rough,
  // so keep the relocate affordance and show an advisory notice.
  const approximate = result.geocodeSource === "approximate" && !result.geocodeFailedAt;

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{d.title}</h3>
        {result.geocodeFailedAt || approximate ? (
          // force too: an approximate street whose re-geocode lands on the
          // same anchor point would otherwise never refresh its cached rows.
          <button className="btn" disabled={compute.isPending} onClick={() => compute.mutate({ regeocode: true, force: true })}>
            <RefreshCw size={16} /> {compute.isPending ? d.computing : d.retryGeocode}
          </button>
        ) : !result.complete && result.items.length > 0 ? (
          <button className="btn btn-primary" disabled={compute.isPending} onClick={() => compute.mutate({})}>
            <MapPinned size={16} /> {compute.isPending ? d.computing : d.compute}
          </button>
        ) : hasOsrmError ? (
          <button className="btn" disabled={compute.isPending} onClick={() => compute.mutate({ force: true })}>
            <RefreshCw size={16} /> {compute.isPending ? d.computing : d.retryDrive}
          </button>
        ) : null}
      </div>
      {result.geocodeFailedAt && (
        <p className="mt-2 rounded-md bg-clay/15 p-2 text-sm text-clay">{d.geocodeFailed} {d.manualHint}</p>
      )}
      {approximate && (
        <p className="mt-2 rounded-md bg-amber/10 p-2 text-sm text-amber">{d.approxLocation} {d.manualHint}</p>
      )}
      {hasOsrmError && !result.geocodeFailedAt && (
        <p className="mt-2 text-sm text-ink/50">{d.osrmFailed}</p>
      )}
      {result.items.length === 0 && <p className="mt-2 text-sm text-ink/50">{d.noPois}</p>}
      {result.items.length > 0 && (
        <div className="mt-2 grid gap-2">
          {result.items.map(({ poi, distance }) => {
            const canApplyCommute = street && poi.id === mainWorkplace
              && distance?.driveMin != null && distance.driveMin !== street.commuteMinutes;
            return (
              <div key={poi.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-md border border-ink/10 bg-white/5 px-3 py-2 text-sm">
                <span className="font-semibold">{poi.label}</span>
                {distance ? (
                  <span className="text-ink/70">
                    {d.drive} {distance.driveMin != null && distance.driveM != null
                      ? `${d.minutes(distance.driveMin)} (${formatMeters(distance.driveM)})`
                      : "—"}
                    {" · "}
                    {d.walkEst} {d.minutes(distance.walkMin)}
                    {" · "}
                    {d.straight} {formatMeters(distance.straightM)}
                  </span>
                ) : (
                  <span className="text-ink/50">{d.notComputed}</span>
                )}
                {canApplyCommute && (
                  <button
                    className="btn min-h-8 basis-full justify-start px-2 py-1 text-xs sm:basis-auto"
                    disabled={applyCommute.isPending}
                    onClick={() => distance?.driveMin != null && applyCommute.mutate(distance.driveMin)}
                  >
                    <Clock size={14} /> {d.applyCommute(distance!.driveMin as number)}
                  </button>
                )}
                {canApplyCommute && applyCommute.isError && (
                  <span className="basis-full text-xs text-clay">{applyStale ? d.staleEdit : d.applyFailed}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
