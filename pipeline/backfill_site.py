"""Measure one industry site for every week already on file, without redoing the whole globe.

Use it after adding or moving a site in config/sites.json. It downloads only the satellite tiles
the site's circle touches, then adds the site's row to each existing week file.

  python pipeline/backfill_site.py --site shanghai-yangshan --shard 0/16   # measure every 16th week
  python pipeline/backfill_site.py --site shanghai-yangshan --merge        # write the rows

Set NL_PRODUCT=VNP46A2 and NL_DATA=data/vnp46a2 for the Suomi NPP weeks (2012 on).
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CACHE, DATA, PRODUCT, load_sites, r, write_json  # noqa: E402
from merge_week import FIELDS  # noqa: E402
from process_week import LaadsSource, LocalSource, process, site_windows  # noqa: E402


def site_index(site_id: str) -> int:
    ids = [s["id"] for s in load_sites()]
    if site_id not in ids:
        raise SystemExit(f"No site called {site_id} in config/sites.json")
    return ids.index(site_id)


def site_tiles(site: dict) -> set[tuple[int, int]]:
    return {(h, v) for h in range(36) for v in range(18) if any(site_windows(h, v, [site]))}


def measure(week: str, site_id: str, local: Path | None) -> str:
    i = site_index(site_id)
    tiles = site_tiles(load_sites()[i])
    source = LocalSource(local) if local else LaadsSource()
    with tempfile.TemporaryDirectory() as tmp:
        z = np.load(process(week, 0, 1, source, Path(tmp), only=tiles))
        done, row = int(z["tiles_done"]), [r(z["site_" + k][i], 3) for k in FIELDS]
    if done and row[0] > 0:
        write_json(partial(site_id) / f"{week}.json", row)
    return week


def partial(site_id: str) -> Path:
    return CACHE / "site" / site_id / PRODUCT


def merge(site_id: str) -> None:
    order = [s["id"] for s in load_sites()]
    files = sorted(partial(site_id).glob("*.json"))
    if not files:
        raise SystemExit(f"Nothing measured for {site_id} in {partial(site_id)}")
    for p in files:
        path = DATA / "weeks" / p.name
        week = json.loads(path.read_text())
        rows = {**week["sites"], site_id: json.loads(p.read_text())}
        week["sites"] = {k: rows[k] for k in sorted(rows, key=lambda k: order.index(k) if k in order else len(order))}
        write_json(path, week)
    total = len(list((DATA / "weeks").glob("*.json")))
    print(f"{site_id}: wrote {len(files)} of {total} {PRODUCT} weeks")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--site", required=True, help="site id from config/sites.json")
    ap.add_argument("--shard", default="0/1", help="k/N: take every Nth week, starting at k")
    ap.add_argument("--merge", action="store_true", help="write the measured rows into the week files")
    ap.add_argument("--local", type=Path, help="read .h5 files from this folder instead of LAADS")
    ap.add_argument("--jobs", type=int, default=3, help="weeks to measure at the same time")
    a = ap.parse_args()
    site_index(a.site)
    if a.merge:
        merge(a.site)
        return
    k, n = map(int, a.shard.split("/"))
    weeks = sorted(p.stem for p in (DATA / "weeks").glob("*.json"))[k::n]
    with ProcessPoolExecutor(a.jobs) as pool:
        jobs = [pool.submit(measure, w, a.site, a.local) for w in weeks]
        try:
            for f in jobs:
                f.result()
        except BaseException:  # e.g. this runner can't reach NASA: stop now so the shard can be re-run
            pool.shutdown(wait=False, cancel_futures=True)
            raise


if __name__ == "__main__":
    main()
