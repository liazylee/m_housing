"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useT } from "@/components/i18n";
import { apiJson } from "@/lib/api";
import type { Listing } from "@/lib/types";

// Daft.ie import helper: fetch by URL, or parse pasted page source when Daft
// blocks the server-side fetch. Applies the parsed fields via onApply.
export function ScrapePanel({
  url,
  onUrlChange,
  onApply
}: {
  url: string;
  onUrlChange: (url: string) => void;
  onApply: (patch: Partial<Listing>, matchedStreetKey?: string) => void;
}) {
  const t = useT();
  const l = t.listing;
  const [scraping, setScraping] = useState(false);
  const [scrapeError, setScrapeError] = useState("");
  const [appliedMsg, setAppliedMsg] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [pastedHtml, setPastedHtml] = useState("");

  const runScrape = async (payload: { url?: string; html?: string }) => {
    setScraping(true);
    setScrapeError("");
    setAppliedMsg("");
    try {
      const patch = await apiJson<Partial<Listing>>("/api/scrape", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      let streetKey: string | undefined;
      if (patch.address) {
        try {
          const match = await apiJson<{ selectKey: string | null }>(`/api/lookup/street-match?address=${encodeURIComponent(patch.address)}`);
          streetKey = match.selectKey ?? undefined;
        } catch {
          streetKey = undefined;
        }
      }
      onApply(patch, streetKey);
      const filled = Object.values(patch).filter((value) => value != null && value !== "").length;
      setAppliedMsg(`${l.scrapeApplied(filled)}${streetKey ? ` ${l.scrapeAppliedStreet}` : ""}`);
      return true;
    } catch {
      setScrapeError(l.scrapeError);
      return false;
    } finally {
      setScraping(false);
    }
  };
  const handleScrape = () => {
    const trimmed = url.trim();
    if (!trimmed) {
      setScrapeError(l.scrapeNeedsUrl);
      return;
    }
    void runScrape({ url: trimmed });
  };
  const handlePasteParse = async () => {
    if (!pastedHtml.trim()) {
      setScrapeError(l.pasteNeedsHtml);
      return;
    }
    if (await runScrape({ html: pastedHtml })) {
      setShowPaste(false);
      setPastedHtml("");
    }
  };

  return (
    <div className="field">
      <span className="label">{l.url}</span>
      <div className="flex gap-2">
        <input className="input flex-1" type="text" value={url} onChange={(event) => onUrlChange(event.target.value)} />
        <button type="button" className="btn" onClick={handleScrape} disabled={scraping}>
          <Download size={18} /> {scraping ? l.scraping : l.scrape}
        </button>
      </div>
      {scrapeError && <span className="mt-1 text-sm text-clay">{scrapeError}</span>}
      {appliedMsg && <span className="mt-1 text-sm text-moss">{appliedMsg}</span>}
      <button type="button" className="mt-1 self-start text-sm text-ink/50 underline" onClick={() => setShowPaste((value) => !value)}>
        {l.pasteToggle}
      </button>
      {showPaste && (
        <div className="mt-2 grid gap-2">
          <textarea className="input min-h-24" value={pastedHtml} placeholder={l.pastePlaceholder} onChange={(event) => setPastedHtml(event.target.value)} />
          <button type="button" className="btn self-start" onClick={() => void handlePasteParse()} disabled={scraping}>
            <Download size={18} /> {scraping ? l.scraping : l.pasteParse}
          </button>
        </div>
      )}
    </div>
  );
}
