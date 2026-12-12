#!/usr/bin/env python3
"""The analysis of experiment mh1, fixed before the first day (PROTOCOL.txt).

An event is one machine_eye row (publish/offer.js), as a dict:
  t kind arm qh status cache mode via category agent recs shape group
  rows n ms page filters vec bytes w        (w = Analytics Engine's sample weight)

    python3 analyse.py DATA_DIR            every *.ndjson.gz in it, a text report
"""
import glob
import gzip
import json
import random
import sys
from collections import Counter, defaultdict

OFFER_VIAS = {"r", "h", "l", "p"}         # page, header, head, 402
USD = {"row": 1e-9, "vec": 1024 * 1e-8, "cpu_ms": 2e-8, "req": 3e-7, "log": 2.5e-7}


def load(folder):
    out = []
    for p in sorted(glob.glob(folder + "/*.ndjson.gz")):
        with gzip.open(p, "rt", encoding="utf-8") as f:
            out += [json.loads(x) for x in f]
    return out


def keep(e):
    return e["category"] != "ours" and e["arm"] in ("offer", "control") and e["qh"]


def computed(e):
    """An answer worked out for this request: a page, a JSON answer or a whole answer, not a stored copy."""
    return e["kind"] in ("page", "json", "all") and e["cache"] == "miss" and int(e["status"]) == 200


def recs(e):
    s = e.get("recs") or ""
    return [s[i:i + 5] for i in range(0, len(s), 5)]


def by_query(events):
    """(arm, qh) -> counts; a query is the unit of assignment and of resampling."""
    Q = {}
    for e in events:
        if not keep(e):
            continue
        q = Q.setdefault((e["arm"], e["qh"]), dict(comp=0, page_comp=0, all_comp=0, rows=0, answers=0, asks402=0, hits=0, err=0, db=0,
                                                    all=0, all_offer=0, recs=set(), page_recs=set(), usd=0.0, lean=0))
        w = e.get("w", 1) or 1
        st = int(e["status"])
        if e["kind"] in ("page", "json", "all"):
            q["answers"] += w
            q["rows"] += w * e["rows"]
            q["usd"] += w * (e["rows"] * USD["row"] + e["vec"] * USD["vec"] + 50 * USD["cpu_ms"] + USD["req"] + USD["log"])
            q["hits"] += w * (e["cache"] == "hit")
            q["err"] += w * (st >= 500)
            q["lean"] += w * (e["mode"] == "lean")
        if e["kind"] == "402":
            q["asks402"] += w
        if e["kind"] == "all":
            q["all"] += w
            q["all_offer"] += w * (e["via"] in OFFER_VIAS)
        if computed(e):
            q["comp"] += w
            q["db"] += w * (e["rows"] > 0)
            q["all_comp" if e["kind"] == "all" else "page_comp"] += w
            r = recs(e)
            q["recs"].update(r)
            if e["kind"] != "all":
                q["page_recs"].update(r)
    return Q


def arm_rows(Q, arm):
    return [(v["comp"], len(v["recs"]), v["page_comp"], len(v["page_recs"]), v["usd"], v["answers"], v["db"]) for (a, _), v in Q.items() if a == arm]


def ratio(rows, i=0, j=1):
    d = sum(r[j] for r in rows)
    return sum(r[i] for r in rows) / d if d else float("nan")


def effect(off, con, i=0, j=1):
    a, b = ratio(off, i, j), ratio(con, i, j)
    return 1 - a / b if b and b == b and a == a else float("nan")


def boot(off, con, B=2000, seed=20261213, i=0, j=1):
    """95% interval of the improvement, resampling whole queries in each arm."""
    if len(off) < 2 or len(con) < 2:
        return float("nan"), float("nan")
    R = random.Random(seed)
    out = []
    for _ in range(B):
        x = effect(R.choices(off, k=len(off)), R.choices(con, k=len(con)), i, j)
        if x == x:
            out.append(x)
    out.sort()
    return (out[int(.025 * len(out))], out[int(.975 * len(out)) - 1]) if out else (float("nan"),) * 2


def verdict(Q):
    off, con = arm_rows(Q, "offer"), arm_rows(Q, "control")
    e, (lo, hi) = effect(off, con), boot(off, con)
    shown = sum(v["answers"] - v["all"] + v["asks402"] for (a, _), v in Q.items() if a == "offer")
    uses = sum(v["all_offer"] for (a, _), v in Q.items() if a == "offer")
    quse = {a: (sum(1 for (x, _), v in Q.items() if x == a and v["all"]), sum(1 for (x, _) in Q if x == a)) for a in ("offer", "control")}
    share = lambda a: quse[a][0] / quse[a][1] if quse[a][1] else 0.0
    per = lambda rows: sum(r[1] for r in rows) / len(rows) if rows else float("nan")
    adoption = uses >= 30 and quse["offer"][0] >= 10 and share("offer") > share("control")
    served = per(off) >= 0.9 * per(con) if off and con else False
    if e == e and e >= 0.10 and lo > 0 and adoption and served:
        v = "SUCCESS by the plan's rule"
    elif shown >= 10000 and uses == 0:
        v = "NO ADOPTION: 10,000 offers or more, none taken"
    else:
        v = "NOT SHOWN: the rule is not met"
    return dict(improvement=e, lo=lo, hi=hi, shown=shown, uses=uses, queries_with_all=quse, adoption=adoption, records_kept=served, verdict=v,
                subst=effect(off, con, 2, 3), subst_ci=boot(off, con, i=2, j=3), pages_per_query=(sum(r[2] for r in off) / len(off) if off else 0, sum(r[2] for r in con) / len(con) if con else 0),
                usd_effect=effect(off, con, 4, 1), db_effect=effect(off, con, 6, 1), db_ci=boot(off, con, i=6, j=1))


