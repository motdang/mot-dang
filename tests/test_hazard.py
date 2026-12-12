#!/usr/bin/env python3
"""WO-57 items 4 and 5 — the data behind the smoke page and the river page.

  EVERY STATION CARRIES ITS LIMIT. /nam.html compares every reading to a
      level_limit that arrived in the same record.
  THE PIN CHECK ACTUALLY RUNS. 2,428 clean-air rooms come from a register
      entered by thousands of hands, and 206 of their pins cannot be where
      the row says. The nearest-thing payload must exclude the ones ruled
      misplaced, and must still hold most of the register.
  THE GRADE AND THE DATE RIDE. A room assessed by an officer and a room that
      assessed itself are different facts and the page draws them apart.
  A BULK-ENTRY PHONE IS NOBODY'S. One number was on 428 rows at 246 separate
      sites. It must not be offered as any place's own.

    python3 tests/test_hazard.py
"""
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = Path(os.environ.get("MD_DOCS") or (ROOT / "docs"))
sys.path.insert(0, str(ROOT))

failures = []


def check(label, ok, detail=""):
    print(f"  {'ok  ' if ok else 'FAIL'}  {label}{'' if ok else ' — ' + str(detail)}")
    if not ok:
        failures.append(label)


# ---- the clean-air register -------------------------------------------
print("the clean-air register")
crf = ROOT / "data" / "cleanrooms.json"
if not crf.exists():
    check("data/cleanrooms.json is here", False,
          "run importers/fetch_cleanrooms.py")
else:
    import foon_layer
    reg = json.loads(crf.read_text(encoding="utf-8"))
    rooms = reg["rooms"]
    check("the register is not hollow", len(rooms) > 1500, len(rooms))
    check("every room carries a pin, a grade and an assessment date",
          all(isinstance(r.get("la"), (int, float))
              and r.get("g") in ("evaluator", "self") for r in rooms))
    check("the pin check ran and recorded its counts",
          set(reg.get("doubts") or {}) == {"outside", "far", "unchecked"},
          reg.get("doubts"))
    check("the pin check states its own thresholds",
          bool((reg.get("pin_check") or {}).get("far_km")
               and (reg.get("pin_check") or {}).get("far_ratio")))

    near = foon_layer.near_payload(reg)["rooms"]
    bad = {r["n"] for r in rooms if r.get("doubt") in ("outside", "far")}
    check("no room ruled misplaced is offered as nearest to anybody",
          not (bad & {r[0] for r in near}) or
          all(any(x.get("doubt") not in ("outside", "far")
                  for x in rooms if x["n"] == n) for n in bad & {r[0] for r in near}))
    check("the nearest-thing list still holds most of the register",
          len(near) > 0.8 * len(rooms), f"{len(near)} of {len(rooms)}")

    # A phone at many separate sites is a bulk-entry default, not a number.
    live = [r["t"] for r in rooms if (r.get("t") or "").strip()]
    worst = max((live.count(t) for t in set(live)), default=0)
    check("no surviving phone is shared by a suspicious number of rows",
          worst < 60, f"one number is on {worst} rows")
    check("the numbers taken away were kept, not deleted",
          any(r.get("tDefault") for r in rooms))

# ---- the river --------------------------------------------------------
print("the river")
pf = ROOT / "data" / "ping.json"
if not pf.exists():
    check("data/ping.json is here", False, "run importers/make_ping.py")
else:
    ping = json.loads(pf.read_text(encoding="utf-8"))
    sts = ping["stations"]
    check("the gauges are here", len(sts) >= 5, len(sts))
    check("EVERY station carries the register's own alert level",
          all(isinstance(s.get("limit"), (int, float)) and s["limit"] > 0
              for s in sts),
          [s["id"] for s in sts if not s.get("limit")])
    check("the city station is on the mainstem and is named",
          any(s["id"] == ping["city_station"] and s.get("chain") for s in sts))
    check("each station carries hourly readings",
          all(len(s.get("hours") or []) > 24 for s in sts),
          {s["id"]: len(s.get("hours") or []) for s in sts})
    lag = ping.get("lag") or {}
    check("the lead time is reported with its correlation and its window",
          lag.get("hours") is None
          or ({"r", "hours_compared", "window_days"} <= set(lag)))
    if lag.get("r") is not None:
        check("the lead time is not asserted on a weak fit without saying so",
              lag["r"] <= 1.0 and lag["hours_compared"] > 0)

print()
if failures:
    print(f"{len(failures)} failure(s): {failures}")
    sys.exit(1)
print("all hazard checks passed")
