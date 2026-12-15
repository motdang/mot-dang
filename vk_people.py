#!/usr/bin/env python3
"""Which traffic_eye rows filed as 'human' were people: the recount rules (2026-12-15).

Her asks that day: "catch the search scrapers too. separate as many bots from people as you
can, as far back as you can", then, on counting a request as a person only with a sign of
one, "Yes, switch it". Used by vk_export.py (the open data) and served.py.

Why the default runs this way. On motdang.net at least 95% of requests are machines, and the
ones that remained filed as people used browser names on home and phone networks around the
world (search: Brazil 22%, Bangladesh 8%, Thailand 0.6%). The browser script (Cloudflare Web
Analytics) is no clean check either: 660 of its 2,750 page loads 26 Nov to 14 Dec were US
desktop Chrome on Linux, 80 visits of 8 pages each. One sign did separate them: HTTP/3. It
runs on UDP and the scrapers' proxies carry TCP; of the rows filed as people since 26 Nov,
Thailand 80% HTTP/3, China 7%, US 1%, Brazil, Bangladesh and Pakistan 0%.

A row filed as 'human' is a machine when, first match wins:

  A  a hosting or proxy network (publish/hosting_networks.js)               from 26 Nov
  B  Chromium's name over HTTP/1.1                                          from 26 Nov
  D  a script, stylesheet or font asked for with no referrer                all days
  P  a side port (motdang.net:2082 and the like): readers use the plain address  all days

Otherwise, on motdang.net, it is a person only with a sign of one:

  with the connection known (from 26 Nov): HTTP/3, or a page (not search) from Thailand.
      Else: E (a search from abroad) or H (no sign of a reader).
  before that: a page (not search) from Thailand, or from a country where the browser
      script saw a reader, desktop Linux aside, in the 7 days to that day. Else: E, S (a
      search from Thailand) or F (no reader from that country).
  either way, a person by country alone is G when that country's such rows that day come
      to over 10 times what its readers' page loads could make (120 requests a load).

On hongdam.net only A, B, D and P apply: its readers are abroad and the script is not read here.

What it can get wrong: a reader abroad on a first page (browsers use HTTP/2 until they learn
HTTP/3 is there) or on a network that blocks UDP; a reader who searches, before 26 Nov or from
abroad; a reader whose blocker keeps the script off (in September the script counted about
one page load in ten); in a flooded country, its readers that day. D leaves map data, JSON
and /api/ out: the map library fetches them from a worker that sends no referrer.

loggedAs() in publish/classify.js applies A, B, D, P, E and H to each request from 15 Dec 2026.
"""
from __future__ import annotations

import datetime as dt
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

CHROMIUM = {"Chrome", "Edge", "Opera", "Samsung Internet"}
PAGE_FILE = re.compile(r"\.(m?js|css|woff2?)$", re.I)
SEARCH_DOOR = re.compile(r"^/(find|search)(/|\.html)?$|^/api/v1/(search|suggest)(/|$)")
MOTDANG = {"motdang.net", "www.motdang.net"}

NAMES = {
    "A": "data centre",
    "P": "side port",
    "B": "browser name over HTTP/1.1",
    "D": "browser name, page file without the page",
    "E": "search from abroad",
    "H": "no sign of a reader",
    "S": "search, no sign of a reader",
    "F": "no reader from that country that week",
    "G": "country flooded: far more than its readers could ask",
}
LOAD_MAX, FLOOD_X, FLOOD_MIN = 120, 10, 2000


def hosted(asn: str, org: str) -> str | None:
    from vk_export import hosted_network
    return hosted_network(asn, org)


# ── the browser script's readers, desktop Linux aside ─────────────────────────────

_READERS: dict = {}


