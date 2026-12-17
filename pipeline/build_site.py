"""Turn the weekly country tables in data/weeks/ into the JSON the website reads.

Method (also shown on the site's Method page):
  * weekly brightness = mean radiance over the land seen on at least one clear night
  * coverage          = share of the country's land seen that week
  * quality           = good (coverage >= 70%), fair (>= 40%), low (< 40%), none (nothing seen)
  * trend             = 4-week rolling brightness, area-weighted, skipping low-quality weeks
                        (needs at least 2 usable weeks out of 4)
  * year-on-year      = trend now vs trend for the same 4 weeks a year earlier

  python pipeline/build_site.py
"""
from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, FAIR_COVERAGE, GOOD_COVERAGE, SITE_DATA, r, same_week_last_year, write_json  # noqa: E402
from zones import countries  # noqa: E402

ROLL = 4
MIN_USABLE = 2
MOVER_MIN_KM2 = 5_000      # skip micro-states for the movers list: a few pixels swing them
MOVER_MIN_BRIGHTNESS = 0.3  # nW/cm^2/sr; very dark countries have noisy ratios
HISTORY_WEEKS = 156


def quality(cov: float | None) -> str:
    if cov is None or cov <= 0:
        return "none"
    return "good" if cov >= GOOD_COVERAGE else "fair" if cov >= FAIR_COVERAGE else "low"


def load_weeks() -> list[dict]:
    files = sorted((DATA / "weeks").glob("*.json"))
    return [json.loads(p.read_text()) for p in files]


def build(sample_note: str | None = None) -> dict:
    weeks = load_weeks()
    if not weeks:
        raise SystemExit("No weekly data yet in data/weeks/")
    weeks = weeks[-HISTORY_WEEKS:]
    ids = [w["week"] for w in weeks]
    pos = {w: i for i, w in enumerate(ids)}
    meta = {c["code"]: c for c in countries()}

    def cell(w: dict, code: str):
        row = w["countries"].get(code)
        if not row:
            return None
        d = dict(zip(w["fields"], row))
        land, obs = d["land_km2"] or 0, d["obs_km2"] or 0
        return {
            "land": land, "obs": obs, "light": d["light"] or 0,
            "cov": obs / land if land else None,
            "clear": (d["clear_km2_nights"] / d["possible_km2_nights"]) if d["possible_km2_nights"] else None,
        }

    def rolling(series: list, i: int):
        light = obs = 0.0
        usable = 0
        for j in range(max(0, i - ROLL + 1), i + 1):
            c = series[j]
            if c and quality(c["cov"]) in ("good", "fair"):
                light += c["light"]; obs += c["obs"]; usable += 1
        return (light / obs) if usable >= MIN_USABLE and obs > 0 else None

    codes = sorted({code for w in weeks for code in w["countries"]})
    out_countries, history = [], {}
    latest_i = len(weeks) - 1
    for code in codes:
        series = [cell(w, code) for w in weeks]
        last = series[latest_i]
        if not last or last["land"] < 1:
            continue
        trend = [rolling(series, i) for i in range(len(series))]
        weekly = [(c["light"] / c["obs"]) if c and c["obs"] > 0 else None for c in series]
        prev_i = pos.get(same_week_last_year(ids[latest_i]))
        t_now = trend[latest_i]
        t_prev = trend[prev_i] if prev_i is not None else None
        yoy = (t_now / t_prev - 1) if t_now and t_prev else None
        m = meta.get(code, {})
        out_countries.append({
            "code": code,
            "name": m.get("name", code),
            "continent": m.get("continent"),
            "region": m.get("region"),
            "pop": m.get("pop"),
            "land_km2": r(last["land"], 0),
            "brightness": r(weekly[latest_i], 3),
            "trend": r(t_now, 3),
            "trend_last_year": r(t_prev, 3),
            "yoy": r(yoy, 4),
            "coverage": r(last["cov"], 3),
            "clear_nights": r(last["clear"], 3),
            "quality": quality(last["cov"]),
        })
        history[code] = {
            "w": [r(x, 3) for x in weekly],
            "t": [r(x, 3) for x in trend],
            "q": "".join(quality(c["cov"] if c else None)[0] for c in series),
        }

    eligible = [c for c in out_countries
                if c["yoy"] is not None and c["land_km2"] >= MOVER_MIN_KM2
                and (c["trend"] or 0) >= MOVER_MIN_BRIGHTNESS and c["quality"] != "low"]
    eligible.sort(key=lambda c: c["yoy"])
    latest = weeks[-1]
    summary = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "sample": sample_note,
        "week": latest["week"], "start": latest["start"], "end": latest["end"],
        "days_available": latest["days_available"],
        "tiles": [latest["tiles_done"], latest["tiles_total"]],
        "weeks": ids,
        "counts": {q: sum(1 for c in out_countries if c["quality"] == q) for q in ("good", "fair", "low", "none")},
        "risers": [c["code"] for c in reversed(eligible[-8:])],
        "fallers": [c["code"] for c in eligible[:8]],
        "countries": out_countries,
    }
    write_json(SITE_DATA / "summary.json", summary)
    write_json(SITE_DATA / "history.json", {"weeks": ids, "series": history})
    print(f"site data: {len(out_countries)} countries, {len(ids)} weeks, latest {latest['week']}")
    return summary


if __name__ == "__main__":
    build()
