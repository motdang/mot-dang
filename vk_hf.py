#!/usr/bin/env python3
"""Voight-Kampff data on Hugging Face: the monthly files and a dataset card.

Her pick 2026-11-26: "GitHub + Hugging Face". The account is hers to make; its write token
goes in the token store as HUGGINGFACE_TOKEN (~/.claude/bin/token save HUGGINGFACE_TOKEN).

    python3 vk_hf.py --repo <user-or-org>/voight-kampff     # card + every month in the GitHub releases
    python3 vk_hf.py --repo <...> --month 2026-11
    python3 vk_hf.py --repo <...> --card                    # the card alone
    python3 vk_hf.py --repo <...> --days                    # each day since the last whole month, readers.csv, card

Files land as data/bots-<month>.parquet and data/people-<month>.csv.gz, the same files as the
GitHub release for that month (NaNoBotCo/voight-kampff-data), so the dataset viewer reads them.
A month still running is there by the day, data/bots-<day>.parquet and data/people-<day>.csv.gz,
the files at motdang.net/voight-kampff/data/. The commit that adds the month takes its days out.
publish/hf_refresh.py runs --days each night.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import vk_export as X  # noqa: E402

GH = X.REPO
WORK = ROOT / "data" / "voight-kampff" / "export" / "hf"


def token() -> str:
    r = subprocess.run([str(Path.home() / ".claude" / "bin" / "token"), "get", "HUGGINGFACE_TOKEN"], capture_output=True, text=True)
    if r.returncode or not r.stdout.strip():
        sys.exit("no HUGGINGFACE_TOKEN in the token store")
    return r.stdout.strip()


def spans(files: list[str]) -> list[str]:
    """The months and days the dataset has, off its file names: 2026-11, 2026-12-01 …"""
    return sorted(f[len("data/bots-"):-len(".parquet")] for f in files
                  if f.startswith("data/bots-") and f.endswith(".parquet"))


def file_rows(repo: str, have: list[str]) -> int:
    """Rows in the bots files themselves. The index counts September to November as recounted
    on 15 Dec 2026; data/ has those months as first published, four million rows fewer."""
    import duckdb
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs")
    urls = [f"https://huggingface.co/datasets/{repo}/resolve/main/data/bots-{h}.parquet" for h in have]
    con.execute("SET enable_progress_bar=false")
    return con.execute("SELECT count(*) FROM read_parquet(?)", [urls]).fetchone()[0]


def card(repo: str, have: list[str]) -> str:
    ix = X.get_json("index.json") or {"days": []}
    days = ix["days"]
    rows = sum(d["rows"] for d in days)
    months, single = [h for h in have if len(h) == 7], [h for h in have if len(h) == 10]
    here_rows = file_rows(repo, have)
    span = ", ".join(dt.date.fromisoformat(m + "-01").strftime("%B %Y") for m in months)
    if single:
        a, b = (dt.date.fromisoformat(x) for x in (single[0], single[-1]))
        span += f", and {a.day} {a:%B} to {b.day} {b:%B %Y} by the day"
    fields = "\n".join(f"| `{n}` | {t} | {w} |" for n, t, w in X.BOT_FIELDS)
    pfields = "\n".join(f"| `{n}` | {t} | {w} |" for n, t, w in X.PEOPLE_FIELDS)
    return f"""---
license: cc-by-4.0
pretty_name: Voight-Kampff — every bot request to motdang.net
tags:
- web-crawlers
- bots
- ai-crawlers
- tls-fingerprinting
- web-traffic
- logs
size_categories:
- 10M<n<100M
configs:
- config_name: bots
  data_files: "data/bots-*.parquet"
  default: true
- config_name: people
  data_files: "data/people-*.csv.gz"
---

# Voight-Kampff: every bot request to motdang.net

