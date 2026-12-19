"""Read one Black Marble VJ146A2/VNP46A2 tile and keep only trustworthy pixels.

A pixel-night is kept when all of these hold:
  * Mandatory_Quality_Flag == 0 (high quality, persistent light: drops fires, glint, aurora,
    lunar eclipse and twilight retrievals)
  * QF_Cloud_Mask bits 6-7 == 00 (confidently clear)
  * Snow_Flag == 0 (no snow or ice on the ground, which reflects light and inflates radiance)
  * radiance is not the fill value

We use DNB_BRDF-Corrected_NTL (moonlight-corrected) rather than the gap-filled layer, because
gap-filling copies older values forward, which would hide week-to-week change.
"""
from __future__ import annotations

from pathlib import Path

import h5py
import numpy as np

RADIANCE = "DNB_BRDF-Corrected_NTL"
QUALITY = "Mandatory_Quality_Flag"
CLOUD = "QF_Cloud_Mask"
SNOW = "Snow_Flag"

ACCEPT_CLOUD = (0,)  # bits 6-7: 0 confident clear, 1 probably clear, 2 probably cloudy, 3 cloudy


def _find(f: h5py.File, name: str) -> h5py.Dataset:
    hits: list[h5py.Dataset] = []

    def visit(path, obj):
        if isinstance(obj, h5py.Dataset) and path.split("/")[-1] == name:
            hits.append(obj)

    f.visititems(visit)
    if not hits:
        raise KeyError(f"{name} not found in file")
    return hits[0]


def _attr(ds: h5py.Dataset, key: str, default):
    v = ds.attrs.get(key, default)
    if isinstance(v, np.ndarray):
        v = v.ravel()[0]
    return float(v)


def read_clear_radiance(path: Path) -> np.ndarray:
    """Radiance in nW/cm^2/sr as float32 (2400 x 2400), NaN where the pixel-night is not usable."""
    with h5py.File(path, "r") as f:
        rad_ds = _find(f, RADIANCE)
        raw = rad_ds[()]
        # Integer files (VNP46A2) store radiance x10; float files (VJ146A2) store it directly.
        # Some VJ146A2 files carry no scale attribute at all, so the default must follow the type.
        is_int = np.issubdtype(raw.dtype, np.integer)
        scale = _attr(rad_ds, "scale_factor", 0.1 if is_int else 1.0)
        offset = _attr(rad_ds, "add_offset", 0.0)
        fill = _attr(rad_ds, "_FillValue", 65535 if is_int else -999.9)
        quality = _find(f, QUALITY)[()]
        cloud = _find(f, CLOUD)[()]
        snow = _find(f, SNOW)[()]

    cloud_bits = (cloud.astype(np.uint16) >> 6) & 0b11
    ok = (
        (raw != fill)
        & np.isfinite(raw)
        & (raw >= 0)
        & (quality == 0)
        & np.isin(cloud_bits, ACCEPT_CLOUD)
        & (cloud != 65535)
        & (snow == 0)
    )
    rad = raw.astype(np.float32) * scale + offset
    rad[~ok] = np.nan
    return rad


class WeekComposite:
    """Running per-pixel mean of clear nights for one tile over a week."""

    def __init__(self, shape=(2400, 2400)):
        self.total = np.zeros(shape, np.float64)
        self.nights = np.zeros(shape, np.uint8)
        self.files = 0

    def add(self, rad: np.ndarray) -> None:
        good = np.isfinite(rad)
        self.total[good] += rad[good]
        self.nights += good
        self.files += 1

    def mean(self) -> np.ndarray:
        with np.errstate(invalid="ignore", divide="ignore"):
            m = self.total / self.nights
        m[self.nights == 0] = np.nan
        return m.astype(np.float32)
