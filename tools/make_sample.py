"""Fill site/data with SAMPLE data so the site can be previewed before the first real run.

Brightness levels come from Natural Earth city populations, trends and cloud cover are random.
Nothing here is a measurement. The real pipeline overwrites site/data on its first run.

  python tools/make_sample.py
"""
from __future__ import annotations

import json
import math
import os
import sys
import tempfile
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix="nl-sample-"))
os.environ["NL_DATA"] = str(TMP)
sys.path.insert(0, str(ROOT / "pipeline"))
from common import DATA, SITE_DATA, iso_week_days, latest_complete_week, load_sites, weeks_between, write_json  # noqa: E402
from merge_week import save_preview  # noqa: E402
from zones import countries  # noqa: E402
import build_site  # noqa: E402

PLACES_URL = ("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
              "ne_10m_populated_places_simple.geojson")
PLACES = ROOT / "boundaries" / "ne_10m_populated_places_simple.geojson"
NOTE = ("Sample data: brightness levels are estimated from city populations and the weekly changes "
        "are random. Real NASA Black Marble figures replace these after the first pipeline run.")


def ring_area_km2(ring) -> float:
    a = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        a += math.radians(x2 - x1) * (2 + math.sin(math.radians(y1)) + math.sin(math.radians(y2)))
    return abs(a) * 6371.0 ** 2 / 2


def geom_area(g) -> float:
    polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    return sum(ring_area_km2(p[0]) - sum(ring_area_km2(h) for h in p[1:]) for p in polys)


def main():
    if not PLACES.exists():
        urllib.request.urlretrieve(PLACES_URL, PLACES)
    places = [f["properties"] for f in json.loads(PLACES.read_text())["features"]]
    urban = {}
    for p in places:
        urban[p["adm0_a3"]] = urban.get(p["adm0_a3"], 0) + (p["pop_max"] or 0)

    rng = np.random.default_rng(7)
    end = latest_complete_week()
    start = iso_week_days(end)[0].replace(year=iso_week_days(end)[0].year - 3)
    weeks = weeks_between(f"{start.isocalendar()[0]}-W{start.isocalendar()[1]:02d}", end)

    profile = {}
    for c in countries():
        land = geom_area(c["geom"])
        if land < 1:
            continue
        lat = (c["bbox"][1] + c["bbox"][3]) / 2
        dens = urban.get(c["code"], 0) / land
        base = float(np.clip(0.05 + 0.6 * dens ** 0.55, 0.04, 40))
        growth = rng.normal(0.02, 0.05)
        cloudiness = 0.35 + 0.3 * math.exp(-(lat / 15) ** 2) + rng.uniform(-0.1, 0.1)
        profile[c["code"]] = (land, lat, base, growth, cloudiness)

    # Sample "official" GDP growth, loosely tied to each country's light trend, plus noise.
    years = sorted({int(w[:4]) for w in weeks})
    gdp = {code: {str(y): round(1.8 + 45 * growth + rng.normal(0, 1.6), 1) for y in years}
           for code, (land, lat, base, growth, cloudiness) in profile.items()}
    write_json(DATA / "gdp_imf.json", {"source": "SAMPLE", "growth": gdp})

    sprof = {}
    for st in load_sites():
        land = math.pi * st["radius_km"] ** 2 * (0.55 if st["kind"] == "port" else 0.95)
        base = {"port": rng.uniform(25, 45), "factory": rng.uniform(18, 40), "energy": rng.uniform(3, 15)}[st["kind"]]
        cloud = profile.get(st["country"], (0, 0, 0, 0, 0.5))[4]
        sprof[st["id"]] = (land, st["lat"], base, rng.normal(0.02, 0.08), cloud)

    for k, wk in enumerate(weeks):
        monday = iso_week_days(wk)[0]
        season = math.sin(2 * math.pi * (monday.timetuple().tm_yday - 80) / 365)  # +1 mid-June
        rows, srows = {}, {}
        for code, (land, lat, base, growth, cloudiness) in list(profile.items()) + [(("@" + i), p) for i, p in sprof.items()]:
            dark_hours = 1.0 - max(0.0, season * np.sign(lat)) * max(0.0, (abs(lat) - 50) / 15)  # white nights
            cov = float(np.clip((1 - cloudiness + rng.normal(0, 0.15)) * np.clip(dark_hours, 0, 1), 0, 1))
            if land < 2000:
                cov = float(np.clip(cov + rng.normal(0, 0.2), 0, 1))
            b = base * (1 + growth) ** ((k - len(weeks)) / 52) * (1 + 0.04 * season * np.sign(lat))
            b *= 1 + rng.normal(0, 0.03 + 0.05 * (1 - cov))
            obs = land * cov
            possible = land * 7
            (srows if code.startswith("@") else rows)[code.lstrip("@")] = [round(land, 1), round(obs, 1), round(b * obs, 1), round(possible * cov * 0.45, 1), possible]
        write_json(DATA / "weeks" / f"{wk}.json", {
            "week": wk, "start": iso_week_days(wk)[0].isoformat(), "end": iso_week_days(wk)[-1].isoformat(),
            "days_available": 7, "tiles_total": 318, "tiles_done": 318,
            "fields": ["land_km2", "obs_km2", "light", "clear_km2_nights", "possible_km2_nights"],
            "countries": rows,
            "sites": srows,
        })

    build_site.build(sample_note=NOTE)

    # Global preview image: city lights splatted on the 1/12-degree grid.
    W, H = 4320, 2160
    grid = np.zeros((H, W), np.float32)
    for p in places:
        pop = p["pop_max"] or 0
        if pop < 20000:
            continue
        x, y = (p["longitude"] + 180) * 12, (90 - p["latitude"]) * 12
        sig = 0.5 + 0.9 * math.sqrt(pop / 1e6)
        amp = min(60.0, 4 + pop / 4e4)
        rad = int(4 * sig) + 1
        x0, x1, y0, y1 = max(0, int(x) - rad), min(W, int(x) + rad + 1), max(0, int(y) - rad), min(H, int(y) + rad + 1)
        yy, xx = np.mgrid[y0:y1, x0:x1]
        grid[y0:y1, x0:x1] += amp * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * sig * sig))
    save_preview(grid, SITE_DATA / "lights.png")
    # One picture per week for the slider, with random cloud gaps so weeks differ.
    from PIL import Image as _I
    for wk in weeks[-52:]:
        noise = rng.random((18, 36)).astype(np.float32)
        clouds = np.asarray(_I.fromarray((noise * 255).astype(np.uint8)).resize((W, H), _I.BICUBIC), np.float32) / 255
        save_preview(np.where(clouds > 0.62, np.nan, grid * rng.uniform(0.93, 1.07)), SITE_DATA / "lights" / f"{wk}.png", factor=2)
    build_site.build(sample_note=NOTE)  # again, now that the weekly pictures exist
    print(f"sample site data written to {SITE_DATA}")


if __name__ == "__main__":
    main()
