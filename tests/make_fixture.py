"""Write synthetic VNP46A2-style HDF5 tiles with the real layer names, flags and scaling,
so the pipeline can be tested without an Earthdata login."""
from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path

import h5py
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from common import iso_week_days  # noqa: E402


def write_tile(folder: Path, day: dt.date, h: int, v: int, base: np.ndarray, rng, cloud_share=0.3):
    doy = f"{day.year}{day.timetuple().tm_yday:03d}"
    path = folder / f"VNP46A2.A{doy}.h{h:02d}v{v:02d}.002.2026001000000.h5"
    rad = base * rng.uniform(0.9, 1.1, base.shape)
    raw = np.round(rad / 0.1).astype(np.uint16)
    cloudy = rng.random(base.shape) < cloud_share
    cloud = np.where(cloudy, 3 << 6, 0).astype(np.uint16)
    quality = np.zeros(base.shape, np.uint8)
    quality[rng.random(base.shape) < 0.02] = 2
    snow = np.zeros(base.shape, np.uint8)
    snow[:200] = 1  # a snowy strip in the north of the tile
    raw[:5, :5] = 65535  # some fill
    with h5py.File(path, "w") as f:
        g = f.create_group("HDFEOS/GRIDS/VNP_Grid_DNB/Data Fields")
        d = g.create_dataset("DNB_BRDF-Corrected_NTL", data=raw, compression="gzip")
        d.attrs["scale_factor"] = 0.1
        d.attrs["add_offset"] = 0.0
        d.attrs["_FillValue"] = np.uint16(65535)
        g.create_dataset("Mandatory_Quality_Flag", data=quality, compression="gzip")
        g.create_dataset("QF_Cloud_Mask", data=cloud, compression="gzip")
        g.create_dataset("Snow_Flag", data=snow, compression="gzip")
    return path


def main(folder: Path, week: str, tiles=((18, 4), (17, 4), (18, 3))):
    folder.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1)
    for h, v in tiles:
        base = np.full((2400, 2400), 0.5, np.float32)
        yy, xx = np.mgrid[0:2400, 0:2400]
        for _ in range(40):  # fake cities
            cy, cx, s, peak = rng.integers(0, 2400), rng.integers(0, 2400), rng.uniform(5, 40), rng.uniform(20, 200)
            base += peak * np.exp(-((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * s * s))
        for day in iso_week_days(week):
            write_tile(folder, day, h, v, base, rng)
    print(f"fixtures in {folder}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2])
