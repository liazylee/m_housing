import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Partial listing fields we can fill from a Daft.ie page.
interface ScrapeResult {
  address?: string;
  listingPrice?: number;
  bedrooms?: 2 | 3 | 4 | 5;
  bathrooms?: number;
  propertyType?: string;
  sqm?: number;
  ber?: string;
  description?: string;
}

export async function POST(request: Request) {
  let url = "";
  let pastedHtml = "";
  try {
    ({ url = "", html: pastedHtml = "" } = await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  // Fallback path: parse page source the user pasted from their own browser,
  // which sidesteps Daft's Cloudflare block on server-side fetches.
  if (pastedHtml.trim()) {
    const result = parseDaft(pastedHtml);
    if (Object.keys(result).length === 0) {
      return NextResponse.json({ error: "Could not read listing data from the pasted page." }, { status: 422 });
    }
    return NextResponse.json(result);
  }

  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return NextResponse.json({ error: "Invalid URL." }, { status: 400 });
  }
  if (!host.endsWith("daft.ie")) {
    return NextResponse.json({ error: "Only daft.ie URLs are supported." }, { status: 400 });
  }

  let html = "";
  try {
    const response = await fetch(url, {
      headers: {
        // Daft serves a fuller page to browser-like clients.
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      cache: "no-store"
    });
    if (!response.ok) {
      return NextResponse.json({ error: `Daft returned ${response.status}.` }, { status: 502 });
    }
    html = await response.text();
  } catch {
    return NextResponse.json({ error: "Could not reach Daft." }, { status: 502 });
  }

  const result = parseDaft(html);
  if (Object.keys(result).length === 0) {
    return NextResponse.json({ error: "Could not read listing data from the page." }, { status: 422 });
  }
  return NextResponse.json(result);
}

function parseDaft(html: string): ScrapeResult {
  const listing = findListingObject(extractNextData(html));
  const result: ScrapeResult = {};
  if (!listing) return result;

  const address = pickString(listing.title) ?? pickString(listing.seoTitle) ?? pickString(listing.address);
  if (address) result.address = address.trim();

  const price = parsePrice(listing.price ?? listing.priceFrom);
  if (price !== undefined) result.listingPrice = price;

  const beds = parseInt0(listing.numBedrooms);
  if (beds && beds >= 2 && beds <= 5) result.bedrooms = beds as 2 | 3 | 4 | 5;

  const baths = parseInt0(listing.numBathrooms);
  if (baths) result.bathrooms = baths;

  const sqm = parseFloorArea(listing.floorArea);
  if (sqm !== undefined) result.sqm = sqm;

  const ber = mapBer(listing.ber);
  if (ber) result.ber = ber;

  const propertyType = mapPropertyType(listing.propertyType);
  if (propertyType) result.propertyType = propertyType;

  const description = pickString(listing.description);
  if (description) result.description = description.trim();

  return result;
}

// Pull the JSON embedded by Daft's own Next.js front end.
function extractNextData(html: string): unknown {
  const match = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

// The page payload keeps the active listing at props.pageProps.listing.
// Use that directly — a blind tree search would match the "similar properties"
// (visibleRelevantAds) objects, which also carry numBedrooms/price/title.
function findListingObject(root: unknown): Record<string, unknown> | null {
  if (!root || typeof root !== "object") return null;
  const pageProps = (root as Record<string, unknown>)?.props as Record<string, unknown> | undefined;
  const listing = (pageProps?.pageProps as Record<string, unknown> | undefined)?.listing;
  if (listing && typeof listing === "object") {
    return listing as Record<string, unknown>;
  }
  return null;
}

function pickString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

// "€650,000", "650000", { value: 650000 } -> 650000
function parsePrice(value: unknown): number | undefined {
  if (typeof value === "number" && value > 0) return value;
  if (value && typeof value === "object") return parsePrice((value as Record<string, unknown>).value);
  if (typeof value === "string") {
    const digits = value.replace(/[^\d]/g, "");
    if (digits) return Number(digits);
  }
  return undefined;
}

// "3 Bed" / "3" / 3 -> 3
function parseInt0(value: unknown): number | undefined {
  if (typeof value === "number") return Math.trunc(value);
  if (typeof value === "string") {
    const match = value.match(/\d+/);
    if (match) return Number(match[0]);
  }
  return undefined;
}

// Daft floorArea is { value, unit }. Convert ft²/sqft to m².
function parseFloorArea(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const obj = value as Record<string, unknown>;
  const raw = typeof obj.value === "number" ? obj.value : parseInt0(obj.value);
  if (!raw) return undefined;
  // Daft uses METRES_SQUARED for m² (note: contains "sq"). Only convert when the
  // unit actually names feet, otherwise we'd shrink metres by mistake.
  const unit = String(obj.unit ?? "").toLowerCase();
  const isFeet = unit.includes("feet") || unit.includes("foot") || unit.includes("ft");
  return Math.round(isFeet ? raw * 0.092903 : raw);
}

// Daft ber may be { rating: "B2" } or "B2"; our option set uses "B2".
function mapBer(value: unknown): string | undefined {
  const raw =
    typeof value === "string"
      ? value
      : value && typeof value === "object"
        ? pickString((value as Record<string, unknown>).rating)
        : undefined;
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  const valid = ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3", "D1", "D2", "E1", "E2", "F", "G"];
  return valid.includes(upper) ? upper : undefined;
}

// Map Daft's display type onto the form's option values.
function mapPropertyType(value: unknown): string | undefined {
  const raw = pickString(value);
  if (!raw) return undefined;
  const text = raw.toLowerCase();
  if (text.includes("end") && text.includes("terrace")) return "end_terrace";
  if (text.includes("semi")) return "semi_detached";
  if (text.includes("detached")) return "detached";
  if (text.includes("terrace")) return "terraced";
  if (text.includes("duplex")) return "duplex";
  if (text.includes("apartment") || text.includes("flat")) return "apartment";
  if (text.includes("bungalow")) return "bungalow";
  return undefined;
}
