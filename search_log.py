#!/usr/bin/env python3
"""The search bar's own log — read search_eye.

    python3 search_log.py              # last 7 days
    python3 search_log.py 30           # last 30 days (the dataset keeps 90)
    python3 search_log.py --sql "SELECT blob3, SUM(_sample_interval) FROM search_eye GROUP BY blob3"

Nan, 2026-12-07: "leave them out of the log, but allow me to continue analyzing them
on my own." Since then the site Worker writes requests to /find, /search and their
.html pages, and the rows beside them (result taps and judgements from the page,
crawlpay, shares), to the Analytics Engine dataset search_eye instead of traffic_eye.
Same blob order as traffic_eye (publish/edge_gate.js record()); the Voight-Kampff
reports and the public export read traffic_eye and do not see these rows. Search
rows before 7 December stay where they were written, in traffic_eye.

Arrivals are SUM(_sample_interval * double1); event rows carry double1 = 0 and are
counted with SUM(_sample_interval). Same fleet token as traffic.py.
"""
import sys

from traffic import sql, table

DATASET = "search_eye"
HOST = "motdang.net"


def q(select, where, days, group, limit=20, events=False):
    n = "SUM(_sample_interval)" if events else "SUM(_sample_interval * double1)"
    return sql(f"SELECT {select}, {n} AS n FROM {DATASET} "
               f"WHERE blob1 = '{HOST}' AND timestamp > NOW() - INTERVAL '{days}' DAY {where} "
               f"GROUP BY {group} ORDER BY n DESC LIMIT {limit}")


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--sql":
        for row in sql(sys.argv[2]):
            print(row)
        return
    days = int(sys.argv[1]) if len(sys.argv) > 1 else 7

    total = q("blob1 AS site", "", days, "site", 1)
    if not total:
        print(f"No search rows in the last {days} days. Rows start when the Worker carrying the")
        print("SEARCH_LOG binding is deployed (2026-12-07).")
        return
    n_total = int(float(total[0]["n"]))
    print(f"\nmotdang.net search — last {days} day{'s' if days != 1 else ''} — {n_total:,} requests")
    print("=" * 68)

    table("WHO SEARCHED", q("blob2 AS kind", "", days, "kind", 12), "kind",
          "the classifier's call from the User-Agent, a claim")
    table("BY NAME", q("blob3 AS agent", "", days, "agent", 25), "agent")
    table("ANSWERED WITH", q("blob6 AS status", "", days, "status", 10), "status",
          "200 a result page · 402 the search gate's ask · 429 past the day's ceiling · 302 the precepts")
    table("PEOPLE, BY DAY", q("toDate(timestamp) AS day", "AND blob2 = 'human'", days, "day", 90), "day")
    table("MACHINES, BY DAY", q("toDate(timestamp) AS day", "AND blob2 != 'human'", days, "day", 90), "day")
    table("NETWORKS, MACHINES", q("blob16 AS network", "AND blob2 != 'human'", days, "network", 15), "network")
    table("WHAT READERS DID WITH RESULTS",
          q("blob9 AS event", "AND blob8 = 'FIND'", days, "event", 12, events=True), "event",
          "view · view-none (nothing found) · tap · back · judge-good / judge-not")
    table("WORDS THAT FOUND NOTHING (people)",
          q("blob10 AS words", "AND blob8 = 'FIND' AND blob9 = 'view-none' AND blob2 = 'human'",
            days, "words", 20, events=True), "words")
    print()


if __name__ == "__main__":
    main()
