"""Turn NASA's monthly global NO2 maps into one small table per country and industrial site.

For each month and place this stores
  level  mean tropospheric NO2 (10^15 molecules/cm^2)
  yoy    change on the same month a year earlier, using only cells seen in both months, so cloud
         or snow hiding different places in the two years doesn't look like a change
  cov    share of the place's cells used for yoy

Countries are measured over their lit cells (cities and industry, taken from the night lights
picture), because averaging in empty land buries the signal under background NO2. Countries with
too few lit cells use all their land. Sites use a circle of at least 25 km, sea included.

  python pipeline/no2_import.py      # writes data/no2/monthly.json and data/no2/map.png
"""
from __future__ import annotations

import sys
from concurrent.futures import ThreadPoolExecutor

import h5py
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin

from common import DATA, KM_PER_DEG, SITE_DATA, load_sites, r, write_json
from no2_source import download, list_months
from zones import countries

MIN_OBS = 3          # satellite passes a cell needs in a month
MIN_CELLS = 5        # lit cells a country needs before the lit mask is used
MIN_SITE_KM = 25     # 0.1 degree cells are ~11 km, so smaller circles hold too few of them
LIT = 90             # brightness (0-255) in the lights pictures that counts as lit
UNIT = 1e15


def read(path) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(latitude, longitude, NO2 with unseen cells as NaN), north at the top."""
    with h5py.File(path) as f:
        lat, lon = f["Latitude"][:].astype(float), f["Longitude"][:].astype(float)
        no2, obs = f["Tropospheric_NO2"][:], f["Number_obs"][:]
    no2 = np.where((no2 > -900) & (obs >= MIN_OBS), no2 / UNIT, np.nan).astype("float32")
    if lat[0] < lat[-1]:
        lat, no2 = lat[::-1], no2[::-1]
    path.unlink()  # 40 MB each; keep the runner's disk free
    return lat, lon, no2


def lit_mask(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    """Cells lit in a typical month: the median of the last two years' monthly lights pictures, so
    one cloudy week can't hide a city and one auroral week can't light up empty land."""
    pictures = sorted((SITE_DATA / "lights" / "m").glob("*.webp"))[-24:]
    glow = np.median(np.stack([np.asarray(Image.open(p).convert("RGBA"))[..., 3] for p in pictures]), axis=0)
    h, w = glow.shape
    rows = np.clip(((90 - lat) / 180 * h).astype(int), 0, h - 1)
    cols = np.clip(((lon + 180) / 360 * w).astype(int), 0, w - 1)
    return glow[np.ix_(rows, cols)] >= LIT


def places(lat: np.ndarray, lon: np.ndarray) -> dict[tuple[str, str], tuple[np.ndarray, np.ndarray]]:
    """(group, code) -> (flat cell indexes, cell area weights)."""
    step_y, step_x = abs(lat[1] - lat[0]), lon[1] - lon[0]
    grid = rasterize([(c["geom"], i + 1) for i, c in enumerate(countries())],
                     out_shape=(len(lat), len(lon)), fill=0, dtype="int16",
                     transform=from_origin(lon[0] - step_x / 2, lat[0] + step_y / 2, step_x, step_y)).ravel()
    lit = lit_mask(lat, lon).ravel()
    area = np.repeat(np.cos(np.radians(lat)), len(lon))
    order = np.argsort(grid, kind="stable")
    bounds = np.searchsorted(grid[order], np.arange(len(countries()) + 2))
    out = {}
    for i, c in enumerate(countries()):
        cells = order[bounds[i + 1]:bounds[i + 2]]
        bright = cells[lit[cells]]
        cells = bright if len(bright) >= MIN_CELLS else cells
        if len(cells):
            out[("countries", c["code"])] = (cells, area[cells])
    for s in load_sites():
        km = max(s["radius_km"], MIN_SITE_KM)
        dy = (lat - s["lat"])[:, None] * KM_PER_DEG
        dx = (lon - s["lon"])[None, :] * KM_PER_DEG * np.cos(np.radians(s["lat"]))
        cells = np.flatnonzero((dx ** 2 + dy ** 2 <= km ** 2).ravel())
        out[("sites", s["id"])] = (cells, area[cells])
    return out


def mean(values: np.ndarray, weights: np.ndarray, ok: np.ndarray) -> float | None:
    return float((values[ok] * weights[ok]).sum() / weights[ok].sum()) if ok.any() else None


def save_map(grid: np.ndarray, lat: np.ndarray, lon: np.ndarray) -> None:
    """World picture (equirectangular, 1440 x 720, transparent where clean) of the given NO2 grid."""
    w, h = 1440, 720
    ys = 90 - (np.arange(h) + 0.5) * 180 / h
    xs = -180 + (np.arange(w) + 0.5) * 360 / w
    rows = np.abs(lat[None, :] - ys[:, None]).argmin(axis=1)
    cols = np.abs(lon[None, :] - xs[:, None]).argmin(axis=1)
    v = np.nan_to_num(grid[np.ix_(rows, cols)])
    v[(ys > lat.max()) | (ys < lat.min())] = 0
    t = np.clip((v - 0.8) / 9, 0, 1) ** 0.6
    low, high = np.array([40, 160, 170]), np.array([214, 250, 244])
    rgba = np.zeros((h, w, 4), "uint8")
    rgba[..., :3] = low * (1 - t[..., None]) + high * t[..., None]
    rgba[..., 3] = t * 240
    Image.fromarray(rgba).save(DATA / "no2" / "map.png")


def main() -> None:
    files = list_months()
    months = sorted(files)
    with ThreadPoolExecutor(6) as pool:
        loaded = dict(zip(months, pool.map(lambda m: read(download(files[m]["url"])), months)))
    lat, lon, _ = loaded[months[0]]
    if any(len(g[0]) != len(lat) or len(g[1]) != len(lon) for g in loaded.values()):
        sys.exit("The NO2 maps don't all share one grid.")
    flat = {m: g[2].ravel() for m, g in loaded.items()}
    where = places(lat, lon)
    out = {"source": "HAQAST Sentinel-5P TROPOMI NO2, monthly 0.1 degree (NASA GES DISC)", "unit": "1e15 molecules/cm2",
           "months": months, "files": [files[m]["url"].rsplit("/", 1)[-1] for m in months],
           "countries": {}, "sites": {}}
    for (group, code), (cells, area) in where.items():
        level, yoy, cov = [], [], []
        for m in months:
            now = flat[m][cells]
            level.append(r(mean(now, area, np.isfinite(now)), 4))
            prev = flat.get(f"{int(m[:4]) - 1}{m[4:]}")
            if prev is None:
                yoy.append(None); cov.append(None)
                continue
            prev = prev[cells]
            both = np.isfinite(now) & np.isfinite(prev)
            a, b = mean(now, area, both), mean(prev, area, both)
            yoy.append(r(a / b - 1, 4) if a is not None and b and b > 0 else None)
            cov.append(r(area[both].sum() / area.sum(), 3))
        out[group][code] = {"cells": int(len(cells)), "level": level, "yoy": yoy, "cov": cov}
    write_json(DATA / "no2" / "monthly.json", out)
    with np.errstate(all="ignore"):
        save_map(np.nanmean(np.stack([loaded[m][2] for m in months[-12:]]), axis=0), lat, lon)
    print(len(months), "months,", len(out["countries"]), "countries,", len(out["sites"]), "sites")


if __name__ == "__main__":
    main()
