"""Find and download NASA's monthly global NO2 maps (HAQAST Sentinel-5P TROPOMI, 0.1 degree).

Uses the same EARTHDATA_TOKEN as the night lights. The Earthdata account must also have approved
"NASA GESDISC DATA ARCHIVE" (urs.earthdata.nasa.gov, Applications > Authorized Apps).

  python pipeline/no2_source.py      # check access: list the files, download one, describe it
"""
from __future__ import annotations

import sys
from pathlib import Path

import requests

from common import CACHE
from laads import session

CMR = "https://cmr.earthdata.nasa.gov/search"
SHORT_NAME = "HAQ_TROPOMI_NO2_GLOBAL_M_L3"


def list_months() -> dict[str, dict]:
    """'2019-01' -> {url, mb} for every monthly file, newest collection version first."""
    params = {"short_name": SHORT_NAME, "page_size": 2000, "sort_key": "start_date"}
    resp = requests.get(f"{CMR}/granules.umm_json", params=params, timeout=90)
    resp.raise_for_status()
    out: dict[str, dict] = {}
    for item in resp.json()["items"]:
        umm = item["umm"]
        start = umm["TemporalExtent"]["RangeDateTime"]["BeginningDateTime"][:7]
        url = next((u["URL"] for u in umm["RelatedUrls"]
                    if u["Type"] == "GET DATA" and u["URL"].startswith("https")), None)
        if not url:
            continue
        version = umm["CollectionReference"].get("Version", "")
        info = (umm.get("DataGranule") or {}).get("ArchiveAndDistributionInformation") or [{}]
        if start not in out or version > out[start]["version"]:
            out[start] = {"url": url, "version": version, "size": info[0].get("Size"), "unit": info[0].get("SizeUnit")}
    return out


def download(url: str) -> Path:
    dest = CACHE / "no2" / url.rsplit("/", 1)[-1]
    if dest.exists():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    resp = session().get(url, stream=True, timeout=300)
    kind = resp.headers.get("content-type", "")
    if resp.status_code != 200 or "text/html" in kind:
        hops = " -> ".join(r.url.split("?")[0] for r in resp.history) or "no redirects"
        raise SystemExit(f"NASA GES DISC refused the download: HTTP {resp.status_code}, {kind} ({hops}; "
                         f"ended at {resp.url.split('?')[0]}). Approve 'NASA GESDISC DATA ARCHIVE' for the "
                         "Earthdata account behind EARTHDATA_TOKEN, and check the token has not expired.")
    tmp = dest.with_suffix(".part")
    with open(tmp, "wb") as f:
        for chunk in resp.iter_content(1 << 20):
            f.write(chunk)
    tmp.rename(dest)
    return dest


if __name__ == "__main__":
    import h5py

    months = list_months()
    if not months:
        sys.exit("NASA's catalogue lists no files for " + SHORT_NAME)
    keys = sorted(months)
    print(len(keys), "months,", keys[0], "to", keys[-1], "| newest:", months[keys[-1]])
    path = download(months[keys[-1]]["url"])
    print("downloaded", path.name, path.stat().st_size, "bytes")
    with h5py.File(path) as f:
        f.visititems(lambda n, o: print(n, getattr(o, "shape", ""), getattr(o, "dtype", ""),
                                        {k: str(v)[:80] for k, v in o.attrs.items()
                                         if k in ("units", "_FillValue", "scale_factor", "long_name")}))
