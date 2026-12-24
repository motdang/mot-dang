#!/usr/bin/env python3
"""The datasets at huggingface.co/NaNoBotCo, brought up to date each night.

Nan, 2026-12-24: "I want all of these collections to update themselves, not stop
at a date in history."

    python3 publish/hf_refresh.py                 every dataset not yet done today
    python3 publish/hf_refresh.py --only places,trade-words
    python3 publish/hf_refresh.py --dry           build and compare; push nothing, record nothing
    python3 publish/hf_refresh.py --status        what each one last did
    python3 publish/hf_refresh.py --only places --fewer-is-right
                                                  push a build that lost a tenth of its rows

launchd runs it hourly (com.nanobotco.hf-refresh). Before 05:00 it leaves: the
bot log exports yesterday just after midnight and the import runs through the
night. After that it takes whatever is not done yet, so a build that failed, or
a Mac that slept, is tried again an hour later. Each builder is its own process
and one failing leaves the others alone.

A dataset is pushed when its files differ from the last push; the date a page
prints does not count as a difference. A build with under nine tenths of the
rows of the last one is not pushed. Two days without a good run puts a line at
the top of STATE.txt (hf-refresh-late.txt, read by state.py).

nightwing-rounds is not here: its own project (github.com/NaNoBotCo/nightwing)
makes and sends it.
"""

import datetime as dt
import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROJECTS = ROOT.parent
sys.path.insert(0, str(ROOT / "publish"))
import hf_push  # noqa: E402

os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"   # the log is a file

WORK = Path.home() / "Library" / "Caches" / "nanobotco-hf"   # builds, removed after each push
SHARED = Path.home() / ".claude" / "state" / "hf"              # what one builder leaves for another
STATE = Path.home() / ".claude" / "state" / "hf-refresh.json"
LATE = Path.home() / ".claude" / "state" / "hf-refresh-late.txt"
LIVE, URLS, SCORES = SHARED / "live-pages.txt", SHARED / "place-urls.json", SHARED / "bench-scores.json"

PY = sys.executable
THAI_NLP = str(PROJECTS / "amulet-estimate" / ".venv" / "bin" / "python")   # pythainlp 5.4
ROOTS = PROJECTS / "thairoots-hf" / "build.py"

# name: (builder, {repo: folder inside the build}). In order: the lexicon's page
# prints the benchmark's scores, and Thai Roots takes its links from the places.
SETS = {
    "places": ([PY, "publish/make_hf_dataset.py"], {"mot-dang-chiang-mai-chiang-rai": "."}),
    "trade-words": ([PY, "publish/make_hf_trade_words.py"], {"thai-trade-words-chiang-mai": "."}),
    "romanisation-bench": ([PY, "publish/make_hf_romanisation_bench.py"],
                           {"thai-place-name-romanisation-benchmark": "."}),
    "rtgs-lexicon": ([PY, "publish/make_hf_rtgs_lexicon.py"], {"thai-rtgs-romanisation-lexicon": "."}),
    "map-doodles": ([PY, "publish/make_hf_map_doodles.py"], {"map-doodles": "."}),
    "thai-roots": ([THAI_NLP, str(ROOTS)],
                   {"thai-roots": "thai-roots", "thai-roots-wiktionary": "thai-roots-wiktionary"}),
    # vk_hf.py compares and pushes by itself: a file a day, a file a month.
    "voight-kampff": ([PY, "vk_hf.py", "--repo", "NaNoBotCo/voight-kampff", "--days"], {}),
}
DAY = re.compile(r"\b20\d\d-\d\d-\d\d\b")


def say(*a):
    print(dt.datetime.now().strftime("%F %T"), *a, flush=True)


def load():
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save(state):
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1))
    tmp.replace(STATE)


def fingerprint(folder):
    """One hash over the files, and the rows in the .jsonl ones."""
    h, rows = hashlib.sha256(), 0
    for f in sorted(p for p in folder.rglob("*") if p.is_file()):
        data = f.read_bytes()
        if f.suffix == ".jsonl":
            rows += data.count(b"\n")
        if f.name == "README.md":
            data = DAY.sub("", data.decode("utf-8")).encode()
        h.update(str(f.relative_to(folder)).encode() + b"\0" + hashlib.sha256(data).digest())
    return h.hexdigest(), rows


def live_pages():
    """The place pages that are up, from the build server's list of what it last published."""
    r = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "nan@motdang-server",
                        "python3 -c 'import json; d = json.load(open(\"/srv/state/published-manifest.json\")); "
                        "print(*[k for k in d.get(\"files\", d) if \"/p/\" in k and k.endswith(\".html\")], sep=\"\\n\")'"],
                       capture_output=True, text=True)
    if r.returncode == 0 and r.stdout.count("\n") > 50000:
        LIVE.write_text(r.stdout)
    elif not LIVE.exists():
        raise RuntimeError("no list of live pages: " + (r.stderr.strip()[-200:] or "too short"))
    else:
        say("  the server did not list its pages; using the list of",
            dt.datetime.fromtimestamp(LIVE.stat().st_mtime).strftime("%F"))


