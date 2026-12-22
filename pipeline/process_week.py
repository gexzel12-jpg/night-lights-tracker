"""Process one ISO week of Black Marble tiles into per-country partial sums.

The globe is split into shards (tiles where h % N == k) so GitHub Actions can run them in
parallel. Each shard writes partial/<week>/shard-<k>.npz; merge_week.py combines them.

  python pipeline/process_week.py --week 2026-W50 --shard 0/8
  python pipeline/process_week.py --week 2026-W50 --shard 0/1 --local tests/fixtures   # offline
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
import time
import warnings
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (CACHE, KM_PER_DEG, PREVIEW_FACTOR, PRODUCT, PX_DEG, TILE_PX, iso_week_days,  # noqa: E402
                    load_sites, tile_origin, tile_pixel_area_km2)
from tiles import WeekComposite, read_clear_radiance  # noqa: E402
from zones import countries, tile_zones  # noqa: E402

TILE_RE = re.compile(r"\.A(\d{7})\.h(\d{2})v(\d{2})\.")


class LaadsSource:
    def __init__(self):
        import laads
        self.laads = laads

    def listing(self, day: dt.date) -> dict[tuple[int, int], str]:
        return self.laads.list_day(day, strict=True)

    def fetch(self, day: dt.date, url: str) -> Path | None:
        return self.laads.download(day, url)

    def release(self, path: Path) -> None:
        path.unlink(missing_ok=True)  # keep runner disk small


class LocalSource:
    """Read already-downloaded .h5 files from a folder (tests, or a manual bulk download)."""

    def __init__(self, folder: Path):
        self.files: dict[tuple[str, int, int], Path] = {}
        for p in Path(folder).glob("*.h5"):
            m = TILE_RE.search(p.name)
            if m:
                self.files[(m.group(1), int(m.group(2)), int(m.group(3)))] = p

    def listing(self, day: dt.date):
        key = f"{day.year}{day.timetuple().tm_yday:03d}"
        return {(h, v): p.name for (d, h, v), p in self.files.items() if d == key}

    def fetch(self, day, name):
        m = TILE_RE.search(name)
        return self.files.get((m.group(1), int(m.group(2)), int(m.group(3))))

    def release(self, path):
        pass


def block_mean(a: np.ndarray, f: int) -> np.ndarray:
    n = a.shape[0] // f
    b = a.reshape(n, f, n, f)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN blocks are expected
        return np.nanmean(b, axis=(1, 3))


def site_windows(h: int, v: int, sites: list[dict]):
    """Yield (site index, row slice, col slice, circle mask) for sites whose circle touches tile hXXvYY."""
    west, north = tile_origin(h, v)
    for i, s in enumerate(sites):
        dlat = s["radius_km"] / KM_PER_DEG
        dlon = dlat / max(np.cos(np.radians(s["lat"])), 0.05)
        r0 = int(np.floor((north - (s["lat"] + dlat)) / PX_DEG)); r1 = int(np.ceil((north - (s["lat"] - dlat)) / PX_DEG))
        c0 = int(np.floor((s["lon"] - dlon - west) / PX_DEG)); c1 = int(np.ceil((s["lon"] + dlon - west) / PX_DEG))
        r0, r1, c0, c1 = max(r0, 0), min(r1, TILE_PX), max(c0, 0), min(c1, TILE_PX)
        if r0 >= r1 or c0 >= c1:
            continue
        lat = north - (np.arange(r0, r1) + 0.5) * PX_DEG
        lon = west + (np.arange(c0, c1) + 0.5) * PX_DEG
        dy = (lat[:, None] - s["lat"]) * KM_PER_DEG
        dx = (lon[None, :] - s["lon"]) * KM_PER_DEG * np.cos(np.radians(s["lat"]))
        mask = dx * dx + dy * dy <= s["radius_km"] ** 2
        if mask.any():
            yield i, slice(r0, r1), slice(c0, c1), mask


def process(week: str, shard: int, nshards: int, source, out_dir: Path, workers: int = 4,
            only: set[tuple[int, int]] | None = None) -> Path:
    """Measure one shard of a week. `only` limits the run to those tiles (used by backfill_site.py)."""
    days = iso_week_days(week)
    listings = {d: source.listing(d) for d in days}
    days_available = sum(1 for d in days if listings[d])
    tiles = sorted({t for lst in listings.values() for t in lst})
    mine = [t for t in tiles if t[0] % nshards == shard and (only is None or t in only)]
    print(f"{week}: {days_available}/7 days published, {len(tiles)} tiles, shard {shard}/{nshards} -> {len(mine)} tiles",
          flush=True)

    n = len(countries()) + 1
    acc = {k: np.zeros(n) for k in ("land_km2", "obs_km2", "light", "clear_km2_nights", "possible_km2_nights")}
    sites = load_sites()
    sacc = {k: np.zeros(len(sites)) for k in acc}
    previews = {}
    pool = ThreadPoolExecutor(workers)

    for i, (h, v) in enumerate(mine, 1):
        t0 = time.time()
        jobs = [(d, listings[d][(h, v)]) for d in days if (h, v) in listings[d]]
        comp = WeekComposite()
        for path in pool.map(lambda j: source.fetch(*j), jobs):
            if path is None:
                continue
            try:
                comp.add(read_clear_radiance(path))
            except Exception as e:  # a corrupt file should not sink the whole week
                print(f"  skip {path.name}: {e}", flush=True)
            finally:
                source.release(path)
        if comp.files == 0:
            continue

        zones = tile_zones(h, v)
        area = np.broadcast_to(tile_pixel_area_km2(v), (TILE_PX, TILE_PX))
        mean = comp.mean()
        seen = np.isfinite(mean)
        z = zones.ravel()
        a = area.ravel()
        acc["land_km2"] += np.bincount(z, a, n)
        acc["obs_km2"] += np.bincount(z, np.where(seen, area, 0).ravel(), n)
        acc["light"] += np.bincount(z, np.where(seen, mean * area, 0).ravel(), n)
        acc["clear_km2_nights"] += np.bincount(z, (comp.nights * area).ravel(), n)
        acc["possible_km2_nights"] += np.bincount(z, (comp.files * area).ravel(), n)
        for si, rs, cs, circle in site_windows(h, v, sites):
            land = circle & (zones[rs, cs] > 0)  # count land only: ports sit half in the sea
            a_ = area[rs, cs] * land
            s_seen = seen[rs, cs] & land
            sacc["land_km2"][si] += a_.sum()
            sacc["obs_km2"][si] += (area[rs, cs] * s_seen).sum()
            sacc["light"][si] += np.where(s_seen, mean[rs, cs] * area[rs, cs], 0).sum()
            sacc["clear_km2_nights"][si] += (comp.nights[rs, cs] * a_).sum()
            sacc["possible_km2_nights"][si] += comp.files * a_.sum()
        previews[f"h{h:02d}v{v:02d}"] = block_mean(mean, PREVIEW_FACTOR).astype(np.float16)
        print(f"  [{i}/{len(mine)}] h{h:02d}v{v:02d}: {comp.files} nights, "
              f"{seen.mean():.0%} pixels seen, {time.time() - t0:.0f}s", flush=True)

    out = out_dir / week / f"shard-{shard}.npz"
    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, days_available=days_available, tiles_total=len(tiles), tiles_done=len(previews),
                        **acc, **{"site_" + k: v for k, v in sacc.items()}, **{"preview_" + k: p for k, p in previews.items()})
    print(f"wrote {out}", flush=True)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", required=True, help="ISO week, e.g. 2026-W50")
    ap.add_argument("--shard", default="0/1", help="k/N: process tiles with h %% N == k")
    ap.add_argument("--local", type=Path, help="read .h5 files from this folder instead of LAADS")
    ap.add_argument("--out", type=Path, default=CACHE / "partial")
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    k, nshards = map(int, a.shard.split("/"))
    source = LocalSource(a.local) if a.local else LaadsSource()
    process(a.week, k, nshards, source, a.out, a.workers)


if __name__ == "__main__":
    main()
