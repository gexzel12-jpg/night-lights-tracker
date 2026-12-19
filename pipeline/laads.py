"""List and download Black Marble files from NASA LAADS DAAC.

Needs an Earthdata Login token in the EARTHDATA_TOKEN environment variable
(create one at https://urs.earthdata.nasa.gov/ under "Generate Token").
"""
from __future__ import annotations

import datetime as dt
import os
import re
import sys
import time
from pathlib import Path

import requests

from common import ARCHIVES, CACHE, FULL_DAY_TILES, PRODUCT

CLOUD = f"https://data.laadsdaac.earthdatacloud.nasa.gov/prod-lads/{PRODUCT}"

TILE_RE = re.compile(r"\.h(\d{2})v(\d{2})\.")


class _NasaSession(requests.Session):
    """Keep the token when LAADS redirects between NASA hosts (requests drops it by default)."""

    def rebuild_auth(self, prepared_request, response):
        host = requests.utils.urlparse(prepared_request.url).hostname or ""
        if not (host.endswith(".nasa.gov") or host.endswith(".earthdata.nasa.gov")):
            super().rebuild_auth(prepared_request, response)


def _session() -> requests.Session:
    s = _NasaSession()
    token = (os.environ.get("EARTHDATA_TOKEN") or "").strip().strip('"').strip("'")
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    if not token:
        raise SystemExit("EARTHDATA_TOKEN is not set. Add it as a GitHub Actions secret.")
    if token.count(".") != 2:
        print("Warning: EARTHDATA_TOKEN does not look like an Earthdata token (expected three parts "
              "separated by dots). It may have been copied incompletely.", file=sys.stderr, flush=True)
    s.headers["Authorization"] = f"Bearer {token}"
    s.headers["User-Agent"] = "nightlights-pipeline/1.0"
    return s


_S: requests.Session | None = None


def session() -> requests.Session:
    global _S
    if _S is None:
        _S = _session()
    return _S


def day_dir(base: str, product: str, day: dt.date) -> str:
    return f"{base}/{product}/{day.year}/{day.timetuple().tm_yday:03d}"


def list_day(day: dt.date, strict: bool = False) -> dict[tuple[int, int], str]:
    """Map (h, v) -> download URL for every tile of `day`, from the first archive that has it.

    Listings are public, so they are fetched without the token (LAADS answers 401 to a listing
    request that carries a token it won't accept, which would hide whether data exists).
    With strict=True a listing that can't be reached at all raises instead of reading as "no data",
    so a runner with a broken network fails (and can be re-run) rather than publishing a week
    with tiles missing.
    """
    for label, base, product in ARCHIVES:
        url = day_dir(base, product, day) + ".json"
        resp = None
        for attempt in range(4):
            try:
                resp = requests.get(url, timeout=60, headers={"User-Agent": "nightlights-pipeline/1.0"})
                break
            except requests.RequestException as e:
                print(f"  listing failed for {url} (try {attempt + 1}): {e}", file=sys.stderr, flush=True)
                if attempt < 3:
                    time.sleep(10 * (attempt + 1))
        if resp is None:
            if strict:
                raise SystemExit(f"Could not reach the NASA listing for {day}; stopping this shard.")
            continue
        if resp.status_code != 200 or "json" not in resp.headers.get("content-type", ""):
            print(f"  {day}: {label} listing answered {resp.status_code} "
                  f"({resp.headers.get('content-type', '?')})", file=sys.stderr, flush=True)
            continue
        payload = resp.json()
        items = payload.get("content", payload) if isinstance(payload, dict) else payload
        out = {}
        for it in items:
            name = it.get("name") if isinstance(it, dict) else str(it)
            if not name or not name.endswith(".h5"):
                continue
            m = TILE_RE.search(name)
            if m:
                link = (it.get("downloadsLink") if isinstance(it, dict) else None) or f"{day_dir(base, product, day)}/{name}"
                out[(int(m.group(1)), int(m.group(2)))] = link
        if out:
            print(f"  {day}: {len(out)} tiles from the {label} archive", file=sys.stderr, flush=True)
            return out
    return {}


def download(day: dt.date, url: str) -> Path | None:
    """Download one file to the cache (skips if already there). Returns None on 404."""
    name = url.rsplit("/", 1)[-1]
    dest = CACHE / "raw" / name
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    # LAADS serves archive files from Earthdata Cloud; the old archive URL only bounces to a
    # browser sign-in.
    if f"/{PRODUCT}/" in url:
        url = f"{CLOUD}/{name}"
    resp = _get(url, stream=True)
    if resp is None:
        return None
    if "text/html" in resp.headers.get("content-type", ""):
        raise SystemExit(
            f"NASA sent a web page instead of {name}, which means it did not accept EARTHDATA_TOKEN. "
            "Copy your current token from urs.earthdata.nasa.gov (Generate Token) into the GitHub secret.")
    tmp = dest.with_suffix(".part")
    with open(tmp, "wb") as f:
        for chunk in resp.iter_content(1 << 20):
            f.write(chunk)
    tmp.rename(dest)
    return dest


def _get(url: str, stream: bool = False, tries: int = 5):
    for attempt in range(tries):
        try:
            resp = session().get(url, stream=stream, timeout=120)
            if resp.status_code == 404:
                return None
            if resp.status_code == 403 and attempt < tries - 1:
                # Earthdata Cloud sometimes answers a one-off 403 to a good token; try again.
                wait = 2 ** attempt * 5
                print(f"  403 for {url.split('?')[0]}, retry {attempt + 1} in {wait}s", file=sys.stderr, flush=True)
                time.sleep(wait)
                continue
            if resp.status_code in (401, 403):
                hops = " -> ".join(r.url.split("?")[0] for r in resp.history) or "no redirects"
                raise SystemExit(
                    f"LAADS refused the token ({resp.status_code}) for {url.split('?')[0]} ({hops}). "
                    "Check that EARTHDATA_TOKEN was copied in full and has not expired, and sign in once "
                    "at https://ladsweb.modaps.eosdis.nasa.gov/ with the same Earthdata account.")
            resp.raise_for_status()
            # LAADS sends an HTML login page instead of a 401 when the token is wrong.
            if not stream and "text/html" in resp.headers.get("content-type", ""):
                raise SystemExit("LAADS returned a login page. Check EARTHDATA_TOKEN.")
            return resp
        except (requests.ConnectionError, requests.Timeout, requests.HTTPError) as e:
            if attempt == tries - 1:
                raise
            wait = 2 ** attempt * 5
            print(f"  retry {attempt + 1} for {url} in {wait}s ({e})", file=sys.stderr, flush=True)
            time.sleep(wait)


def latest_available_week(today: dt.date | None = None, max_back: int = 12) -> str | None:
    """Newest ISO week whose last day NASA has finished processing."""
    from common import iso_week_days, latest_complete_week, weeks_between
    newest = latest_complete_week(today)
    year, wk = newest.split("-W")
    oldest_day = dt.date.fromisocalendar(int(year), int(wk), 1) - dt.timedelta(weeks=max_back)
    oldest = f"{oldest_day.isocalendar()[0]}-W{oldest_day.isocalendar()[1]:02d}"
    for week in reversed(weeks_between(oldest, newest)):
        days = iso_week_days(week)
        if len(list_day(days[-1])) >= FULL_DAY_TILES and list_day(days[0]):
            return week
    return None


if __name__ == "__main__":
    print(latest_available_week() or "")
