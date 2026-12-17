"""Country masks on the Black Marble tile grid (rasterized once per tile, then cached)."""
from __future__ import annotations

import json
import urllib.request
from functools import lru_cache

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin

from common import BOUNDARIES, BOUNDARIES_URL, CACHE, PX_DEG, TILE_DEG, TILE_PX, tile_origin

ZONE_VERSION = "ne10m-v1"


def _bbox(geom) -> tuple[float, float, float, float]:
    xs, ys = [], []

    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for x in c:
                walk(x)

    walk(geom["coordinates"])
    return min(xs), min(ys), max(xs), max(ys)


@lru_cache(maxsize=1)
def countries() -> list[dict]:
    """[{code, name, continent, region, pop, geom, bbox}] for every Natural Earth country."""
    if not BOUNDARIES.exists():
        BOUNDARIES.parent.mkdir(parents=True, exist_ok=True)
        print("Downloading Natural Earth boundaries...", flush=True)
        urllib.request.urlretrieve(BOUNDARIES_URL, BOUNDARIES)
    data = json.loads(BOUNDARIES.read_text())
    out = []
    for f in data["features"]:
        p = f["properties"]
        if f.get("geometry") is None:
            continue
        out.append({
            "code": p["ADM0_A3"],
            "name": p.get("NAME_EN") or p["NAME"],
            "continent": p.get("CONTINENT"),
            "region": p.get("SUBREGION"),
            "pop": p.get("POP_EST"),
            "geom": f["geometry"],
            "bbox": _bbox(f["geometry"]),
        })
    out.sort(key=lambda c: c["code"])
    return out


def tile_zones(h: int, v: int) -> np.ndarray:
    """int16 grid: 0 = no country (ocean), k = countries()[k-1]."""
    path = CACHE / "zones" / ZONE_VERSION / f"h{h:02d}v{v:02d}.npz"
    if path.exists():
        return np.load(path)["z"]
    west, north = tile_origin(h, v)
    east, south = west + TILE_DEG, north - TILE_DEG
    shapes = [
        (c["geom"], i + 1)
        for i, c in enumerate(countries())
        if not (c["bbox"][2] < west or c["bbox"][0] > east or c["bbox"][3] < south or c["bbox"][1] > north)
    ]
    if shapes:
        z = rasterize(
            shapes,
            out_shape=(TILE_PX, TILE_PX),
            transform=from_origin(west, north, PX_DEG, PX_DEG),
            fill=0,
            dtype="int16",
        )
    else:
        z = np.zeros((TILE_PX, TILE_PX), np.int16)
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, z=z)
    return z
