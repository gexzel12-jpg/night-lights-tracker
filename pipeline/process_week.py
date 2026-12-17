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
from common import CACHE, PREVIEW_FACTOR, PRODUCT, TILE_PX, iso_week_days, tile_pixel_area_km2  # noqa: E402
from tiles import WeekComposite, read_clear_radiance  # noqa: E402
from zones import countries, tile_zones  # noqa: E402

TILE_RE = re.compile(r"\.A(\d{7})\.h(\d{2})v(\d{2})\.")


class LaadsSource:
    def __init__(self):
        import laads
        self.laads = laads

    def listing(self, day: dt.date) -> dict[tuple[int, int], str]:
        return self.laads.list_day(day)

    def fetch(self, day: dt.date, name: str) -> Path | None:
        return self.laads.download(day, name)

    def release(self, path: Path) -> None:
        path.unlink(missing_ok=True)  # keep runner disk small


class LocalSource:
    """Read already-downloaded .h5 files from a folder (tests, or a manual bulk download)."""

    def __init__(self, folder: Path):
        self.files: dict[tuple[str, int, int], Path] = {}
        for p in Path(folder).glob(f"{PRODUCT}*.h5"):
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


def process(week: str, shard: int, nshards: int, source, out_dir: Path, workers: int = 4) -> Path:
    days = iso_week_days(week)
    listings = {d: source.listing(d) for d in days}
    days_available = sum(1 for d in days if listings[d])
    tiles = sorted({t for lst in listings.values() for t in lst})
    mine = [t for t in tiles if t[0] % nshards == shard]
    print(f"{week}: {days_available}/7 days published, {len(tiles)} tiles, shard {shard}/{nshards} -> {len(mine)} tiles",
          flush=True)

    n = len(countries()) + 1
    acc = {k: np.zeros(n) for k in ("land_km2", "obs_km2", "light", "clear_km2_nights", "possible_km2_nights")}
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
        previews[f"h{h:02d}v{v:02d}"] = block_mean(mean, PREVIEW_FACTOR).astype(np.float16)
        print(f"  [{i}/{len(mine)}] h{h:02d}v{v:02d}: {comp.files} nights, "
              f"{seen.mean():.0%} pixels seen, {time.time() - t0:.0f}s", flush=True)

    out = out_dir / week / f"shard-{shard}.npz"
    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, days_available=days_available, tiles_total=len(tiles), tiles_done=len(previews),
                        **acc, **{"preview_" + k: p for k, p in previews.items()})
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
