"""Diagnose Earthdata/LAADS access without printing the token.

  python pipeline/check_access.py
"""
import os
import requests

URL = "https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A2/2026/334.json"
tok = (os.environ.get("EARTHDATA_TOKEN") or "").strip()
print(f"token length {len(tok)}, parts {tok.count('.') + 1 if tok else 0}, "
      f"starts with 'Bearer': {tok.lower().startswith('bearer')}, has whitespace inside: {any(c.isspace() for c in tok)}")

# Decode the token's public claims (expiry, user) without verifying, to spot an expired or wrong token.
try:
    import base64, json, datetime as dt
    body = tok.split(".")[1] + "=" * (-len(tok.split(".")[1]) % 4)
    claims = json.loads(base64.urlsafe_b64decode(body))
    exp = claims.get("exp")
    print("token issuer:", claims.get("iss"), "| expires:",
          dt.datetime.fromtimestamp(exp, dt.timezone.utc).isoformat() if exp else None,
          "| expired:", (exp or 0) < dt.datetime.now(dt.timezone.utc).timestamp())
except Exception as e:
    print("could not read token claims:", type(e).__name__)

for label, headers in [("no token", {}), ("with token", {"Authorization": f"Bearer {tok}"})]:
    r = requests.get(URL, headers=headers, timeout=60, allow_redirects=True)
    print(f"{label}: HTTP {r.status_code}, type {r.headers.get('content-type')}, "
          f"redirects {[h.status_code for h in r.history]}, body: {r.text[:200]!r}")
