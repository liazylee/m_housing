#!/usr/bin/env python3
"""Nationwide Irish PPR importer for the HomeCompass SQLite database.

Modes
  --full [--csv PPR-ALL.csv]   rebuild every imported row from the big CSV
  --full --download            same, but download every monthly CSV since 2010
  --download [--months N]      in-app refresh: re-import the N newest months
  --selftest                   slug / address unit assertions, no DB access

A nationwide --full parses ~800k rows and holds every new street in memory:
budget ~450 MB RSS and ~600 MB of extra database file.

Every sale lands on a street identified nationwide by
`<county>--<town>--<street>` (the same slugs lib/streetKey.ts builds), the
address is split into county / town / area / street, and street, town and
county price bands are recomputed afterwards with the same definition as
lib/repositories/PprRepository.ts computeStreetBandStats.

Standard library only. Human-readable progress goes to stderr; with --json the
last stdout line is the machine-readable summary the app parses.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import http.client
import json
import math
import os
import re
import sqlite3
import ssl
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterator, Sequence


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CSV = ROOT / "PPR-ALL.csv"
# The app and the systemd unit point at the database with SQLITE_DB_PATH; an
# operator who sourced homecompass.env gets the same file without --db.
DEFAULT_DB = Path(os.environ["SQLITE_DB_PATH"]) if os.environ.get("SQLITE_DB_PATH") else ROOT / "data" / "athlone-home-assistant.sqlite"
TODAY = datetime.now().date().isoformat()

# Download retry schedule (seconds to wait before attempt 2 and 3).
DOWNLOAD_RETRY_DELAYS = (2, 5)

# PSRA publishes per-month all-county CSVs at a predictable URL (~600 KB each).
PPR_MONTH_URL = (
    "https://www.propertypriceregister.ie/website/npsra/ppr/npsra-ppr.nsf/"
    "Downloads/PPR-{ym}.csv/$FILE/PPR-{ym}.csv"
)
PPR_FIRST_MONTH = (2010, 1)

# PPR county names (26 counties of the Republic) — the canonical spelling
# stored in StreetProfile.county (lib/streetKey.ts IRISH_COUNTIES).
IRISH_COUNTIES = (
    "Carlow", "Cavan", "Clare", "Cork", "Donegal", "Dublin", "Galway", "Kerry", "Kildare", "Kilkenny",
    "Laois", "Leitrim", "Limerick", "Longford", "Louth", "Mayo", "Meath", "Monaghan", "Offaly", "Roscommon",
    "Sligo", "Tipperary", "Waterford", "Westmeath", "Wexford", "Wicklow",
)

# VAT gross-up for new builds; identical to PprRepository.pprVatGrossUpRate.
VAT_GROSS_UP_RATE = 0.135
BAND_PERIOD_MONTHS = 36

# Rows written per executemany batch (one transaction per batch).
BATCH_SIZE = 5000

# Canonical town/village/suburb names per county (Wikipedia town and village
# categories + city suburbs + Dublin postal districts). Towns come from this
# list only: an address part that is not in it is an estate, a townland or a
# road, and the street keeps town "" (the app shows "Other").
GAZETTEER_PATH = Path(__file__).resolve().parent / "irish_towns.json"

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
}

GENERIC_PREFIX_PARTS = GENERIC_ADDRESS_PARTS - {"co", "county"}

# lib/streetKey.ts streetAbbreviations.
STREET_ABBREVIATIONS = {
    "av": "avenue",
    "ave": "avenue",
    "cl": "close",
    "ct": "court",
    "dr": "drive",
    "gdns": "gardens",
    "grdns": "gardens",
    "grn": "green",
    "hse": "house",
    "pk": "park",
    "pl": "place",
    "rd": "road",
    "sq": "square",
    "ter": "terrace",
    "terr": "terrace",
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

STREET_HINT_SET = frozenset(STREET_HINTS)


# --------------------------------------------------------------------------
# Text normalisation — a literal port of lib/streetKey.ts. Any divergence here
# splits a street into two profiles, so the regexes keep JS semantics: \b and
# \W are ASCII-only (re.A), accents are stripped first (NFKD + the same
# U+0300..U+036F range JS removes), and the "<word> St" rule runs before the
# abbreviation map.
# --------------------------------------------------------------------------

_COMBINING_RE = re.compile("[\\u0300-\\u036f]")
_STREET_SUFFIX_RE = re.compile(r"\b([A-Za-z][A-Za-z']*)\s+st\.?\b", re.IGNORECASE | re.ASCII)
_WORD_SPLIT_RE = re.compile(r"(\W+)", re.ASCII)
_TRAILING_DOT_RE = re.compile(r"\.$")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
_SPACES_RE = re.compile(r"\s+")


def _normalize_text(value: str) -> str:
    ascii_value = _COMBINING_RE.sub("", unicodedata.normalize("NFKD", value or ""))
    expanded = "".join(
        STREET_ABBREVIATIONS.get(_TRAILING_DOT_RE.sub("", part.lower()), part)
        for part in _WORD_SPLIT_RE.split(_STREET_SUFFIX_RE.sub(r"\1 street", ascii_value))
    )
    lowered = expanded.lower().replace("&", " and ")
    return _SPACES_RE.sub(" ", _NON_ALNUM_RE.sub(" ", lowered)).strip()


# Address parts repeat heavily across 800k rows; the cache pays for the NFKD
# pass and the four regexes.
normalize_text = lru_cache(maxsize=1 << 18)(_normalize_text)


def slugify(value: str) -> str:
    return normalize_text(value).replace(" ", "-")


def build_street_key(county: str, town: str, name: str) -> str:
    county_slug = slugify(county) or "unknown"
    town_slug = slugify(town) or "unknown"
    name_slug = slugify(name) or "unknown-street"
    return f"{county_slug}--{town_slug}--{name_slug}"


_TITLE_SPLIT_RE = re.compile(r"(\s+|-)")
_TITLE_SMALL_WORDS = {"and", "an", "na", "de", "of", "the"}


def title_case(value: str) -> str:
    """lib/streetKey.ts titleCasePlace."""
    words = _TITLE_SPLIT_RE.split((value or "").strip().lower())
    titled = []
    for index, word in enumerate(words):
        if not word or word.isspace() or word == "-":
            titled.append(word)
        elif index > 0 and word in _TITLE_SMALL_WORDS:
            titled.append(word)
        else:
            titled.append(word[:1].upper() + word[1:])
    return "".join(titled)


_COUNTY_PREFIX_RE = re.compile(r"^(?:co|county)\s+")
COUNTY_NORMS = {normalize_text(county): county for county in IRISH_COUNTIES}


def canonical_county(value: str) -> str:
    """lib/streetKey.ts canonicalCounty, falling back to title case."""
    needle = _COUNTY_PREFIX_RE.sub("", normalize_text(value))
    return COUNTY_NORMS.get(needle) or title_case(value)


# --------------------------------------------------------------------------
# Town gazetteer — the single source of truth for what counts as a town, in
# both --full and --download, so the same address always yields the same key.
# --------------------------------------------------------------------------

# "Dublin 24", "Dublin 6W", and parts that merely contain them
# ("Tallaght Dublin 24"). Matched against normalised text.
DUBLIN_DISTRICT_RE = re.compile(r"\bdublin\s*(\d{1,2}\s?w?)\b")
_TOWN_SUFFIX_RE = re.compile(r"\s+(?:town|city|village)$")
_THE_PREFIX_RE = re.compile(r"^the\s+")


def town_variants(value: str) -> tuple[str, ...]:
    """The spellings a gazetteer name and an address part may be written in."""
    variants: list[str] = []
    for candidate in (value, _THE_PREFIX_RE.sub("", value)):
        for text in (candidate, _TOWN_SUFFIX_RE.sub("", candidate)):
            text = text.strip()
            if text and text not in variants:
                variants.append(text)
    return tuple(variants)


def district_key(digits: str) -> str:
    return f"dublin {digits.replace(' ', '')}"


# eq=False keeps the identity hash so the lookups below can be lru_cached.
@dataclass(frozen=True, eq=False)
class Gazetteer:
    by_county: dict[str, dict[str, str]]
    # Eircode routing-key post towns: the only names allowed to be the town of
    # a row in another county ("Athlone" for a Co. Roscommon sale). Without
    # this every village name that repeats elsewhere leaked into the wrong
    # county ("Ardmore", "Aglish" showing up as Westmeath towns).
    post_towns: dict[str, str]
    # Every gazetteer name, for the "this part is a locality, not a street"
    # test in street selection only.
    anywhere: dict[str, str]
    districts: dict[str, str]

    @property
    def size(self) -> int:
        return len(self.anywhere)


def load_gazetteer(path: Path = GAZETTEER_PATH) -> Gazetteer:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise SystemExit(
            f"town gazetteer not found: {path}. It ships next to this script "
            "(scripts/irish_towns.json); restore it and re-run."
        )
    except (OSError, ValueError) as error:
        raise SystemExit(f"cannot read the town gazetteer {path}: {error}")
    if not isinstance(raw, dict) or not raw:
        raise SystemExit(f"town gazetteer {path} must be a JSON object of county -> [town names]")

    by_county: dict[str, dict[str, str]] = {}
    post_towns: dict[str, str] = {}
    anywhere: dict[str, str] = {}
    districts: dict[str, str] = {}

    def index(names: Any, bucket: dict[str, str]) -> None:
        listed: dict[str, str] = {}
        for name in names or ():
            listed.setdefault(normalize_text(name), name)
        for name_norm, name in listed.items():
            if not name_norm:
                continue
            # "Wicklow Town" and "Cork City" are display variants of a name the
            # list also carries bare; keep the bare spelling as canonical.
            canonical = listed.get(_TOWN_SUFFIX_RE.sub("", name_norm).strip(), name)
            district = DUBLIN_DISTRICT_RE.fullmatch(name_norm)
            if district:
                districts.setdefault(district_key(district.group(1)), canonical)
            for variant in town_variants(name_norm):
                bucket.setdefault(variant, canonical)
                anywhere.setdefault(variant, canonical)

    # Keys starting with "_" are lists, not counties.
    for county, names in raw.items():
        if county.startswith("_"):
            continue
        index(names, by_county.setdefault(normalize_text(county), {}))
    index(raw.get("_postTowns"), post_towns)
    if not anywhere:
        raise SystemExit(f"town gazetteer {path} lists no towns")
    return Gazetteer(by_county=by_county, post_towns=post_towns, anywhere=anywhere, districts=districts)


@lru_cache(maxsize=1 << 16)
def gazetteer_town(gaz: Gazetteer, county_norm: str, part_norm: str) -> str:
    """Canonical town for one address part, "" when it is not a town.

    Dublin postal district first, then the row's own county list, then the
    post towns — a name from another county only counts when the postal
    system itself treats it as a post town ("Athlone" for a Co. Roscommon
    sale), otherwise every village name that repeats elsewhere would leak.
    """
    if not part_norm:
        return ""
    district = DUBLIN_DISTRICT_RE.search(part_norm)
    if district:
        canonical = gaz.districts.get(district_key(district.group(1)))
        if canonical:
            return canonical
    variants = town_variants(part_norm)
    own = gaz.by_county.get(county_norm)
    if own:
        for variant in variants:
            if variant in own:
                return own[variant]
    for variant in variants:
        if variant in gaz.post_towns:
            return gaz.post_towns[variant]
    return ""


@lru_cache(maxsize=1 << 16)
def is_gazetteer_locality(gaz: Gazetteer, part_norm: str) -> bool:
    """A part naming a town/suburb anywhere in the country is not a street.

    Deliberately wider than the town rules above: "Coosan" must lose the
    street contest to "The Glen" even though it never becomes a town outside
    Co. Westmeath.
    """
    if not part_norm:
        return False
    district = DUBLIN_DISTRICT_RE.search(part_norm)
    if district and district_key(district.group(1)) in gaz.districts:
        return True
    return any(variant in gaz.anywhere for variant in town_variants(part_norm))


# --------------------------------------------------------------------------
# CSV field helpers
# --------------------------------------------------------------------------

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


def is_new_description(description: str) -> bool:
    lowered = (description or "").lower()
    # "New Dwelling house /Apartment" plus the Irish-language "... Nua" rows.
    return "new" in lowered or "nua" in lowered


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


# Column order of the PPR CSV; matched by normalised header so a renamed or
# reordered export still works.
CSV_FIELDS = (
    ("date", ("date of sale dd mm yyyy", "date of sale")),
    ("address", ("address",)),
    ("county", ("county",)),
    ("eircode", ("eircode",)),
    ("price", ("price", "price ")),
    ("nfmp", ("not full market price",)),
    ("vat", ("vat exclusive",)),
    ("description", ("description of property",)),
    ("size", ("property size description",)),
)


@dataclass(frozen=True)
class CsvLayout:
    index: dict[str, int]

    def get(self, row: Sequence[str], field: str) -> str:
        position = self.index.get(field, -1)
        if position < 0 or position >= len(row):
            return ""
        return (row[position] or "").strip()


def csv_layout(header: Sequence[str]) -> CsvLayout:
    normalized = [normalize_text(column) for column in header]
    index: dict[str, int] = {}
    for field, candidates in CSV_FIELDS:
        for position, column in enumerate(normalized):
            if column in candidates or (field == "date" and column.startswith("date of sale")):
                index[field] = position
                break
    for required in ("date", "address", "county", "price"):
        if required not in index:
            raise SystemExit(f"CSV is missing the {required!r} column: {list(header)}")
    return CsvLayout(index=index)


def iter_csv_rows(path: Path) -> Iterator[tuple[CsvLayout, list[str]]]:
    with open(path, newline="", encoding=detect_encoding(path), errors="replace") as handle:
        reader = csv.reader(handle)
        try:
            header = next(reader)
        except StopIteration:
            return
        layout = csv_layout(header)
        for row in reader:
            if row:
                yield layout, row


def iter_sources(paths: Sequence[Path]) -> Iterator[tuple[CsvLayout, list[str]]]:
    for path in paths:
        yield from iter_csv_rows(path)


# --------------------------------------------------------------------------
# Address parsing: "[house no] <street>, [estate/area...], [town], [county]"
# --------------------------------------------------------------------------

def expand_street_abbreviations(value: str) -> str:
    """Display-side expansion ("Ballymahon Rd" -> "Ballymahon road")."""
    parts = re.split(r"(\W+)", value or "")
    expanded = [
        STREET_ABBREVIATIONS.get(_TRAILING_DOT_RE.sub("", part.lower()), part)
        for part in parts
    ]
    return re.sub(r"\b([A-Za-z][A-Za-z']*)\s+st\.?\b", r"\1 street", "".join(expanded), flags=re.I)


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


def _clean_address_part(part: str) -> str:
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


clean_address_part = lru_cache(maxsize=1 << 18)(_clean_address_part)


def is_county_part(part_norm: str, county_norm: str, trailing: bool) -> bool:
    """County / country parts that carry no street information."""
    if not part_norm:
        return True
    if part_norm in ("ireland", "eire"):
        return True
    bare = _COUNTY_PREFIX_RE.sub("", part_norm)
    if county_norm and bare == county_norm:
        return True
    # Another county name only counts when nothing but county/country parts
    # follow it ("..., Athlone, Co. Roscommon" in a Westmeath row).
    return trailing and bare in COUNTY_NORMS


def split_address_parts(address: str, county_norm: str) -> tuple[list[str], str]:
    """Comma parts of the address without empty / county / country parts.

    Returns the parts plus a fallback town: a county name written WITHOUT the
    "Co." / "County" marker at the very end of the address ("11 Melville
    Heights, Kilkenny", "... , Galway") is the only town the register gives,
    so it is kept aside and used when no other part follows the street.
    "Co. Kilkenny" / "County Kilkenny" stay pure county markers and vanish.
    """
    raw = [part.strip() for part in (address or "").split(",")]
    raw = [part for part in raw if part]
    kept: list[str] = []
    fallback_town = ""
    trailing = True
    for part in reversed(raw):
        part_norm = normalize_text(part)
        if is_county_part(part_norm, county_norm, trailing):
            if trailing and part_norm in COUNTY_NORMS:
                # Left-most bare county of the trailing run wins ("..., Galway,
                # Co. Galway" -> Galway); canonical spelling, any case in.
                fallback_town = COUNTY_NORMS[part_norm]
            continue
        trailing = False
        kept.append(part)
    kept.reverse()
    # An address made of nothing but county parts still has to name something.
    if not kept:
        return raw, ""
    return kept, fallback_town


def is_non_street_part(part_norm: str, county_norm: str) -> bool:
    tokens = part_norm.split()
    if not tokens:
        return True
    if county_norm and part_norm == county_norm:
        return True
    if part_norm in GENERIC_ADDRESS_PARTS:
        return True
    if county_norm and part_norm in (f"county {county_norm}", f"co {county_norm}"):
        return True
    if len(tokens) == 1 and (tokens[0].isdigit() or len(tokens[0]) == 1):
        return True
    if tokens[0] in GENERIC_PREFIX_PARTS and len(tokens) <= 2:
        return True
    return False


def looks_like_street(part_norm: str, county_norm: str) -> bool:
    if is_non_street_part(part_norm, county_norm):
        return False
    return not STREET_HINT_SET.isdisjoint(part_norm.split())


def street_candidate_score(part_norm: str, county_norm: str, locality: bool) -> int:
    tokens = part_norm.split()
    if is_non_street_part(part_norm, county_norm):
        return -100
    score = 0
    if not STREET_HINT_SET.isdisjoint(tokens):
        score += 30
    if len(tokens) >= 2:
        score += 10
    if len(tokens) == 1 and not locality:
        score += 2
    if locality:
        score -= 20
    if tokens and tokens[0] in ("the", "st", "saint"):
        score += 2
    return score


@dataclass(frozen=True)
class ParsedAddress:
    house_number: str
    street: str
    town: str
    area: str
    part_norms: tuple[str, ...]


def parse_address(address: str, county: str, county_norm: str, gaz: Gazetteer) -> ParsedAddress:
    parts, fallback_town = split_address_parts(address, county_norm)
    house_number = ""
    for part in parts:
        number, _ = extract_house_number(part)
        if number:
            house_number = number
            break

    cleaned = [cleaned_part for cleaned_part in (clean_address_part(part) for part in parts) if cleaned_part]
    norms = [normalize_text(part) for part in cleaned]
    if not cleaned:
        return ParsedAddress(house_number, "Unknown Street", "", "", ())

    index = -1
    for position, part_norm in enumerate(norms):
        if looks_like_street(part_norm, county_norm):
            index = position
            break
    if index < 0:
        scored = [
            (street_candidate_score(part_norm, county_norm, is_gazetteer_locality(gaz, part_norm)), position)
            for position, part_norm in enumerate(norms)
        ]
        pool = [item for item in scored if item[0] >= 0] or [item for item in scored if item[0] > -100]
        if pool:
            # Highest score wins; ties go to the left-most (most specific) part.
            pool.sort(key=lambda item: (item[0], -item[1]), reverse=True)
            index = pool[0][1]

    if index < 0:
        return ParsedAddress(house_number, "Unknown Street", "", "", tuple(norms))

    street = title_case(cleaned[index])
    rest = cleaned[index + 1:]
    # Towns come from the gazetteer, never from position: scan the parts right
    # of the street from the most general end, then the bare county name the
    # address ended with. Everything else stays in `area` for manual review.
    town = ""
    town_at = -1
    for offset in range(len(rest) - 1, -1, -1):
        town = gazetteer_town(gaz, county_norm, norms[index + 1 + offset])
        if town:
            town_at = offset
            break
    if not town and fallback_town:
        town = gazetteer_town(gaz, county_norm, normalize_text(fallback_town))
    area = " / ".join(title_case(part) for position, part in enumerate(rest) if position != town_at)
    if town and normalize_text(town) == norms[index]:
        town = ""
    return ParsedAddress(house_number, street, town, area, tuple(norms))


# --------------------------------------------------------------------------
# Street resolution against the existing catalog
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class Alias:
    text: str
    pattern: re.Pattern[str]
    key: str
    name: str
    town_norm: str
    town_pattern: re.Pattern[str] | None


@dataclass(frozen=True)
class StreetMatch:
    key: str
    name: str
    matched_existing: bool


def alias_matches_address(alias: Alias, normalized_address: str, part_norms: Sequence[str]) -> bool:
    if alias.pattern.search(normalized_address):
        return True
    alias_tokens = set(alias.text.split())
    if len(alias_tokens) >= 2 and alias_tokens.issubset(set(normalized_address.split())):
        return True
    for part in part_norms:
        if len(alias_tokens) >= 2 and alias_tokens.issubset(set(part.split())):
            return True
        if len(alias.text) >= 8 and SequenceMatcher(None, alias.text, part).ratio() >= 0.86:
            return True
    return False


class StreetCatalog:
    """Snapshot of the streets table used to resolve every PPR row.

    Resolution order (see the importer spec): exact key, curated alias, same
    county + street slug, new placeholder. The snapshot is deliberately taken
    once: resolution then depends only on the address, never on how many rows
    were processed before it.
    """

    def __init__(self, conn: sqlite3.Connection) -> None:
        self.keys: set[str] = set()
        self.key_index: dict[tuple[str, str], list[tuple[str, str]]] = {}
        self.aliases: dict[str, list[Alias]] = {}
        self.names: dict[str, str] = {}

        for key, county, town in conn.execute("select select_key, county, town from streets"):
            self.keys.add(key)
            county_norm = normalize_text(county or "")
            town_norm = normalize_text(town or "")
            if "--" in key:
                slug = key.rsplit("--", 1)[-1]
                county_norm = county_norm or key.split("--")[0].replace("-", " ")
                if county_norm and slug:
                    self.key_index.setdefault((county_norm, slug), []).append((key, town_norm))

        # Curated rows (seed / manual) carry catalog names that differ from the
        # postal ones, so they get aliases; importer placeholders never do.
        curated = conn.execute(
            "select select_key, county, town, data from streets where source is null or source not in ('ppr', 'PPR-ALL.csv')"
        ).fetchall()
        for key, county, town, data in curated:
            try:
                profile = json.loads(data)
            except (TypeError, ValueError):
                profile = {}
            name = profile.get("name") or title_case(key.rsplit("--", 1)[-1].replace("-", " "))
            self.names[key] = name
            county_norm = normalize_text(county or profile.get("county") or "")
            town_norm = normalize_text(town or profile.get("town") or "")
            if not county_norm:
                continue
            variants = {normalize_text(name)}
            if "--" in key:
                variants.add(normalize_text(key.rsplit("--", 1)[-1].replace("-", " ")))
            else:
                variants.add(normalize_text(key.replace("-", " ")))
                county_slug = slugify(county or "")
                if county_slug and key.startswith(f"{county_slug}-"):
                    variants.add(normalize_text(key[len(county_slug) + 1:].replace("-", " ")))
                if key.endswith("-residential"):
                    variants.add(normalize_text(key[: -len("-residential")].replace("-", " ")))
            # "Ballymahon Road residential (spur)" style qualifiers never appear
            # in a postal address; alias the bare road name too.
            variants.add(re.sub(r"\s+residential(\s+spur)?\s*$", "", normalize_text(name)))
            town_pattern = re.compile(rf"\b{re.escape(town_norm)}\b") if town_norm else None
            for variant in variants:
                if not variant:
                    continue
                self.aliases.setdefault(county_norm, []).append(
                    Alias(
                        text=variant,
                        pattern=re.compile(rf"\b{re.escape(variant)}\b"),
                        key=key,
                        name=name,
                        town_norm=town_norm,
                        town_pattern=town_pattern,
                    )
                )
        for county_aliases in self.aliases.values():
            county_aliases.sort(key=lambda alias: len(alias.text), reverse=True)

    def resolve(self, address: str, county: str, county_norm: str, parsed: ParsedAddress) -> StreetMatch:
        key = build_street_key(county, parsed.town, parsed.street)
        if key in self.keys:
            return StreetMatch(key, self.names.get(key, parsed.street), True)

        county_aliases = self.aliases.get(county_norm)
        if county_aliases:
            normalized_address = _normalize_text(address)
            town_norm = normalize_text(parsed.town)
            for alias in county_aliases:
                if alias.town_norm and alias.town_norm != town_norm:
                    if not (alias.town_pattern and alias.town_pattern.search(normalized_address)):
                        continue
                if alias_matches_address(alias, normalized_address, parsed.part_norms):
                    return StreetMatch(alias.key, alias.name, True)

        slug = slugify(parsed.street) or "unknown-street"
        candidates = self.key_index.get((county_norm, slug))
        if candidates:
            normalized_address = _normalize_text(address)
            town_norm = normalize_text(parsed.town)
            # Only rows whose town is unknown or actually named in the address
            # may absorb the sale; otherwise a same-named street in another
            # town would swallow it.
            gated = [
                candidate for candidate in candidates
                if not candidate[1]
                or candidate[1] == town_norm
                or re.search(rf"\b{re.escape(candidate[1])}\b", normalized_address)
            ]
            pick = ""
            if len(gated) == 1:
                pick = gated[0][0]
            elif len(gated) > 1:
                named = [c for c in gated if c[1] and re.search(rf"\b{re.escape(c[1])}\b", normalized_address)]
                pick = named[0][0] if named else ""
            if pick:
                return StreetMatch(pick, self.names.get(pick, parsed.street), True)

        return StreetMatch(key, parsed.street, False)


# --------------------------------------------------------------------------
# Placeholder street profiles (StreetProfile in lib/types.ts)
# --------------------------------------------------------------------------

def make_street_profile(key: str, name: str, county: str, town: str, area: str, sale_count: int) -> dict[str, Any]:
    return {
        "selectKey": key,
        "name": name,
        "county": county,
        "town": town,
        "area": area,
        "source": "ppr",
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
        "buyerNotes": f"Auto-created from PPR import on {TODAY}. PPR rows: {sale_count}. County: {county}.",
        "lastReviewedAt": TODAY,
        "checklist": ["人工确认街区边界", "补充通勤", "补充典型房型", "补充规划风险"],
    }


INSERT_STREET_SQL = """
insert into streets (select_key, county, town, area, street_grade, source, data)
values (?, ?, ?, ?, ?, ?, ?)
on conflict(select_key) do nothing
"""

INSERT_PPR_SQL = """
insert into ppr (id, street_key, county, town, area, street_name, address, eircode, date, price,
  not_full_market, vat_exclusive, is_new, size_desc, bedrooms, notes, source, created_by, created_at)
values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', '', 'ppr', null, null)
on conflict(id) do nothing
"""


def insert_new_streets(conn: sqlite3.Connection, new_streets: dict[str, list[Any]], log: Any) -> int:
    batch: list[tuple[Any, ...]] = []
    written = 0
    for key, (name, county, town, area, count) in new_streets.items():
        profile = make_street_profile(key, name, county, town, area, count)
        batch.append((
            key, county, town, area, profile["streetGrade"], "ppr",
            json.dumps(profile, ensure_ascii=False),
        ))
        if len(batch) >= BATCH_SIZE:
            conn.executemany(INSERT_STREET_SQL, batch)
            conn.commit()
            written += len(batch)
            batch = []
    if batch:
        conn.executemany(INSERT_STREET_SQL, batch)
        conn.commit()
        written += len(batch)
    log(f"placeholder street profiles written: {written}")
    return written


# --------------------------------------------------------------------------
# Statistics — must stay identical to PprRepository.computeStreetBandStats
# --------------------------------------------------------------------------

# Window anchor: the newest sale, but never in the future — a manual sample
# dated 2030 must not push the 36-month window past every real sale. Mirrors
# PprRepository.computeStreetBandStats.
CUTOFF_SQL = f"select date(min(max(date), date('now')), '-{BAND_PERIOD_MONTHS} months') from ppr"


def quantile(sorted_values: Sequence[float], q: float) -> float | None:
    if not sorted_values:
        return None
    position = (len(sorted_values) - 1) * q
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return sorted_values[lower]
    return sorted_values[lower] + (sorted_values[upper] - sorted_values[lower]) * (position - lower)


def bands(values: list[float]) -> tuple[int, float | None, float | None, float | None]:
    values.sort()
    return len(values), quantile(values, 0.5), quantile(values, 0.25), quantile(values, 0.75)


def recompute_stats(conn: sqlite3.Connection, log: Any) -> dict[str, int]:
    started = time.perf_counter()
    cutoff = conn.execute(CUTOFF_SQL).fetchone()[0]
    street_prices: dict[str, list[float]] = defaultdict(list)
    town_prices: dict[tuple[str, str], list[float]] = defaultdict(list)
    county_prices: dict[str, list[float]] = defaultdict(list)

    if cutoff:
        query = conn.execute(
            "select street_key, county, town, date, price, vat_exclusive from ppr "
            "where date >= ? and not_full_market = 0 and price > 0",
            (cutoff,),
        )
        for street_key, county, town, _date, price, vat in query:
            adjusted = price * (1 + VAT_GROSS_UP_RATE) if vat else price
            street_prices[street_key].append(adjusted)
            if county:
                county_prices[county].append(adjusted)
                if town:
                    town_prices[(county, town)].append(adjusted)

    street_latest = dict(conn.execute("select street_key, max(date) from ppr group by street_key"))
    town_latest = {
        (county, town): latest
        for county, town, latest in conn.execute(
            "select county, town, max(date) from ppr where county <> '' and town <> '' group by county, town"
        )
    }
    county_latest = dict(
        conn.execute("select county, max(date) from ppr where county <> '' group by county")
    )

    conn.execute(
        "update streets set ppr_count_3y = null, ppr_median_3y = null, ppr_p25_3y = null, "
        "ppr_p75_3y = null, ppr_latest_date = null"
    )
    updates = []
    for street_key, latest in street_latest.items():
        count, median, p25, p75 = bands(street_prices.get(street_key, []))
        updates.append((count, median, p25, p75, latest, street_key))
    conn.executemany(
        "update streets set ppr_count_3y = ?, ppr_median_3y = ?, ppr_p25_3y = ?, ppr_p75_3y = ?, "
        "ppr_latest_date = ? where select_key = ?",
        updates,
    )

    computed_at = now_iso()
    scope_rows = []
    for (county, town), latest in town_latest.items():
        count, median, p25, p75 = bands(town_prices.get((county, town), []))
        scope_rows.append(("town", county, town, count, median, p25, p75, latest, computed_at))
    for county, latest in county_latest.items():
        count, median, p25, p75 = bands(county_prices.get(county, []))
        scope_rows.append(("county", county, "", count, median, p25, p75, latest, computed_at))
    conn.execute("delete from ppr_stats")
    conn.executemany(
        "insert into ppr_stats (scope_type, county, town, count_3y, median_3y, p25_3y, p75_3y, latest_date, computed_at) "
        "values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        scope_rows,
    )
    # Lets the app drop its in-process stats memo when the importer ran
    # outside the app (cron, manual --full).
    set_meta(conn, "pprStatsVersion", now_iso())
    conn.commit()
    log(
        f"stats: cutoff {cutoff}, {len(street_latest)} streets with sales, "
        f"{len(town_latest)} towns, {len(county_latest)} counties "
        f"({time.perf_counter() - started:.1f}s)"
    )
    return {"streetsWithSales": len(street_latest), "townScopes": len(town_latest), "countyScopes": len(county_latest)}


# --------------------------------------------------------------------------
# Database plumbing
# --------------------------------------------------------------------------

def connect(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, timeout=60)
    conn.execute("pragma synchronous = normal")
    conn.execute("pragma temp_store = memory")
    conn.execute("pragma cache_size = -80000")
    return conn


def ensure_schema(conn: sqlite3.Connection) -> None:
    """The app migrates on boot (lib/db.ts); refuse to write a stale schema."""
    street_columns = {row[1] for row in conn.execute("pragma table_info(streets)")}
    ppr_columns = {row[1] for row in conn.execute("pragma table_info(ppr)")}
    missing = []
    if not street_columns:
        missing.append("streets table")
    else:
        missing += [f"streets.{name}" for name in ("county", "source", "ppr_count_3y") if name not in street_columns]
    if not ppr_columns:
        missing.append("ppr table")
    elif "county" not in ppr_columns:
        missing.append("ppr.county")
    if missing:
        raise SystemExit(
            "database schema is out of date (missing: " + ", ".join(missing) + "): "
            "start the app once so it migrates, then re-run the import."
        )


def table_exists(conn: sqlite3.Connection, name: str) -> bool:
    return bool(conn.execute("select 1 from sqlite_master where type = 'table' and name = ?", (name,)).fetchone())


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# meta values are JSON-encoded on both sides (lib/db.ts getMeta/setMeta).
def get_meta(conn: sqlite3.Connection, key: str) -> Any:
    row = conn.execute("select value from meta where key = ?", (key,)).fetchone()
    if not row:
        return None
    try:
        return json.loads(row[0])
    except (TypeError, ValueError):
        return None


def set_meta(conn: sqlite3.Connection, key: str, value: Any) -> None:
    conn.execute(
        "insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value",
        (key, json.dumps(value)),
    )
    conn.commit()


def clear_meta(conn: sqlite3.Connection, key: str) -> None:
    conn.execute("delete from meta where key = ?", (key,))
    conn.commit()


def maintains_national(conn: sqlite3.Connection) -> bool:
    """The legacy slim table is fed only until the nationwide catalog exists.

    Keyed off meta, not off table existence: an empty ppr_national left behind
    by the app's boot DDL must not put the importer back into legacy mode.
    """
    return get_meta(conn, "pprCatalog") != "nationwide-v1" and table_exists(conn, "ppr_national")


# Copied verbatim from lib/db.ts ensureFullTextIndexes so both sides index the
# same columns. Only used by --full --rebuild-fts, which drops the triggers for
# the bulk insert and rebuilds both indexes afterwards; by default the triggers
# stay on and keep the indexes correct even if the import dies half-way.
FTS_TRIGGER_SQL = """
create trigger if not exists streets_fts_ai after insert on streets begin
  insert into streets_fts(rowid, name, town, area, county)
  values (new.rowid, json_extract(new.data, '$.name'), new.town, new.area, new.county);
end;
create trigger if not exists streets_fts_ad after delete on streets begin
  delete from streets_fts where rowid = old.rowid;
end;
create trigger if not exists streets_fts_au after update of county, town, area, data on streets begin
  delete from streets_fts where rowid = old.rowid;
  insert into streets_fts(rowid, name, town, area, county)
  values (new.rowid, json_extract(new.data, '$.name'), new.town, new.area, new.county);
end;
create trigger if not exists ppr_fts_ai after insert on ppr begin
  insert into ppr_fts(rowid, address, street_name, town, county)
  values (new.rowid, new.address, new.street_name, new.town, new.county);
end;
create trigger if not exists ppr_fts_ad after delete on ppr begin
  insert into ppr_fts(ppr_fts, rowid, address, street_name, town, county)
  values ('delete', old.rowid, old.address, old.street_name, old.town, old.county);
end;
create trigger if not exists ppr_fts_au after update of address, street_name, town, county on ppr begin
  insert into ppr_fts(ppr_fts, rowid, address, street_name, town, county)
  values ('delete', old.rowid, old.address, old.street_name, old.town, old.county);
  insert into ppr_fts(rowid, address, street_name, town, county)
  values (new.rowid, new.address, new.street_name, new.town, new.county);
end;
"""

DROP_FTS_TRIGGER_SQL = """
drop trigger if exists streets_fts_ai;
drop trigger if exists streets_fts_ad;
drop trigger if exists streets_fts_au;
drop trigger if exists ppr_fts_ai;
drop trigger if exists ppr_fts_ad;
drop trigger if exists ppr_fts_au;
"""


def has_fts(conn: sqlite3.Connection) -> bool:
    return table_exists(conn, "streets_fts") and table_exists(conn, "ppr_fts")


def drop_fts_triggers(conn: sqlite3.Connection, log: Any) -> None:
    conn.executescript(DROP_FTS_TRIGGER_SQL)
    conn.commit()
    log("FTS triggers dropped for the bulk load")


def rebuild_fts(conn: sqlite3.Connection, log: Any) -> None:
    started = time.perf_counter()
    conn.executescript(FTS_TRIGGER_SQL)
    # streets_fts is contentless (the name lives in the JSON column), so it is
    # refilled by hand exactly like lib/db.ts does; ppr_fts is external-content
    # and can rebuild itself.
    conn.execute("delete from streets_fts")
    conn.execute(
        "insert into streets_fts(rowid, name, town, area, county) "
        "select rowid, json_extract(data, '$.name'), town, area, county from streets"
    )
    conn.execute("insert into ppr_fts(ppr_fts) values ('rebuild')")
    conn.commit()
    log(f"FTS triggers recreated and indexes rebuilt ({time.perf_counter() - started:.1f}s)")


# --------------------------------------------------------------------------
# Row conversion
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class ImportedRow:
    values: tuple[Any, ...]
    key: str
    name: str
    county: str
    town: str
    area: str
    street: str
    address: str
    matched_existing: bool


def convert_row(
    layout: CsvLayout,
    row: Sequence[str],
    catalog: StreetCatalog,
    gaz: Gazetteer,
) -> ImportedRow | None:
    raw_county = layout.get(row, "county")
    if not raw_county:
        return None
    county = canonical_county(raw_county)
    county_norm = normalize_text(county)
    address = layout.get(row, "address")
    try:
        date = parse_date(layout.get(row, "date"))
    except ValueError:
        return None
    price = parse_price(layout.get(row, "price"))
    eircode = layout.get(row, "eircode")
    parsed = parse_address(address, county, county_norm, gaz)
    match = catalog.resolve(address, county, county_norm, parsed)
    town = parsed.town
    area = parsed.area
    values = (
        make_ppr_id(date, address, raw_county, price),
        match.key,
        county,
        town,
        area,
        match.name,
        address,
        eircode,
        date,
        price,
        1 if parse_bool(layout.get(row, "nfmp")) else 0,
        1 if parse_bool(layout.get(row, "vat")) else 0,
        1 if is_new_description(layout.get(row, "description")) else 0,
        layout.get(row, "size"),
    )
    return ImportedRow(
        values=values,
        key=match.key,
        name=match.name,
        county=county,
        town=town,
        area=area,
        street=parsed.street,
        address=address,
        matched_existing=match.matched_existing,
    )


def national_tuple(layout: CsvLayout, row: Sequence[str]) -> tuple[Any, ...] | None:
    county = layout.get(row, "county")
    if not county:
        return None
    try:
        date = parse_date(layout.get(row, "date"))
    except ValueError:
        return None
    price = parse_price(layout.get(row, "price"))
    address = layout.get(row, "address")
    return (
        make_ppr_id(date, address, county, price),
        county,
        date,
        price,
        1 if parse_bool(layout.get(row, "nfmp")) else 0,
        1 if parse_bool(layout.get(row, "vat")) else 0,
        1 if is_new_description(layout.get(row, "description")) else 0,
    )


# --------------------------------------------------------------------------
# Downloads
# --------------------------------------------------------------------------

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


def all_months() -> list[str]:
    today = datetime.now().date()
    year, month = PPR_FIRST_MONTH
    months: list[str] = []
    while (year, month) <= (today.year, today.month):
        months.append(f"{year:04d}-{month:02d}")
        month += 1
        if month == 13:
            year, month = year + 1, 1
    return months


# A truncated response raises http.client.IncompleteRead, which is not an
# OSError — without it a half-downloaded month crashed the whole import.
DOWNLOAD_ERRORS = (urllib.error.URLError, TimeoutError, OSError, http.client.HTTPException)


def download_month_csv(ym: str, dest_dir: Path, log: Any = None) -> Path | None:
    """Fetch one monthly CSV, retrying transient failures."""
    url = PPR_MONTH_URL.format(ym=ym)
    # propertypriceregister.ie serves an incomplete TLS chain; the data is
    # public, so fetch without verification rather than bundling their CA.
    context = ssl._create_unverified_context()  # noqa: S323
    attempts = len(DOWNLOAD_RETRY_DELAYS) + 1
    for attempt in range(attempts):
        reason = ""
        try:
            with urllib.request.urlopen(url, context=context, timeout=60) as response:
                payload = response.read()
            if b"Date of Sale" not in payload[:200]:
                reason = "not a PPR CSV"
            else:
                path = dest_dir / f"PPR-{ym}.csv"
                path.write_bytes(payload)
                return path
        except DOWNLOAD_ERRORS as error:
            reason = f"{type(error).__name__}: {error}"
        if attempt + 1 < attempts:
            delay = DOWNLOAD_RETRY_DELAYS[attempt]
            if log:
                log(f"  {ym}: {reason}; retrying in {delay}s")
            time.sleep(delay)
        elif log:
            log(f"  {ym}: {reason}; giving up after {attempts} attempts")
    return None


def download_months(months: Sequence[str], dest_dir: Path, log: Any) -> tuple[list[tuple[str, Path]], list[str]]:
    downloaded: list[tuple[str, Path]] = []
    failed: list[str] = []
    for index, ym in enumerate(months):
        path = download_month_csv(ym, dest_dir, log)
        if path is None:
            failed.append(ym)
            log(f"  {ym}: unavailable")
        else:
            downloaded.append((ym, path))
            log(f"  {ym}: {path.stat().st_size // 1024} KB")
        if index + 1 < len(months):
            time.sleep(0.3)
    return downloaded, failed


# --------------------------------------------------------------------------
# Modes
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class CountyFilter:
    # Normalised names to match CSV rows against, canonical ones for SQL
    # (streets.county / ppr.county hold the canonical spelling).
    norms: frozenset[str]
    canonical: tuple[str, ...]


def county_filter(args: argparse.Namespace) -> CountyFilter | None:
    if not args.county:
        return None
    norms: set[str] = set()
    canonical: list[str] = []
    for county in args.county:
        name = canonical_county(county)
        norm = normalize_text(name)
        if not norm:
            continue
        norms.add(norm)
        if name not in canonical:
            canonical.append(name)
    if not norms:
        return None
    return CountyFilter(frozenset(norms), tuple(canonical))


def county_clause(counties: CountyFilter | None, column: str = "county") -> tuple[str, list[Any]]:
    """SQL fragment restricting a statement to the --county filter."""
    if counties is None:
        return "", []
    placeholders = ", ".join("?" for _ in counties.canonical)
    return f" and {column} in ({placeholders})", list(counties.canonical)


def clear_imported_data(conn: sqlite3.Connection, counties: CountyFilter | None) -> tuple[int, int]:
    """Drop importer-owned rows before a full rebuild.

    Anything a user could have touched stays: manual/seed sales, edited street
    rows (updated_by), and placeholders still referenced by a listing, a
    distance cache or a manual/seed sale. A --county run only clears the
    counties it is about to re-import.
    """
    clause, params = county_clause(counties)
    deleted_ppr = conn.execute(f"delete from ppr where source = 'ppr'{clause}", params).rowcount
    # Runs after the sales delete, so `ppr` now only holds manual/seed rows.
    deleted_streets = conn.execute(
        f"""
        delete from streets
        where source in ('ppr', 'PPR-ALL.csv')
          and updated_by is null{clause}
          and select_key not in (select street_key from listings)
          and select_key not in (select street_key from street_distances)
          and select_key not in (select street_key from ppr)
        """,
        params,
    ).rowcount
    conn.commit()
    return deleted_ppr, deleted_streets


def clear_month(conn: sqlite3.Connection, ym: str, counties: CountyFilter | None, national: bool) -> None:
    """Replace a whole month so late filings and price revisions cannot linger."""
    clause, params = county_clause(counties)
    conn.execute(f"delete from ppr where source = 'ppr' and date like ?{clause}", [f"{ym}%", *params])
    if national:
        conn.execute(f"delete from ppr_national where date like ?{clause}", [f"{ym}%", *params])


def stream_import(
    sources: Sequence[Path],
    conn: sqlite3.Connection | None,
    catalog: StreetCatalog,
    gaz: Gazetteer,
    counties: CountyFilter | None,
    log: Any,
    collect_samples: int = 0,
) -> dict[str, Any]:
    """Parse every source row, insert it (unless conn is None) and report."""
    batch: list[tuple[Any, ...]] = []
    new_streets: dict[str, list[Any]] = {}
    county_towns: Counter[tuple[str, str]] = Counter()
    samples: list[dict[str, str]] = []
    rows = 0
    matched = 0
    started = time.perf_counter()

    for layout, row in iter_sources(sources):
        if counties is not None and normalize_text(layout.get(row, "county")) not in counties.norms:
            continue
        imported = convert_row(layout, row, catalog, gaz)
        if imported is None:
            continue
        rows += 1
        county_towns[(imported.county, imported.town)] += 1
        if imported.matched_existing:
            matched += 1
        else:
            entry = new_streets.get(imported.key)
            if entry is None:
                new_streets[imported.key] = [
                    imported.name, imported.county, imported.town, imported.area, 1
                ]
            else:
                entry[4] += 1
        if len(samples) < collect_samples:
            samples.append({
                "address": imported.address,
                "county": imported.county,
                "town": imported.town,
                "area": imported.area,
                "street": imported.street,
                "key": imported.key,
                "match": "existing" if imported.matched_existing else "new",
            })
        if conn is not None:
            batch.append(imported.values)
            if len(batch) >= BATCH_SIZE:
                conn.executemany(INSERT_PPR_SQL, batch)
                conn.commit()
                batch = []
        if rows % 100000 == 0:
            log(f"  {rows} rows parsed ({time.perf_counter() - started:.0f}s)")

    if conn is not None and batch:
        conn.executemany(INSERT_PPR_SQL, batch)
        conn.commit()

    log(
        f"parsed {rows} rows in {time.perf_counter() - started:.1f}s "
        f"({matched} matched an existing street, {len(new_streets)} new streets)"
    )
    return {
        "rows": rows,
        "matched": matched,
        "newStreets": new_streets,
        "countyTowns": county_towns,
        "samples": samples,
    }


def run_full(args: argparse.Namespace, log: Any) -> dict[str, Any]:
    started = time.perf_counter()
    conn = connect(args.db)
    ensure_schema(conn)
    counties = county_filter(args)
    gaz = load_gazetteer()
    log(f"town gazetteer: {gaz.size} names over {len(gaz.by_county)} counties")

    interrupted = get_meta(conn, "pprImportInProgress")
    if interrupted:
        log(f"warning: a previous full import started {interrupted} never finished; rebuilding from scratch")

    failed_months: list[str] = []
    with tempfile.TemporaryDirectory() as tmp:
        if args.download:
            months = all_months()
            log(f"downloading {len(months)} monthly CSVs ({months[0]} .. {months[-1]})")
            downloaded, failed_months = download_months(months, Path(tmp), log)
            sources = [path for _ym, path in downloaded]
            if not sources:
                raise SystemExit("no monthly CSV could be downloaded")
            # A gap in a closed month means the rebuild would silently lose
            # sales, so it must not reach the database. The current month is
            # allowed to be missing (PSRA publishes it late).
            current_month = datetime.now().strftime("%Y-%m")
            missing_closed = [ym for ym in failed_months if ym < current_month]
            if missing_closed and not args.allow_missing_months:
                raise SystemExit(
                    "aborting before touching the database: could not download "
                    f"{len(missing_closed)} closed month(s): {', '.join(missing_closed)}. "
                    "Re-run later, or pass --allow-missing-months to import an incomplete register."
                )
            if failed_months:
                log(f"continuing without {len(failed_months)} month(s): {', '.join(failed_months)}")
        else:
            if not args.csv.exists():
                raise SystemExit(f"CSV not found: {args.csv} (use --download to fetch monthly files instead)")
            sources = [args.csv]

        fts = has_fts(conn) and args.rebuild_fts
        if not args.dry_run:
            set_meta(conn, "pprImportInProgress", now_iso())
            if fts:
                drop_fts_triggers(conn, log)
            deleted_ppr, deleted_streets = clear_imported_data(conn, counties)
            log(f"cleared {deleted_ppr} imported sales and {deleted_streets} importer placeholders")

        catalog = StreetCatalog(conn)
        log(f"catalog: {len(catalog.keys)} streets, {sum(len(a) for a in catalog.aliases.values())} curated aliases")

        result = stream_import(
            sources,
            None if args.dry_run else conn,
            catalog,
            gaz,
            counties,
            log,
            collect_samples=20 if args.dry_run else 0,
        )

    new_streets: dict[str, list[Any]] = result["newStreets"]
    if args.dry_run:
        print_dry_run(result)
        seconds = round(time.perf_counter() - started, 1)
        log(f"dry run finished in {seconds}s")
        return {
            "mode": "full",
            "dryRun": True,
            "rows": result["rows"],
            "streets": len(catalog.keys) + len(new_streets),
            "newStreets": len(new_streets),
            "failedMonths": failed_months,
            "seconds": seconds,
        }

    insert_new_streets(conn, new_streets, log)
    # Superseded by the gazetteer: both modes now classify towns from the JSON.
    conn.execute("drop table if exists ppr_town_vocab")
    if fts:
        rebuild_fts(conn, log)
    recompute_stats(conn, log)

    # Only a whole-country import may retire the legacy slim table; a
    # --county run is a test import and leaves the catalog flag alone.
    if counties is None:
        if table_exists(conn, "ppr_national"):
            conn.execute("drop table if exists ppr_national")
            log("dropped the legacy ppr_national table")
        conn.execute(
            "insert into meta (key, value) values ('pprCatalog', ?) "
            "on conflict(key) do update set value = excluded.value",
            (json.dumps("nationwide-v1"),),
        )
        conn.commit()

    streets = conn.execute("select count(*) from streets").fetchone()[0]
    clear_meta(conn, "pprImportInProgress")
    conn.close()
    seconds = round(time.perf_counter() - started, 1)
    if failed_months:
        log(f"WARNING: imported without {len(failed_months)} month(s): {', '.join(failed_months)}")
    log(f"full import finished in {seconds}s")
    return {
        "mode": "full",
        "rows": result["rows"],
        "streets": streets,
        "newStreets": len(new_streets),
        "failedMonths": failed_months,
        "seconds": seconds,
    }


def print_dry_run(result: dict[str, Any]) -> None:
    county_towns: Counter[tuple[str, str]] = result["countyTowns"]
    print(f"DRY RUN: {result['rows']} PPR rows")
    print(f"Matched existing streets: {result['matched']}")
    print(f"New street profiles: {len(result['newStreets'])}")
    print(f"Distinct (county, town): {len(county_towns)}")
    unknown = sum(count for (_county, town), count in county_towns.items() if not town)
    share = (unknown / result["rows"] * 100) if result["rows"] else 0.0
    print(f"Rows without a town: {unknown} ({share:.1f}%)")
    print("Top 20 (county, town):")
    for (county, town), count in county_towns.most_common(20):
        print(f"  {county} / {town or '(unknown)'}: {count}")
    counties = sorted({county for county, _town in county_towns})
    if len(counties) <= 4:
        for county in counties:
            print(f"Top 20 towns in {county}:")
            towns = Counter({town: count for (c, town), count in county_towns.items() if c == county})
            for town, count in towns.most_common(20):
                print(f"  {town or '(unknown)'}: {count}")
    print("20 sample parsed rows:")
    for sample in result["samples"]:
        print(
            f"  {sample['address']!r} -> street={sample['street']!r} area={sample['area']!r} "
            f"town={sample['town']!r} county={sample['county']!r} key={sample['key']} ({sample['match']})"
        )


def run_download(args: argparse.Namespace, log: Any) -> dict[str, Any]:
    started = time.perf_counter()
    conn = connect(args.db)
    ensure_schema(conn)
    counties = county_filter(args)
    gaz = load_gazetteer()
    log(f"town gazetteer: {gaz.size} names over {len(gaz.by_county)} counties")
    summary: dict[str, Any] = {
        "months": [],
        "nationalRows": 0,
        "comparablesRows": 0,
        "newStreets": 0,
        "bootstrappedNational": 0,
        "failedMonths": [],
    }
    national = maintains_national(conn)

    with tempfile.TemporaryDirectory() as tmp:
        months = recent_months(args.months)
        log(f"downloading {len(months)} monthly CSVs: {', '.join(months)}")
        downloaded, failed_months = download_months(months, Path(tmp), log)
        summary["failedMonths"] = failed_months
        if failed_months:
            log(f"WARNING: {len(failed_months)} month(s) unavailable: {', '.join(failed_months)}")
        if not downloaded:
            log("nothing downloaded")
            return summary

        catalog = StreetCatalog(conn)

        new_keys: set[str] = set()
        for ym, path in downloaded:
            national_rows = []
            month_rows = 0
            if national:
                for layout, row in iter_csv_rows(path):
                    tuple_row = national_tuple(layout, row)
                    if tuple_row and (counties is None or normalize_text(tuple_row[1]) in counties.norms):
                        national_rows.append(tuple_row)
                month_rows = len(national_rows)
            elif counties is None:
                month_rows = sum(1 for _ in iter_csv_rows(path))
            else:
                month_rows = sum(
                    1 for layout, row in iter_csv_rows(path)
                    if normalize_text(layout.get(row, "county")) in counties.norms
                )

            clear_month(conn, ym, counties, national)
            if national:
                conn.executemany(
                    "insert or replace into ppr_national values (?, ?, ?, ?, ?, ?, ?)", national_rows
                )
            conn.commit()

            result = stream_import([path], conn, catalog, gaz, counties, log)
            month_new = {key: value for key, value in result["newStreets"].items() if key not in new_keys}
            insert_new_streets(conn, month_new, log)
            new_keys |= set(month_new)

            summary["months"].append(ym)
            summary["nationalRows"] += month_rows
            summary["comparablesRows"] += result["rows"]
            summary["newStreets"] += len(month_new)

    recompute_stats(conn, log)
    conn.close()
    log(f"refresh finished in {time.perf_counter() - started:.1f}s")
    return summary


# --------------------------------------------------------------------------
# Self test
# --------------------------------------------------------------------------

SLUG_CASES = (
    ("St Kieran's Terrace", "st-kieran-s-terrace"),
    ("Slí An Choiste", "sli-an-choiste"),
    ("Ballymahon Rd", "ballymahon-road"),
    ("The Green", "the-green"),
    ("Clós na hAbhann", "clos-na-habhann"),
    ("Main St", "main-street"),
    ("Dublin 15", "dublin-15"),
)

KEY_CASES = (
    ("Westmeath", "Athlone", "The Glen", "westmeath--athlone--the-glen"),
    ("Westmeath", "", "Kilbeggan", "westmeath--unknown--kilbeggan"),
    ("Dublin", "Dublin 15", "Some Road", "dublin--dublin-15--some-road"),
)

# (address, county, street, area, town, key)
ADDRESS_CASES = (
    ("1 Hillcourt, Cartrontroy, Athlone", "Westmeath",
     "Hillcourt", "Cartrontroy", "Athlone", "westmeath--athlone--hillcourt"),
    ("32 HILLCOURT, ATHLONE, WESTMEATH", "Westmeath",
     "Hillcourt", "", "Athlone", "westmeath--athlone--hillcourt"),
    ("15 THE GREEN, LAKEPOINT PARK, MULLINGAR", "Westmeath",
     "The Green", "Lakepoint Park", "Mullingar", "westmeath--mullingar--the-green"),
    ("5 Braemor Drive, Churchtown, Co.Dublin", "Dublin",
     "Braemor Drive", "", "Churchtown", "dublin--churchtown--braemor-drive"),
    ("12 Some Road, Dublin 15", "Dublin",
     "Some Road", "", "Dublin 15", "dublin--dublin-15--some-road"),
    ("BAYLOUGH, ATHLONE, CO. ROSCOMMON", "Roscommon",
     "Baylough", "", "Athlone", "roscommon--athlone--baylough"),
    ("Kilbeggan", "Westmeath",
     "Kilbeggan", "", "", "westmeath--unknown--kilbeggan"),
    ("39 Cluain Milain, Clonmellon", "Westmeath",
     "Cluain Milain", "", "Clonmellon", "westmeath--clonmellon--cluain-milain"),
    # A bare county name closing the address is the town the register gives;
    # the "Co." / "County" forms stay pure county markers.
    ("11 Melville Heights, Kilkenny", "Kilkenny",
     "Melville Heights", "", "Kilkenny", "kilkenny--kilkenny--melville-heights"),
    ("11 Melville Heights, Co. Kilkenny", "Kilkenny",
     "Melville Heights", "", "", "kilkenny--unknown--melville-heights"),
    ("11 Melville Heights, County Kilkenny", "Kilkenny",
     "Melville Heights", "", "", "kilkenny--unknown--melville-heights"),
    ("11 Melville Heights, Callan, Kilkenny", "Kilkenny",
     "Melville Heights", "", "Callan", "kilkenny--callan--melville-heights"),
    ("7 Riverside, Galway", "Roscommon",
     "Riverside", "", "Galway", "roscommon--galway--riverside"),
    ("14 Sunday's Well Road, Cork", "Cork",
     "Sunday's Well Road", "", "Cork", "cork--cork--sunday-s-well-road"),
    ("22 Some Avenue, Dublin", "Dublin",
     "Some Avenue", "", "Dublin", "dublin--dublin--some-avenue"),
    ("12 Ballymahon Road, Athlone", "Westmeath",
     "Ballymahon Road", "", "Athlone", "westmeath--athlone--ballymahon-road"),
    # Dublin postal districts, including a part that only contains one.
    ("12 Some Road, Tallaght Dublin 24", "Dublin",
     "Some Road", "", "Dublin 24", "dublin--dublin-24--some-road"),
    ("3 Some Street, Dublin 6W", "Dublin",
     "Some Street", "", "Dublin 6W", "dublin--dublin-6w--some-street"),
    # Nothing in the gazetteer -> town "" (the app shows "Other"); the
    # unrecognised part stays in `area` so it can be fixed by hand later.
    ("MOYVORE, MILLINGAR, CO WESTMEATH", "Westmeath",
     "Moyvore", "Millingar", "", "westmeath--unknown--moyvore"),
    ("27 North Priory, Navan Road", "Dublin",
     "Navan Road", "", "", "dublin--unknown--navan-road"),
    # "<name> Town" / "<name> City" spellings resolve to the bare name.
    ("4 Main Street, Wicklow Town", "Wicklow",
     "Main Street", "", "Wicklow", "wicklow--wicklow--main-street"),
    ("2 Quay Road, Roscommon Town", "Roscommon",
     "Quay Road", "", "Roscommon", "roscommon--roscommon--quay-road"),
    # Estate/townland to the left of the town stays in `area`.
    ("121 SLI AN CHOISTE, MONKSLAND, ATHLONE", "Roscommon",
     "Sli an Choiste", "Monksland", "Athlone", "roscommon--athlone--sli-an-choiste"),
    ("5 The Glen, Coosan, Athlone", "Westmeath",
     "The Glen", "Coosan", "Athlone", "westmeath--athlone--the-glen"),
    # A village of another county that is not a post town is not a town here.
    ("12 Some Estate, Ardmore, Co. Westmeath", "Westmeath",
     "Some Estate", "Ardmore", "", "westmeath--unknown--some-estate"),
    ("12 Some Estate, Ardmore, Co. Waterford", "Waterford",
     "Some Estate", "", "Ardmore", "waterford--ardmore--some-estate"),
)

# The gazetteer selftests run against the shipped JSON, not a fixture: the
# file is part of the contract.
GAZETTEER_CASES = (
    ("westmeath", "athlone", "Athlone"),
    ("roscommon", "athlone", "Athlone"),
    ("westmeath", "athlone town", "Athlone"),
    ("wicklow", "wicklow town", "Wicklow"),
    ("cork", "cork city", "Cork"),
    ("dublin", "tallaght dublin 24", "Dublin 24"),
    ("dublin", "dublin 6w", "Dublin 6W"),
    ("dublin", "dublin6", "Dublin 6"),
    ("dublin", "dublin 99", ""),
    # Cross-county names only resolve when they are Eircode post towns.
    ("roscommon", "athlone", "Athlone"),
    ("roscommon", "galway", "Galway"),
    ("westmeath", "ardmore", ""),
    ("westmeath", "aglish", ""),
    ("westmeath", "athboy", ""),
    ("waterford", "ardmore", "Ardmore"),
    ("westmeath", "millingar", ""),
    ("westmeath", "cartrontroy", ""),
    ("dublin", "navan road", ""),
    ("westmeath", "", ""),
)


# Minimal stand-in for the app schema, enough to exercise the cleanup SQL.
SELFTEST_SCHEMA = """
create table meta (key text primary key, value text not null);
create table streets (select_key text primary key, county text not null default '', town text not null default '',
  area text not null default '', street_grade text not null default 'Watch', source text not null default 'manual',
  updated_by text, updated_at text, ppr_count_3y integer, ppr_median_3y real, ppr_p25_3y real, ppr_p75_3y real,
  ppr_latest_date text, data text not null default '{}');
create table ppr (id text primary key, street_key text not null, county text not null default '',
  town text not null default '', area text not null default '', street_name text not null default '',
  address text not null default '', eircode text not null default '', date text not null, price real not null default 0,
  not_full_market integer not null default 0, vat_exclusive integer not null default 0, is_new integer not null default 0,
  size_desc text not null default '', bedrooms text not null default 'unknown', notes text not null default '',
  source text not null default 'ppr', created_by text, created_at text);
create table ppr_national (id text primary key, county text not null, date text not null, price real not null,
  not_full_market integer not null, vat_exclusive integer not null, is_new integer not null);
create table listings (id text primary key, street_key text not null);
create table street_distances (street_key text not null, poi_id text not null);
"""


def selftest_db(streets: Sequence[tuple[str, str, str, Any]], sales: Sequence[tuple[str, str, str, str, str]]) -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.executescript(SELFTEST_SCHEMA)
    conn.executemany(
        "insert into streets (select_key, county, source, updated_by) values (?, ?, ?, ?)", streets
    )
    conn.executemany(
        "insert into ppr (id, street_key, county, date, source) values (?, ?, ?, ?, ?)", sales
    )
    conn.executemany("insert into ppr_national values (?, ?, ?, 0, 0, 0, 0)",
                     [(sale[0], sale[2], sale[3]) for sale in sales])
    return conn


def check_db_rules(check: Any) -> None:
    """Cleanup SQL: county scoping and the "never orphan a user row" guards."""
    def fixture() -> sqlite3.Connection:
        return selftest_db(
            streets=[
                ("westmeath--athlone--plain", "Westmeath", "ppr", None),
                ("westmeath--athlone--edited", "Westmeath", "ppr", "user-1"),
                ("westmeath--athlone--listed", "Westmeath", "ppr", None),
                ("westmeath--athlone--routed", "Westmeath", "ppr", None),
                ("westmeath--athlone--sampled", "Westmeath", "ppr", None),
                ("westmeath--athlone--curated", "Westmeath", "seed", None),
                ("dublin--lucan--plain", "Dublin", "ppr", None),
            ],
            sales=[
                ("ppr-w1", "westmeath--athlone--plain", "Westmeath", "2024-01-01", "ppr"),
                ("ppr-w2", "westmeath--athlone--sampled", "Westmeath", "2024-02-01", "ppr"),
                ("man-w1", "westmeath--athlone--sampled", "Westmeath", "2024-03-01", "manual"),
                ("ppr-d1", "dublin--lucan--plain", "Dublin", "2024-01-01", "ppr"),
                ("seed-d1", "dublin--lucan--plain", "Dublin", "2024-04-01", "seed"),
            ],
        )

    def keys(conn: sqlite3.Connection) -> set[str]:
        return {row[0] for row in conn.execute("select select_key from streets")}

    def ids(conn: sqlite3.Connection) -> set[str]:
        return {row[0] for row in conn.execute("select id from ppr")}

    conn = fixture()
    conn.execute("insert into listings values ('l1', 'westmeath--athlone--listed')")
    conn.execute("insert into street_distances values ('westmeath--athlone--routed', 'tus')")
    only_westmeath = CountyFilter(frozenset({"westmeath"}), ("Westmeath",))
    deleted_ppr, deleted_streets = clear_imported_data(conn, only_westmeath)
    check("--county delete: imported sales removed", deleted_ppr, 2)
    check("--county delete: placeholders removed", deleted_streets, 1)
    check("--county delete: other counties untouched", ids(conn), {"man-w1", "ppr-d1", "seed-d1"})
    check(
        "--county delete: protected streets kept",
        keys(conn),
        {
            "westmeath--athlone--edited", "westmeath--athlone--listed", "westmeath--athlone--routed",
            "westmeath--athlone--sampled", "westmeath--athlone--curated", "dublin--lucan--plain",
        },
    )

    conn = fixture()
    clear_imported_data(conn, None)
    check("nationwide delete: only user sales survive", ids(conn), {"man-w1", "seed-d1"})
    # dublin--lucan--plain still carries a seed sale, so it must not be dropped.
    check(
        "nationwide delete: streets backing user sales survive",
        keys(conn),
        {"westmeath--athlone--edited", "westmeath--athlone--sampled", "westmeath--athlone--curated",
         "dublin--lucan--plain"},
    )

    conn = fixture()
    clear_month(conn, "2024-01", only_westmeath, national=True)
    check("--county month delete: ppr", ids(conn), {"ppr-w2", "man-w1", "ppr-d1", "seed-d1"})
    check(
        "--county month delete: ppr_national",
        {row[0] for row in conn.execute("select id from ppr_national")},
        {"ppr-w2", "man-w1", "ppr-d1", "seed-d1"},
    )
    conn = fixture()
    clear_month(conn, "2024-01", None, national=True)
    check("nationwide month delete", ids(conn), {"ppr-w2", "man-w1", "seed-d1"})

    # Stats window is anchored at the newest sale but never in the future.
    conn = fixture()
    conn.execute("insert into ppr (id, street_key, county, date, source) values ('f1', 'x', 'Westmeath', '2099-01-01', 'manual')")
    today_cutoff = conn.execute("select date(date('now'), '-36 months')").fetchone()[0]
    check("cutoff clamped to today", conn.execute(CUTOFF_SQL).fetchone()[0], today_cutoff)
    conn.execute("delete from ppr where id = 'f1'")
    check("cutoff follows newest sale", conn.execute(CUTOFF_SQL).fetchone()[0], "2021-04-01")
    conn.execute("delete from ppr")
    check("cutoff on an empty table", conn.execute(CUTOFF_SQL).fetchone()[0], None)

    # meta helpers stay JSON-encoded like lib/db.ts.
    conn = fixture()
    check("national maintained before the full import", maintains_national(conn), True)
    set_meta(conn, "pprCatalog", "nationwide-v1")
    check("meta round-trip", conn.execute("select value from meta where key = 'pprCatalog'").fetchone()[0], '"nationwide-v1"')
    check("national retired once the catalog is nationwide", maintains_national(conn), False)
    set_meta(conn, "pprImportInProgress", "2026-08-17T00:00:00.000Z")
    check("in-progress flag readable", get_meta(conn, "pprImportInProgress"), "2026-08-17T00:00:00.000Z")
    clear_meta(conn, "pprImportInProgress")
    check("in-progress flag cleared", get_meta(conn, "pprImportInProgress"), None)


    check("county filter canonicalises", county_clause(CountyFilter(frozenset({"cork"}), ("Cork",))),
          (" and county in (?)", ["Cork"]))
    check("no filter, no clause", county_clause(None), ("", []))


def run_selftest() -> int:
    failures: list[str] = []

    checked = [0]

    def check(label: str, actual: Any, expected: Any) -> None:
        checked[0] += 1
        if actual != expected:
            failures.append(f"{label}: got {actual!r}, want {expected!r}")

    for value, expected in SLUG_CASES:
        check(f"slug({value!r})", slugify(value), expected)
    for county, town, name, expected in KEY_CASES:
        check(f"key({county!r},{town!r},{name!r})", build_street_key(county, town, name), expected)

    check("titleCase('CARTRONTROY')", title_case("CARTRONTROY"), "Cartrontroy")
    check("titleCase('dublin 15')", title_case("dublin 15"), "Dublin 15")
    check("canonicalCounty('co. westmeath')", canonical_county("co. westmeath"), "Westmeath")

    gaz = load_gazetteer()
    check("gazetteer counties", len(gaz.by_county), 26)
    check("gazetteer non-empty", gaz.size > 1000, True)
    check("gazetteer post towns", len(gaz.post_towns) > 100, True)
    check("underscore keys are not counties", [c for c in gaz.by_county if c.startswith("_")], [])
    for county_norm, part_norm, expected in GAZETTEER_CASES:
        check(f"town({county_norm!r},{part_norm!r})", gazetteer_town(gaz, county_norm, part_norm), expected)
    check("locality: athlone", is_gazetteer_locality(gaz, "athlone"), True)
    check("locality: moyvore", is_gazetteer_locality(gaz, "moyvore"), False)

    for address, county, street, area, town, key in ADDRESS_CASES:
        county_norm = normalize_text(county)
        parsed = parse_address(address, county, county_norm, gaz)
        check(f"street({address!r})", parsed.street, street)
        check(f"area({address!r})", parsed.area, area)
        check(f"town({address!r})", parsed.town, town)
        check(f"key({address!r})", build_street_key(county, parsed.town, parsed.street), key)

    # Quantiles must match PprRepository.quantile exactly.
    check("quantile([], .5)", quantile([], 0.5), None)
    check("quantile([1,2,3,4], .25)", quantile([1.0, 2.0, 3.0, 4.0], 0.25), 1.75)
    check("quantile([1,2,3,4], .5)", quantile([1.0, 2.0, 3.0, 4.0], 0.5), 2.5)
    check("quantile([1,2,3,4], .75)", quantile([1.0, 2.0, 3.0, 4.0], 0.75), 3.25)
    check("quantile([5], .5)", quantile([5.0], 0.5), 5.0)

    check(
        "ppr id",
        make_ppr_id("2010-01-01", "5 Braemor Drive, Churchtown, Co.Dublin", "Dublin", 343000.0),
        "ppr-" + hashlib.sha1(
            "2010-01-01|5 Braemor Drive, Churchtown, Co.Dublin|Dublin|343000.00".encode("utf-8")
        ).hexdigest()[:16],
    )

    check_db_rules(check)

    for failure in failures:
        print(f"FAIL {failure}")
    print(f"selftest: {checked[0] - len(failures)} checks passed, {len(failures)} failed")
    return 1 if failures else 0


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import Irish PPR sales into the HomeCompass SQLite database.")
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV, help="Path to PPR-ALL.csv (--full)")
    parser.add_argument(
        "--db", type=Path, default=DEFAULT_DB,
        help="Path to the SQLite database (default: $SQLITE_DB_PATH, else ROOT/data/athlone-home-assistant.sqlite)",
    )
    parser.add_argument("--full", action="store_true", help="Nationwide full import (rebuilds every imported row)")
    parser.add_argument(
        "--download",
        action="store_true",
        help="Download monthly CSVs from propertypriceregister.ie instead of reading --csv",
    )
    parser.add_argument("--months", type=int, default=3, help="How many recent months to download (default 3)")
    parser.add_argument(
        "--allow-missing-months",
        action="store_true",
        help="--full --download only: import even when a closed month could not be downloaded",
    )
    parser.add_argument(
        "--county",
        action="append",
        default=None,
        help="Only import this county. Can be repeated. Default: every county.",
    )
    parser.add_argument("--dry-run", action="store_true", help="--full only: parse and report, write nothing")
    parser.add_argument("--selftest", action="store_true", help="Run the slug / address assertions and exit")
    parser.add_argument(
        "--rebuild-fts",
        action="store_true",
        help="--full only: drop the FTS triggers for the bulk load and rebuild both indexes afterwards "
        "(the triggers cost ~15%% of the run; only worth it on a slow disk)",
    )
    parser.add_argument("--json", action="store_true", help="Print a machine-readable JSON summary as the last line")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.selftest:
        raise SystemExit(run_selftest())

    def log(message: str) -> None:
        print(message, file=sys.stderr, flush=True)

    if args.full:
        summary = run_full(args, log)
        if args.json:
            print(json.dumps(summary))
        elif not args.dry_run:
            print(
                f"Full import: {summary['rows']} sales, {summary['streets']} streets "
                f"({summary['newStreets']} new) in {summary['seconds']}s"
            )
        return

    if not args.download:
        raise SystemExit("nothing to do: pass --full (CSV import), --download (monthly refresh) or --selftest")

    summary = run_download(args, log)
    if args.json:
        print(json.dumps(summary))
    else:
        print(
            f"Refreshed months {summary['months']}: {summary['nationalRows']} national rows, "
            f"{summary['comparablesRows']} comparables, {summary['newStreets']} new streets"
        )


if __name__ == "__main__":
    main()
