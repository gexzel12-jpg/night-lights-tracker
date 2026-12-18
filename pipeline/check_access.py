"""Diagnose Earthdata/LAADS access without printing the token.

  python pipeline/check_access.py
"""
import os

import requests

tok = (os.environ.get("EARTHDATA_TOKEN") or "").strip()
_r = os.environ.get("EARTHDATA_TOKEN") or ""
print("secret shape: length", len(_r), "| dots", _r.count("."), "| starts with 'Bearer'", _r.lower().lstrip().startswith("bearer"),
      "| inner spaces", sum(c == " " for c in _r.strip()), "| newlines", _r.count("\n"),
      "| quotes", _r.count('"') + _r.count("'"), "| starts eyJ", _r.strip().startswith("eyJ"),
      "| non-ascii", sum(ord(c) > 127 for c in _r))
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

# Near-real-time archive: recent days, listing and one file, with and without the token.
import datetime as _dt
nrt = "https://nrt3.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A2_NRT"
today = _dt.date.today()
for back in range(1, 15):
    d = today - _dt.timedelta(days=back)
    url = f"{nrt}/{d.year}/{d.timetuple().tm_yday:03d}.json"
    for label, h in [("nrt listing, no token", UA), ("nrt listing, token", {**UA, **AUTH})]:
        try:
            r = requests.get(url, headers=h, timeout=60)
            print(d, label, r.status_code, r.headers.get("content-type"), r.text[:120].replace("\n", " "))
        except requests.RequestException as e:
            print(d, label, "error", e)
    if r.ok and "json" in r.headers.get("content-type", ""):
        j = r.json(); items = j.get("content", j) if isinstance(j, dict) else j
        it = next((i for i in items if isinstance(i, dict) and i.get("name", "").endswith(".h5")), None)
        if it:
            link = it.get("downloadsLink") or url[:-5] + "/" + it["name"]
            print("nrt example:", it["name"], "->", link.split("?")[0])
            for label, h in [("nrt file, no token", UA), ("nrt file, token", {**UA, **AUTH})]:
                f = requests.get(link, headers=h, timeout=120, stream=True)
                print(label, f.status_code, f.headers.get("content-type"), f.headers.get("content-length"),
                      "redirects:", [(x.status_code, x.url.split('?')[0]) for x in f.history])
                f.close()
            break

# Exactly as LAADS documents it: curl -L -b session -H 'Authorization: Bearer ...'
import subprocess
if tok:
    url = base + "/" + "VNP46A2.A2026306.h00v01.002.2026315144041.h5"
    for label, extra in [("curl token", ["-H", f"Authorization: Bearer {tok}"]), ("curl no token", [])]:
        p = subprocess.run(["curl", "-sS", "-L", "-b", "/tmp/cj", "-c", "/tmp/cj", "-o", "/tmp/f.h5",
                            "-w", "%{http_code} %{content_type} %{size_download} %{num_redirects} %{url_effective}",
                            "-A", "nightlights-pipeline/1.0", *extra, url], capture_output=True, text=True)
        print(label, p.stdout.split("?")[0], p.stderr[:200])
        subprocess.run(["rm", "-f", "/tmp/cj", "/tmp/f.h5"])
    # first hop only, to see what LAADS says before any redirect
    r = requests.get(url, headers={**UA, **AUTH}, allow_redirects=False, timeout=60)
    print("first hop with token:", r.status_code, "Location:", (r.headers.get("location") or "")[:120],
          "| cookies set:", list(r.cookies.keys()), "| www-authenticate:", r.headers.get("www-authenticate"))

# Where does NASA's catalogue say VNP46A2 files live now?
c = requests.get("https://cmr.earthdata.nasa.gov/search/granules.json",
                 params={"short_name": "VNP46A2", "version": "2", "page_size": 1, "sort_key": "-start_date"}, timeout=60)
print("cmr", c.status_code)
for e in c.json().get("feed", {}).get("entry", [])[:1]:
    print("cmr granule:", e.get("title"), "| provider:", e.get("data_center"))
    for l in e.get("links", []):
        if l.get("href", "").startswith("http") and ("data#" in l.get("rel", "") or l.get("href", "").endswith(".h5")):
            print("cmr link:", l.get("href"))
            if l["href"].endswith(".h5"):
                s2 = requests.Session()
                f = s2.get(l["href"], headers={**UA, **AUTH}, timeout=120, stream=True)
                print("cmr link w/ token:", f.status_code, f.headers.get("content-type"), f.headers.get("content-length"),
                      [(x.status_code, x.url.split('?')[0][:90]) for x in f.history])
                f.close()

# Token claims that are safe to show (no signature, no username)
import base64, json as _j
try:
    pl = tok.split(".")[1]; pl += "=" * (-len(pl) % 4)
    cl = _j.loads(base64.urlsafe_b64decode(pl))
    print("claims:", {k: cl.get(k) for k in ("iss", "type", "exp", "iat", "identity_provider", "acr")},
          "| length", len(tok), "| raw secret had surrounding whitespace/quotes:",
          (os.environ.get("EARTHDATA_TOKEN") or "") != (os.environ.get("EARTHDATA_TOKEN") or "").strip().strip('"\''))
except Exception as e:
    print("claims: could not decode", type(e).__name__)
cloud = "https://data.laadsdaac.earthdatacloud.nasa.gov/prod-lads/VNP46A2/VNP46A2.A2026306.h08v14.002.2026307141558.h5"
for label, h in [("cloud token", {**UA, **AUTH}), ("cloud no token", UA)]:
    f = requests.Session().get(cloud, headers=h, timeout=120, stream=True)
    body = "" if "hdf" in (f.headers.get("content-type") or "") or f.ok else f.text[:200]
    print(label, f.status_code, f.headers.get("content-type"), f.headers.get("content-length"),
          [(x.status_code, x.url.split('?')[0][:80]) for x in f.history], body.replace("\n", " "))
    f.close()
