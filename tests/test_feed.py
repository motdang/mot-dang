"""publish/feed.py: files, changes, checksums, refusals. python3 tests/test_feed.py"""
import gzip, hashlib, json, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "publish"))
import feed

bad = 0
def ok(c, m):
    global bad
    bad += not c
    print("  %s %s" % ("ok  " if c else "FAIL", m))

def index(p, places):
    p.write_text(json.dumps({"base": "https://motdang.net/", "generated": "x", "licence": {"compilation": "CC-BY-4.0"},
                             "attribution": "a", "terms": "t", "places": places}), "utf-8")

def row(i, **k):
    return dict({"id": "cm-%d" % i, "slug": "s%d" % i, "province": "cm", "name": "ร้าน %d" % i, "cat": ["food", "market"] if i % 2 else ["food"], "q": "search %d" % i}, **k)

def lines(p):
    return [json.loads(x) for x in gzip.decompress(p.read_bytes()).decode().splitlines()]

with tempfile.TemporaryDirectory() as t:
    t = Path(t); ix, out, st = t / "i.json", t / "out", t / "st"
    run = lambda d, *a: feed.main(["--index", str(ix), "--state", str(st), "--out", str(out), "--date", d, *a])
    index(ix, [row(i) for i in range(20)]); run("2026-12-12")
    m = json.loads((out / "manifest.json").read_text())
    ok(m["records"] == 20 and m["full"]["date"] == "2026-12-12" and m["changes"] == [], "first run: a whole set, no changes")
    allf = out / "full/2026-12-12/all.ndjson.gz"
    ok(len(lines(allf)) == 20 and hashlib.sha256(allf.read_bytes()).hexdigest() == m["full"]["all"]["sha256"], "every record, and the checksum is the file's")
    ok("q" not in lines(allf)[0] and lines(allf)[0]["json"].endswith(".json"), "no search text; the page and its JSON are named")
    ok({(p["category"], p["records"]) for p in m["full"]["parts"]} == {("food", 20), ("market", 10)}, "parts by province and category")
    before = allf.read_bytes()
    index(ix, [row(i, q="other") for i in range(20)]); run("2026-12-13")
    m = json.loads((out / "manifest.json").read_text())
    ok(m["changes"][0]["added"] + m["changes"][0]["changed"] + m["changes"][0]["removed"] == 0, "only the search text moved: nothing changed")
    index(ix, [row(i, name="new") if i == 3 else row(i) for i in range(1, 21)]); run("2026-12-14")
    c = lines(out / "changes/2026-12-14.ndjson.gz"); m = json.loads((out / "manifest.json").read_text())
    ok([(x["op"], x.get("id") or x["record"]["id"]) for x in c] == [("add", "cm-20"), ("change", "cm-3"), ("remove", "cm-0")], "one added, one changed, one removed")
    ok(m["changes"][0]["since"] == "2026-12-13" and m["full"]["date"] == "2026-12-12", "the whole set waits for its week")
    # a reader who follows the manifest ends with the index
    have = {r["id"]: r for r in lines(allf)}
    for ch in sorted(m["changes"], key=lambda x: x["date"]):
        for x in lines(out / ch["url"].replace(feed.BASE, "")):
            if x["op"] == "remove": have.pop(x["id"])
            else: have[x["record"]["id"]] = x["record"]
    ok(have == {"cm-%d" % i: feed.record(row(i, name="new") if i == 3 else row(i), "https://motdang.net/") for i in range(1, 21)}, "whole set + changes = today's index")
    was = (st / "state.json").read_text()
    index(ix, [row(i) for i in range(5)])
    try: run("2026-12-15"); ok(False, "a shrunken index is refused")
    except SystemExit as e: ok("refused" in str(e) and (st / "state.json").read_text() == was, "a shrunken index is refused and nothing kept")
    index(ix, [row(i) for i in range(1, 21)]); run("2026-12-19"); m = json.loads((out / "manifest.json").read_text())
    ok(m["full"]["date"] == "2026-12-19" and len(m["changes"]) == 3, "a week on: a new whole set")
    o2 = t / "o2"; feed.main(["--index", str(ix), "--state", str(t / "s2"), "--out", str(o2), "--date", "2026-12-19"])
    ok((o2 / "full/2026-12-19/all.ndjson.gz").read_bytes() == (out / "full/2026-12-19/all.ndjson.gz").read_bytes(), "same input, same bytes")
print("\n%d FAILED" % bad if bad else "\nall passed"); sys.exit(bool(bad))
