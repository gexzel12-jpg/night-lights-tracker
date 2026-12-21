"""Monthly map pictures for the week slider's long history (2012 to now).

Weekly pictures are kept only for the latest year (they are ~2 MB each). For older weeks the
slider shows the month's picture instead: the mean of that month's weekly previews, saved as a
smaller WebP. Week previews are read from the shard files a backfill run saved as artifacts.

  python pipeline/month_previews.py add --partial DIR [--skip 2024-W07:2024-W49]
  python pipeline/month_previews.py write
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CACHE, PREVIEW_FACTOR, SITE_DATA, TILE_PX, iso_week_days  # noqa: E402

PX = TILE_PX // PREVIEW_FACTOR
FACTOR = 3  # 2160 x 4320 preview grid -> 720 x 1440
STATE = CACHE / "month-acc"


def week_grid(folder: Path) -> np.ndarray:
    grid = np.full((18 * PX, 36 * PX), np.nan, np.float32)
    for s in sorted(folder.glob("shard-*.npz")):
        z = np.load(s)
        for key in z.files:
            if key.startswith("preview_"):
                h, v = int(key[9:11]), int(key[12:14])
                grid[v * PX:(v + 1) * PX, h * PX:(h + 1) * PX] = z[key].astype(np.float32)
    h, w = grid.shape
    return grid.reshape(h // FACTOR, FACTOR, w // FACTOR, FACTOR)


def add(partial: Path, skip: tuple[str, str] | None) -> None:
    STATE.mkdir(parents=True, exist_ok=True)
    for wdir in sorted(p for p in partial.iterdir() if p.is_dir()):
        week = wdir.name
        if skip and skip[0] <= week <= skip[1]:
            continue
        days = iso_week_days(week)
        month = days[3].strftime("%Y-%m")  # the month holding the week's Thursday
        g = week_grid(wdir)
        ok = np.isfinite(g)
        total = np.where(ok, g, 0).sum(axis=(1, 3))
        count = ok.sum(axis=(1, 3))
        f = STATE / f"{month}.npz"
        if f.exists():
            z = np.load(f)
            total, count = total + z["total"], count + z["count"]
        np.savez_compressed(f, total=total, count=count)
        print(week, "->", month, flush=True)


def write() -> None:
    out = SITE_DATA / "lights" / "m"
    out.mkdir(parents=True, exist_ok=True)
    for f in sorted(STATE.glob("*.npz")):
        z = np.load(f)
        g = np.where(z["count"] > 0, z["total"] / np.maximum(z["count"], 1), 0.0)
        t = np.clip(np.log10(1 + g) / np.log10(1 + 60.0), 0, 1)  # same ramp as merge_week.save_preview
        rgba = np.zeros(g.shape + (4,), np.uint8)
        rgba[..., 0] = (255 * np.clip(t * 1.6, 0, 1)).astype(np.uint8)
        rgba[..., 1] = (255 * np.clip(t * 1.25 - 0.1, 0, 1)).astype(np.uint8)
        rgba[..., 2] = (255 * np.clip(t * 1.4 - 0.55, 0, 1)).astype(np.uint8)
        rgba[..., 3] = (255 * np.clip(t * 2.2, 0, 1)).astype(np.uint8)
        Image.fromarray(rgba, "RGBA").save(out / f"{f.stem}.webp", quality=80, method=4)
    print(len(list(out.glob("*.webp"))), "month pictures in", out)


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add")
    a.add_argument("--partial", type=Path, required=True)
    a.add_argument("--skip", default="", help="FIRST:LAST weeks to leave out")
    sub.add_parser("write")
    args = ap.parse_args()
    if args.cmd == "add":
        add(args.partial, tuple(args.skip.split(":")) if args.skip else None)
    else:
        write()


if __name__ == "__main__":
    main()
