#!/usr/bin/env python3
"""The whole data set and what changed since yesterday, as files machines can take.

Reads the place index the build wrote (docs/api/v1/index.json, the file served at
https://motdang.net/api/v1/index.json) and writes, under --out:

    manifest.json                          what there is, newest first, with SHA-256
    full/<date>/all.ndjson.gz              every record, one a line (once a week)
    full/<date>/<province>-<category>.ndjson.gz
                                           the same records, split; a record with two
                                           categories is in both
    changes/<date>.ndjson.gz               {"op":"add"|"change","record":{…}} and
                                           {"op":"remove","id":…} since the file before

A dated file is never rewritten. A record is the index row without its search
text (`q`), with its page and JSON addresses. Same input, same bytes.

    python3 feed.py --index docs/api/v1/index.json --state STATE --out OUT [--date D] [--full]
    python3 feed.py ... --upload motdang-feed      # new files first, the manifest last

Refuses, and writes nothing, when the index holds fewer than 90% of yesterday's
records (--force goes on). Python 3.9, standard library; --upload needs rclone
and CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID.
"""
import argparse
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.request
from datetime import date
from pathlib import Path

BASE = "https://motdang.net/feed/"
KEEP_CHANGES = 400                  # change files named in the manifest
FULL_EVERY = 7                      # days between whole sets


def dumps(o):
    return json.dumps(o, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def record(row, base):
    r = {k: v for k, v in row.items() if k != "q"}
    if row.get("province") and row.get("slug"):
        page = "%s%s/p/%s" % (base, row["province"], row["slug"])
        r["url"], r["json"] = page + ".html", page + ".json"
    return r


def digest(r):
    return hashlib.sha256(dumps(r).encode()).hexdigest()[:16]


def write_gz(path, lines):
    """gzip without a time or a name, so the same lines are the same bytes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = "".join(x + "\n" for x in lines).encode()
    tmp = path.with_suffix(".tmp")
    with open(tmp, "wb") as f, gzip.GzipFile(fileobj=f, mode="wb", mtime=0, filename="", compresslevel=9) as g:
        g.write(raw)
    os.replace(tmp, path)
    b = path.read_bytes()
    return {"bytes": len(b), "bytes_unpacked": len(raw), "sha256": hashlib.sha256(b).hexdigest()}


def build(index, state_dir, out, day, full=False, force=False):
    ix = json.loads(Path(index).read_text("utf-8"))
    base = ix.get("base", "https://motdang.net/")
    rows = {}
    for p in ix["places"]:
        rows[p["id"]] = record(p, base)
    if not rows:
        sys.exit("feed: the index holds no records")
    state_dir, out = Path(state_dir), Path(out)
    state_dir.mkdir(parents=True, exist_ok=True)
    sp = state_dir / "state.json"
    st = json.loads(sp.read_text()) if sp.exists() else {"hashes": {}, "changes": [], "full": None, "last": None}
    if st["last"] == day and not force:
        print("feed: %s is already written" % day)
        return None
    old = st["hashes"]
    if old and len(rows) < 0.9 * len(old) and not force:
        sys.exit("feed: refused, %d records against %d yesterday" % (len(rows), len(old)))
    new = {i: digest(r) for i, r in rows.items()}
    files = []
    counts = None
    if old:
        add = sorted(i for i in new if i not in old)
        chg = sorted(i for i in new if i in old and new[i] != old[i])
        rem = sorted(i for i in old if i not in new)
        lines = [dumps({"op": "add", "record": rows[i]}) for i in add] + \
                [dumps({"op": "change", "record": rows[i]}) for i in chg] + \
                [dumps({"op": "remove", "id": i}) for i in rem]
        key = "changes/%s.ndjson.gz" % day
        meta = write_gz(out / key, lines)
        files.append(key)
        counts = {"added": len(add), "changed": len(chg), "removed": len(rem)}
        st["changes"] = ([dict(date=day, since=st["last"], url=BASE + key, **counts, **meta)] + st["changes"])[:KEEP_CHANGES]
    due = not st["full"] or (date.fromisoformat(day) - date.fromisoformat(st["full"]["date"])).days >= FULL_EVERY
    if due or full:
        ids = sorted(rows)
        key = "full/%s/all.ndjson.gz" % day
        whole = dict(url=BASE + key, records=len(ids), **write_gz(out / key, (dumps(rows[i]) for i in ids)))
        files.append(key)
        parts, split = [], {}
        for i in ids:
            for c in rows[i].get("cat") or ["none"]:
                split.setdefault((rows[i].get("province") or "xx", c), []).append(i)
        for (prov, cat), part in sorted(split.items()):
            key = "full/%s/%s-%s.ndjson.gz" % (day, prov, cat)
            parts.append(dict(province=prov, category=cat, url=BASE + key, records=len(part),
                              **write_gz(out / key, (dumps(rows[i]) for i in part))))
            files.append(key)
        st["full"] = {"date": day, "all": whole, "parts": parts}
    st["hashes"], st["last"] = new, day
    manifest = {
        "name": "มดแดง Mot Dang · places in Chiang Mai and Chiang Rai",
        "updated": day, "records": len(rows), "index_generated": ix.get("generated"),
        "how": "Take full.all (or the parts you want). After that take each changes file dated after the last one you "
               "read, oldest first. A dated file never changes. Changes files start on %s." %
               (st["changes"][-1]["date"] if st["changes"] else "the next run"),
        "licence": ix.get("licence"), "attribution": ix.get("attribution"), "terms": ix.get("terms"),
        "schema": base + "api/v1/schema.json", "docs": base + "machines",
        "full": st["full"], "changes": st["changes"],
    }
    (out / "manifest.json").parent.mkdir(parents=True, exist_ok=True)
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print("feed: %s, %d records%s, %d files" % (day, len(rows), ", " + dumps(counts) if counts else ", first run", len(files)))
    return st, files


def s3_env():
    """R2's S3 keys from the Cloudflare token: the id, and the SHA-256 of the token."""
    tok, acct = os.environ["CLOUDFLARE_API_TOKEN"], os.environ["CLOUDFLARE_ACCOUNT_ID"]
    ident = None
    for u in ("https://api.cloudflare.com/client/v4/user/tokens/verify",
              "https://api.cloudflare.com/client/v4/accounts/%s/tokens/verify" % acct):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"Authorization": "Bearer " + tok}), timeout=30) as r:
                ident = json.load(r)["result"]["id"]
                break
        except Exception:
            continue
    if not ident:
        sys.exit("feed: the token did not verify; nothing uploaded")
    return dict(os.environ, RCLONE_CONFIG_FEED_TYPE="s3", RCLONE_CONFIG_FEED_PROVIDER="Cloudflare",
                RCLONE_CONFIG_FEED_ENDPOINT="https://%s.r2.cloudflarestorage.com" % acct,
                RCLONE_CONFIG_FEED_ACCESS_KEY_ID=ident, RCLONE_CONFIG_FEED_NO_CHECK_BUCKET="true",
                RCLONE_CONFIG_FEED_SECRET_ACCESS_KEY=hashlib.sha256(tok.encode()).hexdigest())