def readers(a: dt.date, b: dt.date) -> dict:
    """{(utc date iso, country): page loads}, search pages and desktop Linux aside, motdang.net, [a, b)."""
    key = (a, b)
    if key not in _READERS:
        import vk_report as R
        q = ("query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){"
             "x:rumPageloadEventsAdaptiveGroups(limit:10000,filter:{datetime_geq:$s,datetime_lt:$e,"
             "requestHost_in:[\"motdang.net\",\"www.motdang.net\"],"
             "requestPath_notin:[\"/search.html\",\"/find\",\"/find/\"]}){count "
             "dimensions{date countryName deviceType userAgentOS}}}}}")
        out: dict = defaultdict(int)
        s = a
        while s < b:
            e = min(s + dt.timedelta(days=7), b)
            for r in R.gql(q, s, e)["x"]:
                m = r["dimensions"]
                if m["deviceType"] == "desktop" and m["userAgentOS"] == "Linux":
                    continue
                out[(m["date"], m["countryName"])] += r["count"]
            s = e
        _READERS[key] = dict(out)
    return _READERS[key]


def reader_countries(day: dt.date) -> set:
    got = readers(day - dt.timedelta(days=6), day + dt.timedelta(days=1))
    return {c for (d, c), n in got.items() if n > 0}


# ── one row ──────────────────────────────────────────────────────────────────────

def rule(r: dict, readers_by_day: dict) -> str | None:
    """A machine rule's letter, 'p' for a person by a sign of one (HTTP/3), 'c' for a person
    by country alone (open to G), or None (hongdam.net, nothing against it)."""
    agent, path, host = r.get("blob3", ""), r.get("blob4", ""), r.get("blob1", "")
    country, conn = r.get("blob5", ""), r.get("blob18") or ""
    if hosted(r.get("blob15", ""), r.get("blob16", "")):
        return "A"
    if agent in CHROMIUM and conn.startswith("HTTP/1.1"):
        return "B"
    if not r.get("blob7") and PAGE_FILE.search(path) and path != "/sw.js":
        return "D"
    if ":" in host:
        return "P"
    if host not in MOTDANG:
        return None
    search = bool(SEARCH_DOOR.search(path))
    if conn:
        if conn.startswith("HTTP/3"):
            return "p"
        if country == "TH" and not search:
            return "c"
        return "E" if search and country != "TH" else "H"
    if search:
        return "E" if country != "TH" else "S"
    if country == "TH":
        return "c"
    d = r["timestamp"][:10]
    if country in readers_by_day.get(d, set()):
        return "c"
    return "F"


def caller(r: dict, k: str) -> str:
    if k == "A":
        return f"{NAMES['A']} · {hosted(r.get('blob15', ''), r.get('blob16', ''))}"
    return NAMES[k]


def split(rows: list[dict]) -> tuple[list[dict], list[dict], dict]:
    """'human' rows → (machines relabelled, people, requests moved per rule name)."""
    days = sorted({r["timestamp"][:10] for r in rows})
    rd = {d: reader_countries(dt.date.fromisoformat(d)) for d in days}
    n = lambda r: float(r.get("_sample_interval") or 1) * float(r.get("double1") or 0)  # noqa: E731
    marked = [(r, rule(r, rd)) for r in rows]
    by_country: dict = defaultdict(float)
    for r, k in marked:
        if k == "c":
            by_country[r.get("blob5", "")] += n(r)
    loads: dict = defaultdict(int)
    if days:
        got = readers(dt.date.fromisoformat(days[0]), dt.date.fromisoformat(days[-1]) + dt.timedelta(days=1))
        for (d, c), x in got.items():
            if d in days:
                loads[c] += x
    flooded = {c for c, x in by_country.items() if x > max(FLOOD_X * LOAD_MAX * loads[c], FLOOD_MIN)}
    machines, people, moved = [], [], defaultdict(float)
    for r, k in marked:
        if k == "c" and r.get("blob5", "") in flooded:
            k = "G"
        if k in (None, "p", "c"):
            people.append(r)
        else:
            machines.append({**r, "blob2": "other", "blob3": caller(r, k)})
            moved[k] += n(r)
    return machines, people, dict(moved)


