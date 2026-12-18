"""Find NASA's near-real-time Black Marble products and test a download (token never printed)."""
import os, requests
tok = (os.environ.get("EARTHDATA_TOKEN") or "").strip()
H = {"User-Agent": "nightlights-pipeline/1.0"}
for sn in ["VNP46A2_NRT", "VJ146A2_NRT", "VJ246A2_NRT", "VNP46A1_NRT", "VJ146A1_NRT", "VJ246A1_NRT", "VNP46A2", "VJ146A2", "VJ246A2"]:
    c = requests.get("https://cmr.earthdata.nasa.gov/search/collections.json", params={"short_name": sn}, timeout=60).json()
    cols = c.get("feed", {}).get("entry", [])
    print(f"== {sn}: {len(cols)} collections", [(e.get("version_id"), e.get("data_center")) for e in cols])
    if not cols:
        continue
    g = requests.get("https://cmr.earthdata.nasa.gov/search/granules.json",
                     params={"short_name": sn, "page_size": 1, "sort_key": "-start_date"}, timeout=60).json()
    for e in g.get("feed", {}).get("entry", [])[:1]:
        print("   newest:", e.get("title"), e.get("time_start"))
        links = [l["href"] for l in e.get("links", []) if l.get("href", "").endswith(".h5")]
        for href in links[:2]:
            print("   link:", href)
        if links and tok:
            f = requests.Session().get(links[0], headers={**H, "Authorization": f"Bearer {tok}"}, timeout=120, stream=True)
            print("   download w/ token:", f.status_code, f.headers.get("content-type"), f.headers.get("content-length"))
            f.close()
