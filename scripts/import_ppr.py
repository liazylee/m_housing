#!/usr/bin/env python3
"""Import Irish PPR rows into the app SQLite database.

Defaults are scoped to Westmeath and Roscommon because those are the counties
used by this project. The importer also creates placeholder street profiles for
new street names extracted from the address, while leaving existing profiles
untouched.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sqlite3
import ssl
import tempfile
import unicodedata
import urllib.error
import urllib.request
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CSV = ROOT / "PPR-ALL.csv"
DEFAULT_DB = ROOT / "data" / "athlone-home-assistant.sqlite"
DEFAULT_COUNTIES = ("Westmeath", "Roscommon")
TODAY = datetime.now().date().isoformat()

# PSRA publishes per-month all-county CSVs at a predictable URL (~600 KB each).
PPR_MONTH_URL = (
    "https://www.propertypriceregister.ie/website/npsra/ppr/npsra-ppr.nsf/"
    "Downloads/PPR-{ym}.csv/$FILE/PPR-{ym}.csv"
)

# Slim nationwide table used only for market statistics (no street matching,
# no address stored). Mirrors the DDL in lib/db.ts; created by whichever side
# runs first.
NATIONAL_DDL = """
create table if not exists ppr_national (
  id text primary key,
  county text not null,
  date text not null,
  price real not null,
  not_full_market integer not null,
  vat_exclusive integer not null,
  is_new integer not null
);
create index if not exists idx_ppr_national_county_date on ppr_national(county, date);
create index if not exists idx_ppr_national_date on ppr_national(date);
"""

GENERIC_ADDRESS_PARTS = {
    "apartment",
    "apt",
    "block",
    "flat",
    "house",
    "lot",
    "number",
    "no",
    "room",
    "site",
    "unit",
    "floor",
    "co",
    "county",
    "westmeath",
    "roscommon",
}

GENERIC_PREFIX_PARTS = GENERIC_ADDRESS_PARTS - {"co", "county", "westmeath", "roscommon"}

LOCALITY_PARTS = {
    "athlone",
    "mullingar",
    "moate",
    "monksland",
    "roscommon",
    "westmeath",
}

STREET_ABBREVIATIONS = {
    "av": "avenue",
    "ave": "avenue",
    "ave.": "avenue",
    "cl": "close",
    "cl.": "close",
    "ct": "court",
    "ct.": "court",
    "dr": "drive",
    "dr.": "drive",
    "gdns": "gardens",
    "grdns": "gardens",
    "grn": "green",
    "grn.": "green",
    "hse": "house",
    "pk": "park",
    "pk.": "park",
    "pl": "place",
    "pl.": "place",
    "rd": "road",
    "rd.": "road",
    "sq": "square",
    "sq.": "square",
    "ter": "terrace",
    "terr": "terrace",
    "terr.": "terrace",
}

STREET_HINTS = (
    "abbey",
    "avenue",
    "close",
    "court",
    "crescent",
    "drive",
    "estate",
    "gardens",
    "green",
    "grove",
    "heights",
    "hill",
    "lawns",
    "manor",
    "meadow",
    "meadows",
    "mews",
    "park",
    "place",
    "road",
    "square",
    "street",
    "terrace",
    "view",
    "walk",
    "way",
    "wood",
)

MONKSLAND_HINTS = (
    "monksland",
    "bealnamulla",
    "bellanamullia",
    "cushla",
    "old tuam road",
    "summerhill",
)

PROJECT_AREA_HINTS = MONKSLAND_HINTS + (
    "athlone",
    "blyry",
    "cloghanboy",
    "coosan",
    "cornamaddy",
    "ballykeeran",
    "bonavalley",
    "brawny",
    "cartron",
    "woodville",
)


@dataclass(frozen=True)
class StreetMatch:
    key: str
    name: str
    matched_existing: bool


@dataclass(frozen=True)
class ParsedAddress:
    house_number: str
    street: str
    county: str


def expand_street_abbreviations(value: str) -> str:
    words = re.split(r"(\W+)", value or "")
    expanded = []
    for word in words:
        replacement = STREET_ABBREVIATIONS.get(word.lower())
        expanded.append(replacement if replacement else word)
    value = "".join(expanded)
    return re.sub(r"\b([A-Za-z][A-Za-z']*)\s+st\.?\b", r"\1 street", value, flags=re.I)


def normalize_text(value: str) -> str:
    value = expand_street_abbreviations(value)
    value = unicodedata.normalize("NFKD", value or "")
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    value = value.lower().replace("&", " and ")
    value = re.sub(r"[^a-z0-9]+", " ", value)
    return re.sub(r"\s+", " ", value).strip()


def slugify(value: str) -> str:
    normalized = normalize_text(value)
    slug = re.sub(r"[^a-z0-9]+", "-", normalized).strip("-")
    return slug or "unknown-street"


def parse_price(value: str) -> float:
    cleaned = re.sub(r"[^0-9.]", "", value or "")
    return float(cleaned) if cleaned else 0.0


def parse_bool(value: str) -> bool:
    return (value or "").strip().lower() == "yes"


def parse_date(value: str) -> str:
    value = (value or "").strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError(f"Unsupported date format: {value!r}")


def find_column(row: dict[str, str], expected: str) -> str:
    expected_norm = normalize_text(expected)
    for key in row:
        if normalize_text(key) == expected_norm:
            return key
    raise KeyError(f"Missing CSV column matching {expected!r}")


def extract_house_number(part: str) -> tuple[str, str]:
    # Strip leading separator junk left over by earlier cleanups ("/21 Corran
    # Riada", ". 5 Tailteann Court") so the number patterns can anchor.
    part = (part or "").strip(" ,.-/")
    # Number lists may be separated by "-", "/", "and", "&" or, in PPR multi-unit
    # rows, by bare whitespace ("89 90 91 92 102 103"), and may carry a
    # "Nos"/"Houses" style prefix ("Nos 2 & 3 Tarmon Manor").
    number_list = r"[0-9]+[a-zA-Z]?(?:(?:\s*(?:-|/|and|&)\s*|\s+)[0-9]+[a-zA-Z]?)*"
    patterns = (
        rf"^(?:houses?\s+)?(?:no|nos|number|numbers)\.?\s*({number_list})(?:\b|,)\s*",
        rf"^(?:houses?\s+)?({number_list})(?:\b|,)\s*",
    )
    for pattern in patterns:
        match = re.match(pattern, part, flags=re.I)
        if match:
            number = re.sub(r"\s+", " ", match.group(1)).strip()
            return number, part[match.end():].strip(" ,.-")
    return "", part


def clean_address_part(part: str) -> str:
    part = re.sub(r"\([^)]*\)", " ", part or "")
    part = expand_street_abbreviations(part)
    part = re.sub(r"^(?:property|townhouse|chalet)\s+(?:no|number)\.?\s*[0-9a-zA-Z-]+\b", " ", part, flags=re.I)
    part = re.sub(r"\b(?:apt|apartment|flat|room|unit)\.?\s*[0-9a-zA-Z-]+\b", " ", part, flags=re.I)
    part = re.sub(r"\b(?:block|lot|site)\.?\s*[0-9a-zA-Z-]+\b", " ", part, flags=re.I)
    part = re.sub(r"\b(?:first|second|third|top|ground)\s+floor\b", " ", part, flags=re.I)
    part = re.sub(r"\bhouse\s+(?:no|number)\.?\s*[0-9a-zA-Z-]+\b", " ", part, flags=re.I)
    part = re.sub(r"^\s*(?:no\.?s|numbers)\s+(?:[0-9a-zA-Z]+\s*)+$", " ", part, flags=re.I)
    _, part = extract_house_number(part)
    part = re.sub(r"^\s*\d+[a-zA-Z]?(?=[A-Za-z])", "", part)
    part = re.sub(r"^\s*(?:the\s+)?(?:house|bungalow)\s+", "", part, flags=re.I)
    part = re.sub(r"\b(?:apt|apartment|flat|floor|room|unit)\b$", " ", part, flags=re.I)
    part = re.sub(r"\s+", " ", part).strip(" ,.-")
    return part


def is_non_street_part(part: str, county: str = "") -> bool:
    normalized = normalize_text(part)
    tokens = normalized.split()
    if not tokens:
        return True
    if normalized == normalize_text(county):
        return True
    if normalized in GENERIC_ADDRESS_PARTS:
        return True
    if normalized in {f"county {normalize_text(county)}", f"co {normalize_text(county)}"}:
        return True
    if len(tokens) == 1 and (tokens[0].isdigit() or len(tokens[0]) == 1):
        return True
    if tokens[0] in GENERIC_PREFIX_PARTS and len(tokens) <= 2:
        return True
    return False


def looks_like_street(part: str, county: str = "") -> bool:
    normalized = normalize_text(part)
    tokens = normalized.split()
    if is_non_street_part(part, county):
        return False
    return any(hint in tokens for hint in STREET_HINTS)


def street_candidate_score(part: str, county: str) -> int:
    normalized = normalize_text(part)
    tokens = normalized.split()
    if is_non_street_part(part, county):
        return -100

    score = 0
    if any(hint in tokens for hint in STREET_HINTS):
        score += 30
    if len(tokens) >= 2:
        score += 10
    if len(tokens) == 1 and normalized not in LOCALITY_PARTS:
        score += 2
    if normalized in LOCALITY_PARTS:
        score -= 20
    if tokens and tokens[0] in {"the", "st", "saint"}:
        score += 2
    return score


def extract_street_name(address: str, county: str = "") -> str:
    parts = [clean_address_part(part) for part in address.split(",")]
    parts = [part for part in parts if part]

    for part in parts:
        if looks_like_street(part, county):
            return title_case(part)

    candidates = [
        (street_candidate_score(part, county), index, part)
        for index, part in enumerate(parts)
    ]
    candidates = [candidate for candidate in candidates if candidate[0] >= 0]
    if candidates:
        candidates.sort(key=lambda item: (item[0], -item[1]), reverse=True)
        return title_case(candidates[0][2])

    return "Unknown Street"


def parse_address(address: str, county: str) -> ParsedAddress:
    house_number = ""
    for part in address.split(","):
        number, _ = extract_house_number(part)
        if number:
            house_number = number
            break
    street = extract_street_name(address, county)
    return ParsedAddress(house_number=house_number, street=street, county=county)


def title_case(value: str) -> str:
    small_words = {"and", "an", "na", "de", "of", "the"}
    words = re.split(r"(\s+|-)", value.strip().lower())
    titled = []
    for index, word in enumerate(words):
        if not word or word.isspace() or word == "-":
            titled.append(word)
        elif index > 0 and word in small_words:
            titled.append(word)
        else:
            titled.append(word[:1].upper() + word[1:])
    return "".join(titled)


def load_existing_streets(conn: sqlite3.Connection) -> dict[str, dict[str, Any]]:
    rows = conn.execute("select select_key, data from streets").fetchall()
    return {row["select_key"]: json.loads(row["data"]) for row in rows}


def build_aliases(streets: dict[str, dict[str, Any]]) -> list[tuple[str, str, str]]:
    aliases: list[tuple[str, str, str]] = []
    for key, data in streets.items():
        if data.get("source") == "PPR-ALL.csv":
            continue
        names = {data.get("name", ""), key.replace("-", " ")}
        if key.endswith("-residential"):
            names.add(key.removesuffix("-residential").replace("-", " "))
        if key.startswith(("roscommon-", "westmeath-")):
            names.add(re.sub(r"^(?:roscommon|westmeath)-", "", key).replace("-", " "))
        for name in names:
            normalized = normalize_text(name)
            if normalized:
                aliases.append((normalized, key, data.get("name", key)))
    return sorted(aliases, key=lambda item: len(item[0]), reverse=True)


def is_project_area_address(normalized_address: str) -> bool:
    return any(hint in normalized_address for hint in PROJECT_AREA_HINTS)


def alias_matches_address(alias: str, normalized_address: str, address_parts: list[str]) -> bool:
    if re.search(rf"\b{re.escape(alias)}\b", normalized_address):
        return True

    alias_tokens = set(alias.split())
    if len(alias_tokens) >= 2 and alias_tokens.issubset(set(normalized_address.split())):
        return True

    for part in address_parts:
        part_tokens = set(part.split())
        if len(alias_tokens) >= 2 and alias_tokens.issubset(part_tokens):
            return True
        if len(alias) >= 8 and SequenceMatcher(None, alias, part).ratio() >= 0.86:
            return True

    return False


def match_or_extract_street(
    address: str,
    county: str,
    aliases: list[tuple[str, str, str]],
    existing_streets: dict[str, dict[str, Any]],
) -> StreetMatch:
    normalized_address = normalize_text(address)
    address_parts = [
        normalize_text(clean_address_part(part))
        for part in address.split(",")
        if normalize_text(clean_address_part(part))
    ]
    if is_project_area_address(normalized_address):
        for alias, key, name in aliases:
            if alias_matches_address(alias, normalized_address, address_parts):
                return StreetMatch(key=key, name=name, matched_existing=True)

    parsed = parse_address(address, county)
    name = parsed.street
    key = slugify(name)
    if key in existing_streets:
        return StreetMatch(key=key, name=existing_streets[key].get("name", name), matched_existing=True)

    if county.lower() == "roscommon":
        key = f"roscommon-{key}"
    elif county.lower() == "westmeath":
        key = f"westmeath-{key}"
    return StreetMatch(key=key, name=name, matched_existing=False)


def infer_region(address: str, county: str) -> str:
    normalized = normalize_text(address)
    if county.lower() == "roscommon" and any(hint in normalized for hint in MONKSLAND_HINTS):
        return "Monksland"
    return "Other"


def make_street_profile(key: str, name: str, county: str, sample_address: str, sample_count: int) -> dict[str, Any]:
    return {
        "selectKey": key,
        "name": name,
        "region": infer_region(f"{name}, {sample_address}", county),
        "streetGrade": "Watch",
        "locationScore": 3,
        "commuteScore": 3,
        # 0 means "not measured yet"; the commute red flag skips unknown values.
        "commuteMinutes": 0,
        "typicalBuildEra": ["Mixed"],
        "typicalBER": ["Mixed"],
        "typicalGarden": "Mixed",
        "bed3Low": 0,
        "bed3High": 0,
        "bed4Low": 0,
        "bed4High": 0,
        "bed3RefSqm": 0,
        "bed4RefSqm": 0,
        "newBuildCompare": "None",
        "planningRisk": ["PPR Imported"],
        "planningRiskDetail": f"Auto-created from PPR import for Co. {county}; needs manual review.",
        "evidenceStrength": "Low",
        "buyerNotes": f"Auto-created from PPR import on {TODAY}. PPR rows: {sample_count}. County: {county}.",
        "lastReviewedAt": TODAY,
        "checklist": ["人工确认街区边界", "补充通勤", "补充典型房型", "补充规划风险"],
        "county": county,
        "source": "PPR-ALL.csv",
    }


def detect_encoding(path: Path) -> str:
    sample = path.read_bytes()[:65536]
    try:
        sample.decode("utf-8-sig")
        return "utf-8-sig"
    except UnicodeDecodeError:
        return "cp1252"


def make_ppr_id(date: str, address: str, county: str, price: float) -> str:
    digest = hashlib.sha1(f"{date}|{address}|{county}|{price:.2f}".encode("utf-8")).hexdigest()[:16]
    return f"ppr-{digest}"


def convert_row(
    row: dict[str, str],
    aliases: list[tuple[str, str, str]],
    existing_streets: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], StreetMatch]:
    date = parse_date(row[find_column(row, "Date of Sale (dd/mm/yyyy)")])
    address = (row[find_column(row, "Address")] or "").strip()
    county = (row[find_column(row, "County")] or "").strip()
    eircode = (row.get("Eircode") or "").strip()
    price = parse_price(row[find_column(row, "Price")])
    parsed = parse_address(address, county)
    match = match_or_extract_street(address, county, aliases, existing_streets)

    item = {
        "id": make_ppr_id(date, address, county, price),
        "streetKey": match.key,
        "address": address,
        "addressParts": {
            "houseNumber": parsed.house_number,
            "street": match.name,
            "county": parsed.county,
        },
        "date": date,
        "price": price,
        "bedrooms": "unknown",
        "notes": (
            f"PPR import. County: {county}. Eircode: {eircode or 'n/a'}. "
            f"Matched street: {match.name}."
        ),
        "county": county,
        "eircode": eircode,
        "notFullMarketPrice": parse_bool(row.get("Not Full Market Price", "")),
        "vatExclusive": parse_bool(row.get("VAT Exclusive", "")),
        "description": row.get("Description of Property", ""),
        "propertySize": row.get("Property Size Description", ""),
        "source": "PPR-ALL.csv",
    }
    return item, match


def is_new_description(description: str) -> bool:
    lowered = (description or "").lower()
    # "New Dwelling house /Apartment" plus the Irish-language "... Nua" rows.
    return "new" in lowered or "nua" in lowered


def national_tuple(row: dict[str, str]) -> tuple[Any, ...] | None:
    try:
        sale_date = parse_date(row[find_column(row, "Date of Sale (dd/mm/yyyy)")])
        price = parse_price(row[find_column(row, "Price")])
    except (KeyError, ValueError):
        return None
    county = (row.get("County") or "").strip()
    if not county:
        return None
    address = (row.get("Address") or "").strip()
    return (
        make_ppr_id(sale_date, address, county, price),
        county,
        sale_date,
        price,
        1 if parse_bool(row.get("Not Full Market Price", "")) else 0,
        1 if parse_bool(row.get("VAT Exclusive", "")) else 0,
        1 if is_new_description(row.get("Description of Property", "")) else 0,
    )


def bootstrap_national(conn: sqlite3.Connection, csv_path: Path) -> int:
    with open(csv_path, newline="", encoding=detect_encoding(csv_path)) as handle:
        rows = [t for t in (national_tuple(row) for row in csv.DictReader(handle)) if t]
    with conn:
        conn.executemany(
            "insert or replace into ppr_national values (?, ?, ?, ?, ?, ?, ?)", rows
        )
    return len(rows)


def recent_months(count: int) -> list[str]:
    today = datetime.now().date()
    year, month = today.year, today.month
    months: list[str] = []
    for _ in range(count):
        months.append(f"{year:04d}-{month:02d}")
        month -= 1
        if month == 0:
            year, month = year - 1, 12
    return months


def download_month_csv(ym: str, dest_dir: Path) -> Path | None:
    url = PPR_MONTH_URL.format(ym=ym)
    # propertypriceregister.ie serves an incomplete TLS chain; the data is
    # public, so fetch without verification rather than bundling their CA.
    context = ssl._create_unverified_context()  # noqa: S323
    try:
        with urllib.request.urlopen(url, context=context, timeout=60) as response:
            payload = response.read()
    except (urllib.error.URLError, TimeoutError, OSError):
        return None
    if b"Date of Sale" not in payload[:200]:
        return None
    path = dest_dir / f"PPR-{ym}.csv"
    path.write_bytes(payload)
    return path


def refresh_from_downloads(args: argparse.Namespace) -> dict[str, Any]:
    conn = sqlite3.connect(args.db, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.executescript(NATIONAL_DDL)

    summary: dict[str, Any] = {
        "months": [],
        "nationalRows": 0,
        "comparablesRows": 0,
        "newStreets": 0,
        "bootstrappedNational": 0,
    }

    national_count = conn.execute("select count(*) from ppr_national").fetchone()[0]
    if national_count == 0 and args.csv.exists():
        summary["bootstrappedNational"] = bootstrap_national(conn, args.csv)

    counties = {county.strip().lower() for county in args.county}
    existing_streets = load_existing_streets(conn)
    aliases = build_aliases(existing_streets)
    county_placeholders = ",".join("?" for _ in counties)

    with tempfile.TemporaryDirectory() as tmp:
        for ym in recent_months(args.months):
            month_csv = download_month_csv(ym, Path(tmp))
            if month_csv is None:
                continue
            with open(month_csv, newline="", encoding=detect_encoding(month_csv)) as handle:
                rows = list(csv.DictReader(handle))

            national_rows = [t for t in (national_tuple(row) for row in rows) if t]
            comparable_items: list[dict[str, Any]] = []
            new_street_names: dict[str, tuple[str, str, str]] = {}
            street_counts: Counter[str] = Counter()
            for row in rows:
                county = (row.get("County") or "").strip()
                if county.lower() not in counties:
                    continue
                item, match = convert_row(row, aliases, existing_streets)
                comparable_items.append(item)
                street_counts[match.key] += 1
                if not match.matched_existing and match.key not in existing_streets:
                    new_street_names.setdefault(match.key, (match.name, county, item["address"]))

            with conn:
                # Replace the whole month so late filings and PSRA price
                # revisions do not leave stale or duplicate rows behind.
                conn.execute("delete from ppr_national where date like ?", (f"{ym}%",))
                conn.executemany(
                    "insert or replace into ppr_national values (?, ?, ?, ?, ?, ?, ?)",
                    national_rows,
                )
                conn.execute(
                    f"""
                    delete from ppr
                    where date like ?
                      and json_extract(data, '$.source') = 'PPR-ALL.csv'
                      and lower(json_extract(data, '$.county')) in ({county_placeholders})
                    """,
                    (f"{ym}%", *counties),
                )
                for key, (name, county, sample_address) in new_street_names.items():
                    profile = make_street_profile(key, name, county, sample_address, street_counts[key])
                    conn.execute(
                        """
                        insert into streets (select_key, region, street_grade, data)
                        values (?, ?, ?, ?)
                        on conflict(select_key) do nothing
                        """,
                        (key, profile["region"], profile["streetGrade"], json.dumps(profile, ensure_ascii=False)),
                    )
                    existing_streets[key] = profile
                for item in comparable_items:
                    conn.execute(
                        """
                        insert into ppr (id, street_key, date, data)
                        values (?, ?, ?, ?)
                        on conflict(id) do update set
                          street_key = excluded.street_key,
                          date = excluded.date,
                          data = excluded.data
                        """,
                        (item["id"], item["streetKey"], item["date"], json.dumps(item, ensure_ascii=False)),
                    )

            summary["months"].append(ym)
            summary["nationalRows"] += len(national_rows)
            summary["comparablesRows"] += len(comparable_items)
            summary["newStreets"] += len(new_street_names)

    return summary


def import_ppr(args: argparse.Namespace) -> None:
    conn = sqlite3.connect(args.db)
    conn.row_factory = sqlite3.Row

    existing_streets = load_existing_streets(conn)
    # Streets referenced by listings may carry user edits (grades, price bands,
    # commute); never drop them on --replace-source.
    listing_street_keys = {
        row["street_key"] for row in conn.execute("select distinct street_key from listings")
    }
    if args.replace_source:
        existing_streets = {
            key: data for key, data in existing_streets.items()
            if data.get("source") != "PPR-ALL.csv" or key in listing_street_keys
        }
    aliases = build_aliases(existing_streets)
    counties = {county.strip().lower() for county in args.county}

    ppr_items: list[dict[str, Any]] = []
    new_street_names: dict[str, tuple[str, str, str]] = {}
    street_counts: Counter[str] = Counter()
    street_examples: dict[str, str] = {}
    county_counts: Counter[str] = Counter()
    matched_existing = 0

    with open(args.csv, newline="", encoding=detect_encoding(args.csv)) as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            county = (row.get("County") or "").strip()
            if county.lower() not in counties:
                continue
            item, match = convert_row(row, aliases, existing_streets)
            ppr_items.append(item)
            county_counts[county] += 1
            street_counts[match.key] += 1
            street_examples.setdefault(match.key, item["address"])
            if match.matched_existing:
                matched_existing += 1
            elif match.key not in existing_streets:
                new_street_names[match.key] = (match.name, county, item["address"])

    if args.dry_run:
        print_summary(ppr_items, street_counts, street_examples, county_counts, matched_existing, new_street_names, dry_run=True)
        return

    with conn:
        if args.replace_source:
            conn.execute("delete from ppr where json_extract(data, '$.source') = 'PPR-ALL.csv'")
            placeholders = ",".join("?" for _ in listing_street_keys) or "''"
            conn.execute(
                f"""
                delete from streets
                where json_extract(data, '$.source') = 'PPR-ALL.csv'
                  and select_key not in ({placeholders})
                """,
                tuple(listing_street_keys),
            )

        for key, (name, county, sample_address) in new_street_names.items():
            profile = make_street_profile(key, name, county, sample_address, street_counts[key])
            conn.execute(
                """
                insert into streets (select_key, region, street_grade, data)
                values (?, ?, ?, ?)
                on conflict(select_key) do nothing
                """,
                (key, profile["region"], profile["streetGrade"], json.dumps(profile, ensure_ascii=False)),
            )

        for item in ppr_items:
            conn.execute(
                """
                insert into ppr (id, street_key, date, data)
                values (?, ?, ?, ?)
                on conflict(id) do update set
                  street_key = excluded.street_key,
                  date = excluded.date,
                  data = excluded.data
                """,
                (item["id"], item["streetKey"], item["date"], json.dumps(item, ensure_ascii=False)),
            )

    print_summary(ppr_items, street_counts, street_examples, county_counts, matched_existing, new_street_names, dry_run=False)


def print_summary(
    ppr_items: list[dict[str, Any]],
    street_counts: Counter[str],
    street_examples: dict[str, str],
    county_counts: Counter[str],
    matched_existing: int,
    new_street_names: dict[str, tuple[str, str, str]],
    dry_run: bool,
) -> None:
    mode = "DRY RUN" if dry_run else "IMPORTED"
    print(f"{mode}: {len(ppr_items)} PPR rows")
    print("Counties:", dict(county_counts))
    print(f"Matched existing streets: {matched_existing}")
    print(f"New street profiles: {len(new_street_names)}")

    print("Top street keys:")
    for key, count in street_counts.most_common(20):
        sample = street_examples.get(key, "")
        marker = "new" if key in new_street_names else "existing"
        print(f"  {key}: {count} ({marker}) {sample}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import PPR CSV data into the app SQLite database.")
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV, help="Path to PPR-ALL.csv")
    parser.add_argument("--db", type=Path, default=DEFAULT_DB, help="Path to SQLite database")
    parser.add_argument(
        "--county",
        action="append",
        default=None,
        help="County to import. Can be repeated. Defaults to Westmeath and Roscommon.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Print counts without writing to SQLite")
    parser.add_argument(
        "--replace-source",
        action="store_true",
        help="Delete PPR/street rows previously created from PPR-ALL.csv before importing.",
    )
    parser.add_argument(
        "--download",
        action="store_true",
        help="Download the most recent monthly CSVs from propertypriceregister.ie and import them "
        "(national stats table + comparables for the configured counties).",
    )
    parser.add_argument("--months", type=int, default=3, help="How many recent months to download (default 3)")
    parser.add_argument(
        "--bootstrap-national",
        action="store_true",
        help="(Re)build the nationwide ppr_national stats table from the full --csv file.",
    )
    parser.add_argument("--json", action="store_true", help="Print a machine-readable JSON summary as the last line")
    args = parser.parse_args()
    args.county = args.county or list(DEFAULT_COUNTIES)
    return args


def main() -> None:
    args = parse_args()
    if args.bootstrap_national:
        conn = sqlite3.connect(args.db, timeout=30)
        conn.executescript(NATIONAL_DDL)
        imported = bootstrap_national(conn, args.csv)
        result = {"bootstrappedNational": imported}
        print(json.dumps(result) if args.json else f"Bootstrapped ppr_national: {imported} rows")
        return
    if args.download:
        summary = refresh_from_downloads(args)
        if args.json:
            print(json.dumps(summary))
        else:
            print(f"Refreshed months {summary['months']}: {summary['nationalRows']} national rows, "
                  f"{summary['comparablesRows']} comparables, {summary['newStreets']} new streets, "
                  f"bootstrapped {summary['bootstrappedNational']}")
        return
    import_ppr(args)


if __name__ == "__main__":
    main()