# ── the browser script's visits: readers, our own, and bots (2026-12-15) ─────────────
#
# Her asks that day: "recalculate excluding likely internal human traffic and any other
# likely bots misattributed as humans", then "republish with these numbers". Her word on
# visits with no link in: "probably me or Beer 90% of the time".
#
# A visit counted by Cloudflare Web Analytics is, first match wins:
#   bot       headless Chrome (ours: test scripts on the Mac in Thailand) · desktop Linux ·
#             from abroad with no link in (the 9–15 Nov search flood was 6,764 of these) ·
#             WeChat's link checker
#   internal  a link in from localhost, our Workers, or (in Thailand) our GitHub pages ·
#             a desktop Mac in Thailand with no link in (Nan's, and Claude's browsers)
#   thai      Thailand, no link in: counted 90% internal, 10% reader
#   reader    came by a link from somewhere else (Facebook, Google, LINE, Reddit...)

INTERNAL_SHARE = 0.9          # of Thai visits with no link in (her word, 2026-12-15)
INTERNAL_REF = ("127.0.0.1", "localhost", "workers.dev", "nanobotco.github.io")
BEACON_SEARCH = ("/search.html", "/find", "/find/")


def visit_kind(dims: dict) -> str:
    """bot | internal | thai | reader, for one row of rumPageloadEventsAdaptiveGroups dimensions
    (countryName, deviceType, userAgentBrowser, userAgentOS, refererHost, requestPath)."""
    ref = dims.get("refererHost") or ""
    th = dims.get("countryName") == "TH"
    if dims.get("userAgentBrowser") == "ChromeHeadless":
        return "bot"
    if dims.get("deviceType") == "desktop" and dims.get("userAgentOS") == "Linux":
        return "bot"
    if not th and not ref:
        return "bot"
    if "weixin110" in ref:
        return "bot"
    if any(x in ref for x in INTERNAL_REF) and (th or "github" not in ref):
        return "internal"
    if th and not ref and dims.get("deviceType") == "desktop" and dims.get("userAgentOS") == "MacOSX":
        return "internal"
    if th and not ref:
        return "thai"
    return "reader"


def visit_split(rows: list[dict]) -> dict:
    """Rows with 'visits' and the dimensions above → {'readers', 'internal', 'bots'} (floats)."""
    t = defaultdict(float)
    for r in rows:
        t[visit_kind(r)] += r["visits"]
    return {"readers": t["reader"] + (1 - INTERNAL_SHARE) * t["thai"],
            "internal": t["internal"] + INTERNAL_SHARE * t["thai"],
            "bots": t["bot"]}


def reader_weight(dims: dict) -> float:
    """How much of one visit with these dimensions counts as a reader."""
    k = visit_kind(dims)
    return 1.0 if k == "reader" else (1 - INTERNAL_SHARE) if k == "thai" else 0.0


BEACON_DIMS = "countryName deviceType userAgentBrowser userAgentOS refererHost requestPath"


def beacon_rows(a: dt.date, b: dt.date, hosts=("motdang.net", "www.motdang.net")) -> list[dict]:
    """Every beacon row on those hosts in [a, b), with its date and the dimensions above."""
    import json as _json
    import vk_report as R
    q = ("query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){"
         f"x:rumPageloadEventsAdaptiveGroups(limit:10000,filter:{{datetime_geq:$s,datetime_lt:$e,requestHost_in:{_json.dumps(list(hosts))}}})"
         f"{{count sum{{visits}} dimensions{{date datetimeHour {BEACON_DIMS}}}}}}}}}}}")
    out, s = [], a
    while s < b:
        e = min(s + dt.timedelta(days=2), b)
        x = R.gql(q, s, e)["x"]
        if len(x) >= 10000:
            raise RuntimeError(f"beacon rows capped at {s}")
        out += [{**r["dimensions"], "loads": r["count"], "visits": r["sum"]["visits"]} for r in x]
        s = e
    return out
