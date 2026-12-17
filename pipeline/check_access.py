"""Diagnose Earthdata/LAADS access without printing the token.

  python pipeline/check_access.py
"""
import os

import requests

tok = (os.environ.get("EARTHDATA_TOKEN") or "").strip()
AUTH = {"Authorization": f"Bearer {tok}"}
UA = {"User-Agent": "nightlights-pipeline/1.0"}
base = "https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A2/2026/306"

for label, h in [("listing, no token", UA), ("listing, token", {**UA, **AUTH})]:
    r = requests.get(base + ".json", headers=h, timeout=60)
    print(label, r.status_code, r.headers.get("content-type"), r.text[:160].replace("\n", " "))

r = requests.get(base + ".json", headers=UA, timeout=60)
if r.ok:
    j = r.json(); items = j.get("content", j) if isinstance(j, dict) else j
    name = next((i["name"] for i in items if isinstance(i, dict) and i.get("name", "").endswith(".h5")), None)
    print("example file:", name, "| entries:", len(items))
    if name:
        for label, h in [("file, no token", UA), ("file, token", {**UA, **AUTH})]:
            s = requests.Session()
            f = s.get(f"{base}/{name}", headers=h, timeout=120, stream=True)
            print(label, f.status_code, f.headers.get("content-type"), f.headers.get("content-length"),
                  "redirects:", [(x.status_code, x.url.split('?')[0]) for x in f.history])
            f.close()
