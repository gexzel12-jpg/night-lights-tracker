"""Shared settings and helpers for the night lights pipeline."""
from __future__ import annotations

import datetime as dt
import json
import math
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get("NL_CACHE", ROOT / ".cache"))
DATA = Path(os.environ.get("NL_DATA", ROOT / "data"))            # weekly country tables (committed)
SITE_DATA = Path(os.environ.get("NL_SITE_DATA", ROOT / "site" / "data"))

# NASA Black Marble, VIIRS/NPP daily nighttime lights, Collection 2 (archive set 5200).
# Archives are tried in order for each day: the standard archive is final but runs ~6 weeks
# behind; the near-real-time (NRT) archive has the last ~10 days only. Recent weeks therefore
# come from NRT and can be replaced by the standard product later with the backfill job.
ARCHIVES = [
    ("standard", "https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200", "VNP46A2"),
    ("nrt", "https://nrt3.modaps.eosdis.nasa.gov/archive/allData/5200", "VNP46A2_NRT"),
]
PRODUCT = "VNP46A2"  # file name prefix shared by both archives

# Black Marble tiles: 10 x 10 degrees, 2400 x 2400 pixels of 15 arc-seconds.
TILE_PX = 2400
TILE_DEG = 10.0
PX_DEG = TILE_DEG / TILE_PX
KM_PER_DEG = 111.32

# Boundaries: Natural Earth 1:10m countries (public domain).
BOUNDARIES_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/"
    "geojson/ne_10m_admin_0_countries.geojson"
)
BOUNDARIES = ROOT / "boundaries" / "ne_10m_admin_0_countries.geojson"

# Industrial sites (ports, factory hubs, energy) measured as circles around a centre point.
SITES = ROOT / "config" / "sites.json"


def load_sites() -> list[dict]:
    return json.loads(SITES.read_text())["sites"] if SITES.exists() else []


# Quality thresholds for a country-week.
GOOD_COVERAGE = 0.70   # share of land area with at least one clear, high-quality night
FAIR_COVERAGE = 0.40

# Downsampling factor for the global preview image (2400 / 20 = 120 px per tile, ~9 km).
PREVIEW_FACTOR = 20


def tile_origin(h: int, v: int) -> tuple[float, float]:
    """Upper-left corner (lon, lat) of tile hXXvYY."""
    return -180.0 + h * TILE_DEG, 90.0 - v * TILE_DEG


def tile_pixel_area_km2(v: int) -> "numpy.ndarray":
    """Area of each pixel row in a tile (km^2), shape (TILE_PX, 1)."""
    import numpy as np

    _, top = tile_origin(0, v)
    lat = top - (np.arange(TILE_PX) + 0.5) * PX_DEG
    side = KM_PER_DEG * PX_DEG
    return (side * side * np.cos(np.radians(lat))).astype("float64")[:, None]


def iso_week_days(week: str) -> list[dt.date]:
    """'2026-W50' -> the seven dates Monday..Sunday."""
    year, w = week.split("-W")
    monday = dt.date.fromisocalendar(int(year), int(w), 1)
    return [monday + dt.timedelta(days=i) for i in range(7)]


def week_of(day: dt.date) -> str:
    y, w, _ = day.isocalendar()
    return f"{y}-W{w:02d}"


def latest_complete_week(today: dt.date | None = None, lag_days: int = 1) -> str:
    """Most recent ISO week whose Sunday is at least `lag_days` old (NRT data lands within a day)."""
    today = today or dt.date.today()
    cutoff = today - dt.timedelta(days=lag_days)
    last_sunday = cutoff - dt.timedelta(days=cutoff.isoweekday() % 7)
    return week_of(last_sunday)


def weeks_between(start: str, end: str) -> list[str]:
    a = iso_week_days(start)[0]
    b = iso_week_days(end)[0]
    out = []
    while a <= b:
        out.append(week_of(a))
        a += dt.timedelta(days=7)
    return out


def same_week_last_year(week: str) -> str:
    """The ISO week 52 weeks earlier (same weekday alignment, same season)."""
    return week_of(iso_week_days(week)[0] - dt.timedelta(weeks=52))


def write_json(path: Path, obj, compact: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w") as f:
        if compact:
            json.dump(obj, f, separators=(",", ":"), allow_nan=False)
        else:
            json.dump(obj, f, indent=1, allow_nan=False)


def r(x, nd=3):
    """Round for JSON; None for missing/non-finite."""
    if x is None or not math.isfinite(x):
        return None
    return round(float(x), nd)
