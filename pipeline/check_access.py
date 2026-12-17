"""Diagnose Earthdata/LAADS access without printing the token.

  python pipeline/check_access.py
"""
import datetime as dt
import os

import requests

tok = (os.environ.get("EARTHDATA_TOKEN") or "").strip()
H = {"Authorization": f"Bearer {tok}", "User-Agent": "nightlights-pipeline/1.0"}
today = dt.date.today()


def probe(url, auth=True):
    try:
        r = requests.get(url, headers=H if auth else {}, timeout=60)
        n = ""
        if r.ok and "json" in r.headers.get("content-type", ""):
            j = r.json(); items = j.get("content", j) if isinstance(j, dict) else j
            n = f", {len(items)} entries, first: {str(items[0])[:120] if items else None}"
        print(f"{r.status_code} {url}{n}")
        return r
    except Exception as e:
        print(f"ERR {url}: {e}")


print("== standard archive, latest days")
for back in (40, 45, 50):
    d = today - dt.timedelta(days=back)
    probe(f"https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A2/{d.year}/{d.timetuple().tm_yday:03d}.json")
print("== near-real-time archive")
for base in ("https://nrt3.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A2_NRT",
             "https://nrt4.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A2_NRT"):
    for back in (2, 5, 8, 12, 20):
        d = today - dt.timedelta(days=back)
        probe(f"{base}/{d.year}/{d.timetuple().tm_yday:03d}.json")