def wait_for_room(minutes=10):
    """Until macOS reports normal memory pressure, or the minutes are up.

    The directory takes 3 GB for half a minute. ~/.claude/bin/memkeeper.py ends the
    largest process when the Mac is short of memory, and on 2026-12-24 that was this.
    """
    for _ in range(minutes * 6):
        r = subprocess.run(["/usr/sbin/sysctl", "-n", "kern.memorystatus_vm_pressure_level"], capture_output=True, text=True)
        if r.stdout.strip() in ("1", ""):
            return
        time.sleep(10)


def build(name, cmd, out):
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    if name == "places":
        live_pages()
    env = {**os.environ, "MD_HF_OUT": str(out), "MD_LIVE_PAGES": str(LIVE), "MD_PLACE_URLS": str(URLS),
           "MD_HF_SCORES": str(SCORES)}
    for go in range(3):
        wait_for_room()
        r = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, timeout=1800)
        if r.returncode != -signal.SIGTERM:
            break
        say(f"  {name}: ended while the Mac was short of memory, try {go + 1} of 3")
        time.sleep(90)
    if r.returncode:
        why = "ended by signal %d" % -r.returncode if r.returncode < 0 else (r.stderr or r.stdout).strip()[-400:]
        raise RuntimeError(why)
    if name == "places":
        with (out / "data" / "places.jsonl").open(encoding="utf-8") as fh:
            urls = {r["id"]: r["url"] for r in map(json.loads, fh) if r["url"]}
        URLS.write_text(json.dumps(urls))
    return r.stdout


def refresh(name, last, dry, fewer):
    """Build one, push what changed. Returns what to record; raises when it did not work."""
    cmd, repos = SETS[name]
    if not repos:
        if dry:
            return {"did": "skipped: vk_hf.py has no dry run"}
        out = build(name, cmd, WORK / name)
        return {"did": next((x for x in out.splitlines() if x.startswith("hf: days")), "ok")}
    out = WORK / name
    done, rec = [], {}
    try:
        build(name, cmd, out)
        for repo, sub in repos.items():
            print_, rows = fingerprint(out / sub)
            was = (last.get("repos") or {}).get(repo) or {}
            rec[repo] = was
            if was.get("print") == print_:
                done.append(f"{repo}: no change, {rows:,} rows")
                continue
            if rows < 0.9 * was.get("rows", 0) and not fewer:
                raise RuntimeError(f"{repo}: {rows:,} rows, was {was['rows']:,}; not pushed (--fewer-is-right pushes it)")
            if not dry:
                hf_push.push(out / sub, "NaNoBotCo/" + repo, message=f"{dt.date.today()}: {rows:,} rows")
                rec[repo] = {"print": print_, "rows": rows, "pushed": dt.date.today().isoformat()}
                # Written as it goes, so a second repo that fails does not send the first again.
                last["repos"] = {**(last.get("repos") or {}), repo: rec[repo]}
            done.append(f"{repo}: {'would push' if dry else 'pushed'}, {rows:,} rows"
                        + (f" (was {was['rows']:,})" if was else ""))
    finally:
        if not dry:
            shutil.rmtree(out, ignore_errors=True)
    return {"did": " · ".join(done), "repos": rec}


def late(state):
    """The line STATE.txt shows when a dataset has gone two days without a good run."""
    edge = (dt.date.today() - dt.timedelta(days=2)).isoformat()
    old = [(n, s) for n, s in state.items() if n in SETS and s.get("ok", s.get("first", "")) < edge]
    if old:
        LATE.write_text("Hugging Face: " + ", ".join(f"{n} last refreshed {s.get('ok', 'never')}" for n, s in old)
                        + f" — {old[0][1].get('error', '')[:120]} · publish/hf_refresh.py --status\n")
    elif LATE.exists():
        LATE.unlink()


def main():
    args, state, today = sys.argv[1:], load(), dt.date.today().isoformat()
    if "--status" in args:
        for n in SETS:
            s = state.get(n, {})
            print(f"{n:20} {s.get('ok', 'never'):12} {s.get('did', '')}" + (f"  ERROR {s['error']}" if s.get("error") else ""))
        return 0
    dry = "--dry" in args
    if "--only" in args:
        names = args[args.index("--only") + 1].split(",")
        if set(names) - set(SETS):
            sys.exit("no such dataset: " + ", ".join(set(names) - set(SETS)))
    else:
        if dt.datetime.now().hour < 5 and not dry:
            return 0
        names = [n for n in SETS if dry or state.get(n, {}).get("ok") != today]
    if not names:
        return 0
    SHARED.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    if not dry:
        lock = (SHARED / "lock").open("w")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            say("another run is going")
            return 0
    bad = 0
    for n in names:
        s = state.setdefault(n, {"first": today})
        try:
            got = refresh(n, s, dry, "--fewer-is-right" in args)
            s.update(got, ok=today)
            s.pop("error", None)
            say(n, "—", got["did"])
        except Exception as e:  # noqa: BLE001 — one dataset failing leaves the next its turn
            bad += 1
            s["error"] = f"{today}: {e}"
            say(n, "FAILED —", e)
        if not dry:
            save(state)
    if not dry:
        late(state)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
