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


def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "nightlights-pipeline/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        payload = json.load(r)
    values = payload["values"]["NGDP_RPCH"]
    out = {code: {y: v for y, v in years.items() if v is not None}
           for code, years in values.items() if len(code) == 3}
    write_json(DATA / "gdp_imf.json", {
        "source": "IMF World Economic Outlook, real GDP growth (NGDP_RPCH)",
        "fetched": dt.date.today().isoformat(),
        "growth": out,
    }, compact=False)
    print(f"GDP growth for {len(out)} countries")


if __name__ == "__main__":
    main()
