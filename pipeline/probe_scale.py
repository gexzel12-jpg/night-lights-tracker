"""Print dtype and attributes of the radiance layer for a few VJ146A2 tiles from different dates."""
import datetime as dt, sys
sys.path.insert(0, "pipeline")
import h5py, numpy as np
import laads
for day in [dt.date(2024, 1, 3), dt.date(2024, 3, 4), dt.date(2024, 9, 4), dt.date(2024, 12, 20), dt.date(2026, 3, 4)]:
    lst = laads.list_day(day)
    url = lst.get((8, 5)) or next(iter(lst.values()))
    p = laads.download(day, url)
    with h5py.File(p, "r") as f:
        def visit(path, obj):
            if isinstance(obj, h5py.Dataset) and path.endswith("DNB_BRDF-Corrected_NTL"):
                a = obj[()]
                good = a[(a >= 0) & (a < 60000)]
                print(day, url.rsplit("/", 1)[-1], obj.dtype, {k: obj.attrs[k] for k in obj.attrs if k in ("scale_factor", "add_offset", "_FillValue", "units", "valid_range")},
                      "median", float(np.median(good)) if good.size else None, "p99", float(np.percentile(good, 99)) if good.size else None, flush=True)
        f.visititems(visit)