def pct(x):
    return "n/a" if x != x else "%.1f%%" % (100 * x)


def report(events):
    Q = by_query(events)
    L = []
    p = L.append
    p("Events %d, ours left out %d, outside the arms %d" % (len(events), sum(e["category"] == "ours" for e in events),
                                                            sum(e["category"] != "ours" and not keep(e) for e in events)))
    p("")
    p("%-38s %14s %14s" % ("", "offer", "control"))
    g = {a: [v for (x, _), v in Q.items() if x == a] for a in ("offer", "control")}
    def line(name, f, fmt="{:,.0f}"):
        p("%-38s %14s %14s" % (name, *(fmt.format(f(g[a])) if g[a] else "-" for a in ("offer", "control"))))
    S = lambda k: (lambda vs: sum(v[k] for v in vs))
    line("queries", len)
    line("answers (page, JSON, whole answer)", S("answers"))
    line("402s", S("asks402"))
    line("computed answers", S("comp"))
    line("  results pages and JSON", S("page_comp"))
    line("  whole answers", S("all_comp"))
    line("  of the computed, read the database", S("db"))
    line("from the cache", S("hits"))
    line("5xx", S("err"))
    line("lean answers", S("lean"))
    line("whole-answer requests", S("all"))
    line("  by an offered link", S("all_offer"))
    line("unique records, query by query", lambda vs: sum(len(v["recs"]) for v in vs))
    line("unique records, whole arm", lambda vs: len(set().union(*[v["recs"] for v in vs])))
    line("database rows read", S("rows"))
    line("counted cost, USD", S("usd"), "{:.4f}")
    line("computed answers per record", lambda vs: sum(v["comp"] for v in vs) / max(1, sum(len(v["recs"]) for v in vs)), "{:.5f}")
    v = verdict(Q)
    p("")
    p("PRIMARY  fewer computed answers per unique record: %s  (95%% %s to %s)" % (pct(v["improvement"]), pct(v["lo"]), pct(v["hi"])))
    p("Adoption: %d uses of an offered link in %d offers; queries with a whole answer: offer %d of %d, control %d of %d" %
      (v["uses"], v["shown"], *v["queries_with_all"]["offer"], *v["queries_with_all"]["control"]))
    p("Records a query got, offer at least 90%% of control: %s" % ("yes" if v["records_kept"] else "no"))
    p("Without whole answers on either side (did page reading fall?): %s  (95%% %s to %s); computed pages per query %.2f and %.2f" %
      (pct(v["subst"]), pct(v["subst_ci"][0]), pct(v["subst_ci"][1]), *v["pages_per_query"]))
    p("Only answers that read the database: %s  (95%% %s to %s)" % (pct(v["db_effect"]), pct(v["db_ci"][0]), pct(v["db_ci"][1])))
    p("Counted cost per unique record: %s lower" % pct(v["usd_effect"]))
    p("RESULT   " + v["verdict"])
    p("")
    p("Lateness, ms (median / 95th), computed answers, and taps")
    for a in ("offer", "control"):
        ms = sorted(e["ms"] for e in events if keep(e) and e["arm"] == a and computed(e) and e["kind"] != "all")
        tap = Counter(e["kind"] for e in events if keep(e) and e["arm"] == a and e["category"] == "human" and e["kind"] in ("tap", "view"))
        p("  %-8s %s   result pages left with a tap %d, without %d" % (a, "%d / %d" % (ms[len(ms) // 2], ms[int(.95 * len(ms))]) if ms else "-", tap["tap"], tap["view"]))
    p("")
    p("Who took the whole answer")
    for (ag, via, arm), n in Counter((e["agent"], e["via"] or "(no tag)", e["arm"]) for e in events if e["kind"] == "all" and e["category"] != "ours").most_common(15):
        p("  %6d  %-28s via %-9s %s" % (n, ag[:28], via, arm))
    agents = defaultdict(Counter)
    for e in events:
        if keep(e) and e["kind"] in ("page", "json", "402"):
            agents[e["agent"]][e["arm"]] += 1
    p("")
    p("Who was asked or answered, by arm")
    for ag, c in sorted(agents.items(), key=lambda x: -sum(x[1].values()))[:12]:
        p("  %-28s offer %6d   control %6d" % (ag[:28], c["offer"], c["control"]))
    return "\n".join(L) + "\n", v


if __name__ == "__main__":
    print(report(load(sys.argv[1]))[0])
