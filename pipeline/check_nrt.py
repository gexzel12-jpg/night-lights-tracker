"""Check that NOAA-20 Black Marble (VJ146A2) matches the format the pipeline expects."""
import os, requests, h5py, tempfile
tok = (os.environ.get("EARTHDATA_TOKEN") or "").strip()
H = {"User-Agent": "nightlights-pipeline/1.0", "Authorization": f"Bearer {tok}"}
for prod in ["VJ146A2", "VNP46A2"]:
    lst = requests.get(f"https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/{prod}/2026/306.json",
                       headers={"User-Agent": "x"}, timeout=60)
    print(prod, "listing day 306:", lst.status_code, len(lst.json().get("content", [])) if lst.ok else "")
    lst = requests.get(f"https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/{prod}/2026/349.json",
                       headers={"User-Agent": "x"}, timeout=60)
    print(prod, "listing day 349:", lst.status_code, len(lst.json().get("content", [])) if lst.ok else "")
    for y in (2012, 2018):
        l2 = requests.get(f"https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/{prod}/{y}.json", headers={"User-Agent": "x"}, timeout=60)
        days = [i["name"] for i in l2.json().get("content", [])] if l2.ok else []
        print(prod, y, "days:", len(days), days[:2])
name = "VJ146A2.A2026349.h15v09.002.2026350073420.h5"
r = requests.get(f"https://data.laadsdaac.earthdatacloud.nasa.gov/prod-lads/VJ146A2/{name}", headers=H, timeout=120)
p = tempfile.mktemp(suffix=".h5"); open(p, "wb").write(r.content)
with h5py.File(p) as f:
    def show(n, o):
        if isinstance(o, h5py.Dataset):
            print("  ", n, o.shape, o.dtype, {k: o.attrs[k] for k in ("scale_factor", "_FillValue") if k in o.attrs})
    f.visititems(show)
