#!/usr/bin/env python3
"""mh1, once a day: fetch yesterday's machine_eye rows, keep them, run the fixed
analysis, apply the stops. launchd com.nanobotco.mh1-daily, 08:50 Bangkok.

    python3 daily.py [--data DIR] [--no-stop]

Reads Cloudflare with the Mac's cfenv credentials. A stop deploys search-count
with EXP "off" (reversible: deploy it again)."""
import datetime as dt
import gzip
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

import analyse

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
DATA = Path.home() / "Developer/machine-hospitality-data"
FROM, UNTIL = dt.date(2026, 12, 13), dt.date(2026, 12, 27)
COLS = ["kind", "arm", "qh", "status", "cache", "mode", "via", "category", "agent", "recs", "colo", "exp", "shape", "group"]
NUMS = ["one", "rows", "n", "ms", "page", "filters", "vec", "bytes"]


def creds():
    env = {}
    for l in subprocess.run(["zsh", "-c", "~/.claude/bin/cfenv"], capture_output=True, text=True).stdout.splitlines():
        if l.startswith("export "):
            k, v = l[7:].split("=", 1)
            env[k] = v.strip("'\"")
    return env


def sql(env, q):
    r = urllib.request.Request("https://api.cloudflare.com/client/v4/accounts/%s/analytics_engine/sql" % env["CLOUDFLARE_ACCOUNT_ID"],
                               data=q.encode(), headers={"authorization": "Bearer " + env["CLOUDFLARE_API_TOKEN"]})
    return json.load(urllib.request.urlopen(r, timeout=180))["data"]


def fetch(env, day):
    sel = ", ".join(["timestamp", "_sample_interval w"] + ["blob%d %s" % (i + 1, "grp" if c == "group" else c) for i, c in enumerate(COLS)] +
                    ["double%d %s" % (i + 1, c) for i, c in enumerate(NUMS)])
    out = []
    for h in range(24):
        a = dt.datetime.combine(day, dt.time(h))
        b = a + dt.timedelta(hours=1)
        rows = sql(env, "SELECT %s FROM machine_eye WHERE timestamp >= toDateTime('%s') AND timestamp < toDateTime('%s') LIMIT 1000000" % (sel, a, b))
        for r in rows:
            r["group"], r["t"] = r.pop("grp"), r.pop("timestamp")
            for k in NUMS + ["w"]:
                r[k] = float(r[k])
        out += rows
    return out


def stop_reasons(events, day):
    why = []
    d = [e for e in events if e["t"][:10] == str(day) and e["category"] != "ours" and e["kind"] in ("page", "json", "all")]
    bad = sum(int(e["status"]) >= 500 for e in d)
    if bad > 50 and bad > 0.05 * len(d):
        why.append("5xx: %d of %d search answers on %s" % (bad, len(d), day))
    t = {a: [sum(1 for e in events if e["arm"] == a and e["category"] == "human" and e["kind"] == k) for k in ("tap", "view")] for a in ("offer", "control")}
    n = {a: sum(t[a]) for a in t}
    if min(n.values()) >= 200 and t["offer"][0] / n["offer"] < 0.5 * t["control"][0] / n["control"]:
        why.append("people tap less in the offer arm: %s" % t)
    v = analyse.verdict(analyse.by_query(events))
    if v["shown"] >= 10000 and v["uses"] == 0:
        why.append("%d offers, none taken" % v["shown"])
    return why


def main():
    data = Path(sys.argv[sys.argv.index("--data") + 1]) if "--data" in sys.argv else DATA
    data.mkdir(parents=True, exist_ok=True)
    today = dt.datetime.now(dt.timezone.utc).date()
    env = creds()
    d = FROM
    while d < min(today, UNTIL):
        f = data / ("%s.ndjson.gz" % d)
        if not f.exists():
            rows = fetch(env, d)
            with gzip.open(str(f) + ".tmp", "wt", encoding="utf-8") as g:
                g.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
            os.replace(str(f) + ".tmp", f)
        d += dt.timedelta(days=1)
    events = analyse.load(str(data))
    done = min(today, UNTIL)
    days = max(0, (done - FROM).days)
    head = "EXPERIMENT mh1 · day %d of 14 · data to %s 00:00 UTC%s\n\n" % (days, done, " · FINAL" if done >= UNTIL else "")
    text = head + (analyse.report(events)[0] if events else "No rows yet.\n")
    off = data / "STOPPED.txt"
    why = stop_reasons(events, today - dt.timedelta(days=1)) if events and today <= UNTIL and not off.exists() else []
    if why and "--no-stop" not in sys.argv:
        p = subprocess.run(["npx", "--yes", "wrangler@4", "deploy", "--var", "EXP:off"], cwd=ROOT / "search-count", env=dict(os.environ, **env), capture_output=True, text=True)
        off.write_text("%s\n%s\nwrangler exit %d\n" % (dt.datetime.now(), "\n".join(why), p.returncode))
    if off.exists():
        text += "\nSTOPPED\n" + off.read_text()
    (data / "report.txt").write_text(text, "utf-8")
    print(text)


if __name__ == "__main__":
    main()