def upload(out, files, bucket):
    env = s3_env()
    for key in files + ["manifest.json"]:
        p = subprocess.run(["rclone", "copyto", str(Path(out) / key), "feed:%s/%s" % (bucket, key), "--s3-no-head", "--retries", "5"], env=env)
        if p.returncode:
            sys.exit("feed: upload stopped at %s; the live manifest is the one before" % key)
    print("feed: %d files up" % (len(files) + 1))


def main(argv=None):
    a = argparse.ArgumentParser()
    a.add_argument("--index", required=True)
    a.add_argument("--state", required=True)
    a.add_argument("--out", required=True)
    a.add_argument("--date", default=date.today().isoformat())
    a.add_argument("--full", action="store_true")
    a.add_argument("--force", action="store_true")
    a.add_argument("--upload", metavar="BUCKET")
    a = a.parse_args(argv)
    got = build(a.index, a.state, a.out, a.date, a.full, a.force)
    if not got:
        return 0
    st, files = got
    if a.upload:
        upload(a.out, files, a.upload)
    # kept only once the files are up: a failed run is done again tomorrow from the same yesterday
    tmp = Path(a.state) / "state.tmp"
    tmp.write_text(json.dumps(st, ensure_ascii=False))
    os.replace(tmp, Path(a.state) / "state.json")
    if a.upload:
        shutil.rmtree(Path(a.out) / "full", ignore_errors=True)      # they are in the bucket
    return 0


if __name__ == "__main__":
    sys.exit(main())
