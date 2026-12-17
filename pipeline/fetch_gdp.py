"""Download official real GDP growth (annual, % change) for every country from the IMF.

Source: IMF World Economic Outlook via the DataMapper API (indicator NGDP_RPCH).
Recent years are IMF estimates or projections and get revised twice a year.

  python pipeline/fetch_gdp.py
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, write_json  # noqa: E402

URL = "https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH"


WB_URL = ("https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.KD.ZG"
          "?format=json&per_page=20000&date=2010:2030")
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; NiteGDP/1.0)", "Accept": "application/json"}


def _get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=90) as r:
        return json.load(r)


def from_imf():
    values = _get(URL)["values"]["NGDP_RPCH"]
    out = {code: {y: v for y, v in years.items() if v is not None}
           for code, years in values.items() if len(code) == 3}
    return out, "IMF World Economic Outlook, real GDP growth (NGDP_RPCH)"


def from_world_bank():
    out = {}
    for row in _get(WB_URL)[1] or []:
        code, val = row.get("countryiso3code"), row.get("value")
        if code and len(code) == 3 and val is not None:
            out.setdefault(code, {})[row["date"]] = round(float(val), 3)
    return out, "World Bank, real GDP growth (NY.GDP.MKTP.KD.ZG)"


def main():
    try:
        out, source = from_imf()
    except Exception as e:  # IMF sometimes blocks cloud runners; the World Bank is the fallback
        print(f"IMF download failed ({e}); using the World Bank instead")
        out, source = from_world_bank()
    write_json(DATA / "gdp_imf.json", {
        "source": source,
        "fetched": dt.date.today().isoformat(),
        "growth": out,
    }, compact=False)
    print(f"GDP growth for {len(out)} countries")


if __name__ == "__main__":
    main()
