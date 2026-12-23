"""End-to-end test on synthetic tiles: process -> merge -> build site data."""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run(args, env):
    subprocess.run([sys.executable, *args], cwd=ROOT, env=env, check=True)


def test_end_to_end(tmp_path):
    env = dict(os.environ, NL_CACHE=str(tmp_path / "cache"), NL_DATA=str(tmp_path / "data"),
               NL_SITE_DATA=str(tmp_path / "site"))
    fx = tmp_path / "fx"
    for week in ("2026-W48", "2026-W49"):
        run(["tests/make_fixture.py", str(fx), week], env)
        for k in range(2):
            run(["pipeline/process_week.py", "--week", week, "--shard", f"{k}/2", "--local", str(fx)], env)
        run(["pipeline/merge_week.py", "--week", week], env)
    run(["pipeline/build_site.py"], env)

    wk = json.loads((tmp_path / "data/weeks/2026-W49.json").read_text())
    assert wk["days_available"] == 7 and wk["tiles_done"] == 3
    fra = dict(zip(wk["fields"], wk["countries"]["FRA"]))
    assert 0 < fra["obs_km2"] <= fra["land_km2"]
    assert fra["clear_km2_nights"] <= fra["possible_km2_nights"]

    s = json.loads((tmp_path / "site/summary.json").read_text())
    c = {x["code"]: x for x in s["countries"]}
    assert s["week"] == "2026-W49"
    assert c["FRA"]["quality"] in ("good", "fair")
    assert 0.3 < c["FRA"]["brightness"] < 50          # plausible nW/cm^2/sr
    assert c["FRA"]["trend"] is not None               # 2 usable weeks -> rolling value
    assert c["FRA"]["yoy"] is None                     # no year-ago data yet
    assert (tmp_path / "site/lights.png").stat().st_size > 0

    # A one-site backfill restores a missing row exactly and leaves everything else alone.
    path = tmp_path / "data/weeks/2026-W49.json"
    original = path.read_text()
    cut = json.loads(original)
    del cut["sites"]["rotterdam"]
    path.write_text(json.dumps(cut))
    run(["pipeline/backfill_site.py", "--site", "rotterdam", "--shard", "1/2", "--local", str(fx)], env)
    run(["pipeline/backfill_site.py", "--site", "rotterdam", "--merge"], env)
    assert json.loads(path.read_text()) == json.loads(original)

    # Industrial sites: circles inside the fixture tiles are measured, land only.
    rot = dict(zip(wk["fields"], wk["sites"]["rotterdam"]))
    import math
    assert 0 < rot["land_km2"] < math.pi * 15 ** 2       # part of the circle is sea
    assert 0 < rot["obs_km2"] <= rot["land_km2"]
    assert "shanghai-yangshan" not in wk["sites"]        # tile not in the fixture
    sites = {x["code"]: x for x in s["sites"]}
    assert sites["rotterdam"]["kind"] == "port" and sites["rotterdam"]["brightness"] > 0


def test_week_helpers():
    sys.path.insert(0, str(ROOT / "pipeline"))
    import datetime as dt
    from common import latest_complete_week, same_week_last_year, weeks_between
    assert latest_complete_week(dt.date(2026, 12, 17)) == "2026-W50"
    assert same_week_last_year("2026-W49") == "2025-W49"
    assert weeks_between("2025-W52", "2026-W02") == ["2025-W52", "2026-W01", "2026-W02"]
