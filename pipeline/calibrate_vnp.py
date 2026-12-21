"""Line up Suomi NPP (VNP46A2) with NOAA-20 (VJ146A2) so 2012-2017 can extend the site's series.

Both satellites were run over 2018-2019. For every country and industry site we take the ratio of
NOAA-20 to Suomi NPP mean radiance over the weeks where both saw at least 40% of the area clearly,
and store it in data/calibration_vnp46a2.json. build_site.py multiplies Suomi NPP light by it.
Places with too few shared clear weeks use the median ratio of all countries.
"""
from __future__ import annotations

import json
import statistics
from pathlib import Path

from common import DATA, write_json

OVERLAP_YEARS = ("2018", "2019")
MIN_WEEKS = 20
MIN_COVER = 0.4
CLAMP = (0.7, 1.4)  # ratios outside this come from tiny or rarely-clear places; use the default


def load(folder: Path) -> dict[str, dict]:
    out = {}
    for p in sorted(folder.glob("*.json")):
        if p.stem[:4] in OVERLAP_YEARS:
            out[p.stem] = json.loads(p.read_text())
    return out


def ratios(vj: dict, vn: dict, group: str) -> dict[str, float]:
    sums: dict[str, list] = {}
    for week in sorted(set(vj) & set(vn)):
        a, b = vj[week].get(group, {}), vn[week].get(group, {})
        for code, x in a.items():
            y = b.get(code)
            if not y or not x[0] or not y[0]:
                continue
            if x[1] / x[0] >= MIN_COVER and y[1] / y[0] >= MIN_COVER and x[1] and y[1]:
                s = sums.setdefault(code, [0.0, 0.0, 0])
                s[0] += x[2] / x[1]
                s[1] += y[2] / y[1]
                s[2] += 1
    out = {c: s[0] / s[1] for c, s in sums.items() if s[2] >= MIN_WEEKS and s[1] > 0}
    return {c: v for c, v in out.items() if CLAMP[0] <= v <= CLAMP[1]}


def main() -> None:
    vj = load(DATA / "weeks")
    vn = load(DATA / "vnp46a2" / "weeks")
    countries, sites = ratios(vj, vn, "countries"), ratios(vj, vn, "sites")
    default = statistics.median(countries.values())
    write_json(DATA / "calibration_vnp46a2.json", {
        "method": "NOAA-20 / Suomi NPP mean radiance over shared clear weeks, 2018-2019",
        "default": round(default, 4),
        "countries": {c: round(v, 4) for c, v in sorted(countries.items())},
        "sites": {c: round(v, 4) for c, v in sorted(sites.items())},
    }, compact=False)
    print(f"{len(countries)} countries, {len(sites)} sites, default ratio {default:.3f}")


if __name__ == "__main__":
    main()
