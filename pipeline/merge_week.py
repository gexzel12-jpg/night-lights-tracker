"""Combine the shard outputs for a week into data/weeks/<week>.json and the global preview image.

  python pipeline/merge_week.py --week 2026-W50
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import PRODUCT, CACHE, DATA, PREVIEW_FACTOR, SITE_DATA, TILE_PX, iso_week_days, load_sites, r, write_json  # noqa: E402
from zones import countries  # noqa: E402

FIELDS = ("land_km2", "obs_km2", "light", "clear_km2_nights", "possible_km2_nights")
PX = TILE_PX // PREVIEW_FACTOR


def merge(week: str, partial: Path) -> dict:
    shards = sorted((partial / week).glob("shard-*.npz"))
    if not shards:
        raise SystemExit(f"No shard files for {week} in {partial / week}")
    n = len(countries()) + 1
    acc = {k: np.zeros(n) for k in FIELDS}
    sites = load_sites()
    sacc = {k: np.zeros(len(sites)) for k in FIELDS}
    days_available, tiles_total, tiles_done = 0, 0, 0
    preview = np.full((18 * PX, 36 * PX), np.nan, np.float32)
    for s in shards:
        z = np.load(s)
        for k in FIELDS:
            acc[k] += z[k]
            if "site_" + k in z.files and len(z["site_" + k]) == len(sites):
                sacc[k] += z["site_" + k]
        days_available = max(days_available, int(z["days_available"]))
        tiles_total = max(tiles_total, int(z["tiles_total"]))
        tiles_done += int(z["tiles_done"])
        for key in z.files:
            if key.startswith("preview_"):
                h, v = int(key[9:11]), int(key[12:14])
                preview[v * PX:(v + 1) * PX, h * PX:(h + 1) * PX] = z[key].astype(np.float32)

    if tiles_done == 0:
        raise SystemExit(f"{week}: NASA had no tiles for this week yet (0/7 days found), so nothing "
                         "was published. The site keeps its previous data.")

    rows = {}
    for i, c in enumerate(countries(), 1):
        if acc["land_km2"][i] <= 0:
            continue
        rows[c["code"]] = [r(acc[k][i], 3) for k in FIELDS]
    site_rows = {s["id"]: [r(sacc[k][i], 3) for k in FIELDS] for i, s in enumerate(sites) if sacc["land_km2"][i] > 0}
    days = iso_week_days(week)
    out = {
        "week": week,
        "product": PRODUCT,
        "start": days[0].isoformat(),
        "end": days[-1].isoformat(),
        "days_available": days_available,
        "tiles_total": tiles_total,
        "tiles_done": tiles_done,
        "fields": list(FIELDS),
        "countries": rows,
        "sites": site_rows,
    }
    write_json(DATA / "weeks" / f"{week}.json", out)
    if week >= max([p.stem for p in (DATA / "weeks").glob("*.json")], default=week):
        save_preview(preview, SITE_DATA / "lights.png")           # newest week, full detail
    save_preview(preview, SITE_DATA / "lights" / f"{week}.png", factor=2)  # for the map's week slider
    print(f"{week}: {len(rows)} countries, {tiles_done}/{tiles_total} tiles, {days_available}/7 days")
    return out


def save_preview(grid: np.ndarray, path: Path, factor: int = 1) -> None:
    """Log-scaled radiance as a warm sodium-light ramp, transparent where dark or unobserved."""
    g = np.nan_to_num(grid, nan=0.0)
    if factor > 1:
        h, w = g.shape
        g = g[: h // factor * factor, : w // factor * factor].reshape(h // factor, factor, w // factor, factor).mean(axis=(1, 3))
    t = np.clip(np.log10(1 + g) / np.log10(1 + 60.0), 0, 1)  # 60 nW/cm^2/sr ~ bright city core
    rgba = np.zeros(g.shape + (4,), np.uint8)
    rgba[..., 0] = (255 * np.clip(t * 1.6, 0, 1)).astype(np.uint8)
    rgba[..., 1] = (255 * np.clip(t * 1.25 - 0.1, 0, 1)).astype(np.uint8)
    rgba[..., 2] = (255 * np.clip(t * 1.4 - 0.55, 0, 1)).astype(np.uint8)
    rgba[..., 3] = (255 * np.clip(t * 2.2, 0, 1)).astype(np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, "RGBA").save(path, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", required=True)
    ap.add_argument("--partial", type=Path, default=CACHE / "partial")
    a = ap.parse_args()
    merge(a.week, a.partial)


if __name__ == "__main__":
    main()
