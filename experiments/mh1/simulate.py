#!/usr/bin/env python3
"""SIMULATED DATA, not observations. Runs analyse.py on made-up traffic to see
what it can and cannot tell, before the first day.  python3 simulate.py [runs]

A caller population asks queries; a query has a heavy-tailed number of filter and
page combinations (log-normal, median 3, as a crawl of filter links has). Pages
hold 10 of the query's records. With probability `adopt` an offer-arm query gets
one whole answer (up to 1,000 records); with probability `swap` that caller then
stops reading its pages."""
import random
import sys

import analyse

C64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"


def tag(R, q, i):
    r = random.Random("%s/%d" % (q, i))
    return "".join(r.choices(C64, k=5))


def world(R, queries, adopt, swap, control_leak=0.0):
    ev = []
    for n in range(queries):
        qh, arm = "q%d" % n, "offer" if R.random() < .5 else "control"
        size = min(1300, int(R.lognormvariate(4.2, 1.6)) + 1)
        pages = min(400, max(1, int(R.lognormvariate(1.1, 1.3))))
        base = dict(arm=arm, qh=qh, status=200, mode="full", category="human", agent="Chrome", group="g", rows=6000, ms=900, page=1, filters=0, vec=1, bytes=40000, w=1, shape="")
        take = R.random() < (adopt if arm == "offer" else control_leak)
        if take:
            m = min(1000, size)
            ev.append(dict(base, kind="all", cache="miss", via="r" if arm == "offer" else "", recs="".join(tag(R, qh, i) for i in range(m)), rows=4 * m, vec=0))
            if R.random() < swap:
                pages = max(1, pages // 5)
        for _ in range(pages):
            s = R.randrange(0, max(1, size), 10)
            ev.append(dict(base, kind="page", cache="miss", via="", recs="".join(tag(R, qh, i) for i in range(s, min(size, s + 10)))))
    return ev


def main():
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 40
    print("SIMULATED. %d runs each; 300 bootstrap draws a run.\n" % runs)
    print("%-44s %9s %9s %9s %9s %9s" % ("world", "mean", "success", "CI > 0", "covers 0", "no adopt"))
    real = analyse.boot
    analyse.boot = lambda a, b, B=300, seed=1, i=0, j=1: real(a, b, 300, seed, i, j)
    for name, q, ad, sw in (("nobody takes it, 500 queries", 500, 0, 0), ("nobody takes it, 4,000 queries", 4000, 0, 0),
                            ("1% take it and read on, 4,000", 4000, .01, 0), ("5% take it and read on, 4,000", 4000, .05, 0),
                            ("5% take it and stop reading, 4,000", 4000, .05, 1), ("5% take it and stop reading, 500", 500, .05, 1),
                            ("20% take it and stop reading, 500", 500, .2, 1)):
        m = s = c = z = na = 0
        for r in range(runs):
            v = analyse.verdict(analyse.by_query(world(random.Random("%s%d" % (name, r)), q, ad, sw)))
            m += v["improvement"]; s += v["verdict"].startswith("SUCCESS"); c += v["lo"] > 0; z += v["lo"] <= 0 <= v["hi"]; na += v["verdict"].startswith("NO AD")
        print("%-44s %8.1f%% %8.0f%% %8.0f%% %8.0f%% %8.0f%%" % (name, 100 * m / runs, 100 * s / runs, 100 * c / runs, 100 * z / runs, 100 * na / runs))


if __name__ == "__main__":
    main()