Every request bots made to [motdang.net](https://motdang.net) (a map and directory of Chiang Mai, in Thai and English) and hongdam.net, one row each, to the second.

Here: {span}, {here_rows:,} rows. A month still running has one file a day; when it ends they become one file for the month. The daily files at motdang.net run from 8 Sept 2026 to {days[-1]['day'] if days else ''} ({rows:,} rows) and add a day each night. From 26 Nov 2026 each row also carries the caller's network, the Cloudflare data centre that answered, its TLS fingerprints (SHA-1 of the cipher list and of the extensions) and the TCP round trip.

People appear only as counts per hour, page and country, in the `people` config.

Recounted 15 Dec 2026: on motdang.net a browser name counts as a person only with a sign of one: HTTP/3 (the scrapers' proxies carry TCP only), or a page, not search, from Thailand; before 26 Nov, when the connection was not yet logged, a page from Thailand or from a country where Cloudflare Web Analytics saw a reader that week (desktop Linux aside). Everything else is in `bots`, kind `other`, its reason in `caller`. September to November as recounted are in `recounted-2026-12-15/`; the files under `data/` are as first published; months from December are recounted already. 8 to 14 Sep could not be recounted. Rules and what they can get wrong: https://motdang.net/voight-kampff/data/README.txt `readers.csv` (15 Dec 2026) counts motdang.net each day as readers, the site's own visits and bots by Cloudflare Web Analytics, and the requests that leaves to machines: 15 Sep to 14 Dec, 1,385 reader visits (15 a day) and 99.66% of requests machines. `people` files still carry everything the log filed as people, the site's own visits and machines it cannot tell apart included.

- Daily files, refreshed each night: https://motdang.net/voight-kampff/data/
- Monthly releases on GitHub: https://github.com/{GH}/releases
- Ask it in your browser with SQL: https://motdang.net/voight-kampff/#ask
- What the site makes of it, every night and every week: https://motdang.net/voight-kampff/

The log is Cloudflare Workers Analytics Engine, written by the site's own Worker on every request. When busy it stores one row in N and says so in `weight`: requests = `SUM(weight * counted)`. No addresses are logged.

## bots

| field | type | what |
|---|---|---|
{fields}

## people

| field | type | what |
|---|---|---|
{pfields}

## Licence

CC BY 4.0. Credit: motdang.net Voight-Kampff, https://motdang.net/voight-kampff/
"""


def months_released() -> list[str]:
    r = subprocess.run(["gh", "release", "list", "-R", GH, "--json", "tagName", "-L", "200"], capture_output=True, text=True)
    return sorted(x["tagName"] for x in json.loads(r.stdout or "[]"))


def put_card(api, repo: str, extra: tuple = ()) -> None:
    """The dataset card, off the files that are there, with any other files in the same commit."""
    from huggingface_hub import CommitOperationAdd
    text = card(repo, spans(api.list_repo_files(repo, repo_type="dataset")))
    api.create_commit(repo, [CommitOperationAdd("README.md", text.encode()), *extra], repo_type="dataset",
                      commit_message="Dataset card")


def put_days(api, repo: str) -> list[str]:
    """Each exported day the dataset has neither by itself nor in a whole month, one commit for all."""
    from huggingface_hub import CommitOperationAdd
    have = set(spans(api.list_repo_files(repo, repo_type="dataset")))
    first = max((h for h in have if len(h) == 7), default="")
    new = [d for d in (X.get_json("index.json") or {"days": []})["days"]
           if d["day"] not in have and d["day"][:7] > first]
    ops = []
    for d in new:
        for kind, key, ext in (("bots", "parquet", "parquet"), ("people", "people", "csv.gz")):
            f = WORK / f"{kind}-{d['day']}.{ext}"
            subprocess.run(["curl", "-sf", "--retry", "3", "-A", "Mozilla/5.0", "-o", str(f),
                            f"{X.BASE}/{d['files'][key]['path']}"], check=True)
            if hashlib.sha256(f.read_bytes()).hexdigest() != d["files"][key]["sha256"]:
                sys.exit(f"{f.name}: not the file the index lists")
            ops.append(CommitOperationAdd(f"data/{f.name}", str(f)))
    if ops:
        name = new[0]["day"] if len(new) == 1 else f"{new[0]['day']} to {new[-1]['day']}"
        api.create_commit(repo, ops, repo_type="dataset", commit_message=f"bots and people, {name}")
        for op in ops:
            Path(op.path_or_fileobj).unlink()
    return [d["day"] for d in new]


def main() -> None:
    args = sys.argv[1:]
    repo = args[args.index("--repo") + 1]
    months = ([args[args.index("--month") + 1]] if "--month" in args
              else [] if {"--card", "--days"} & set(args) else months_released())
    from huggingface_hub import CommitOperationAdd, CommitOperationDelete, HfApi
    api = HfApi(token=token())
    api.create_repo(repo, repo_type="dataset", exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    if "--days" in args:
        new = put_days(api, repo)
        print("hf: days", ", ".join(new) or "none new")
        readers = subprocess.run(["curl", "-sf", "-A", "Mozilla/5.0", f"{X.BASE}/readers.csv"],
                                 capture_output=True, check=True).stdout
        put_card(api, repo, (CommitOperationAdd("readers.csv", readers),))
        return
    for m in months:
        subprocess.run(["gh", "release", "download", m, "-R", GH, "-D", str(WORK), "--clobber",
                        "-p", "voight-kampff-*"], check=True)
        there = api.list_repo_files(repo, repo_type="dataset")
        ops = [CommitOperationDelete(f) for f in there if f.startswith((f"data/bots-{m}-", f"data/people-{m}-"))]
        for kind, ext in (("bots", "parquet"), ("people", "csv.gz")):
            ops.append(CommitOperationAdd(f"data/{kind}-{m}.{ext}", str(WORK / f"voight-kampff-{kind}-{m}.{ext}")))
        api.create_commit(repo, ops, repo_type="dataset", commit_message=f"bots and people, {m}")
        for f in WORK.glob(f"voight-kampff-*-{m}.*"):
            f.unlink()
        print("hf:", m)
    put_card(api, repo)
    print(f"https://huggingface.co/datasets/{repo}")


if __name__ == "__main__":
    main()
