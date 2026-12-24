#!/usr/bin/env python3
"""publish/hf_refresh.py: what it sends, what it leaves, what it refuses.

A pretend builder writes a pretend dataset; the upload is replaced by a list.
Nothing here reaches Hugging Face or the job's own state files.

    python3 tests/test_hf_refresh.py
"""
import datetime as dt
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "publish"))
import hf_push  # noqa: E402
import hf_refresh as H  # noqa: E402

BUILDER = """
import os, pathlib, sys
rows, date = int(sys.argv[1]), sys.argv[2]
o = pathlib.Path(os.environ["MD_HF_OUT"]); (o / "data").mkdir()
(o / "data" / "x.jsonl").write_text("".join('{"n": %d}\\n' % i for i in range(rows)))
(o / "README.md").write_text("built " + date)
"""


def main():
    sent = []
    real_push, hf_push.push = hf_push.push, lambda folder, repo, message="": sent.append(repo)
    bad = []

    def check(what, ok):
        print(("ok    " if ok else "FAIL  ") + what)
        if not ok:
            bad.append(what)

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        H.WORK, H.SHARED, H.LATE = tmp / "work", tmp / "shared", tmp / "late.txt"
        H.wait_for_room = lambda minutes=10: None
        (tmp / "b.py").write_text(BUILDER)

        def run(rows, date="2026-01-01", last=None, dry=False, fewer=False):
            H.SETS = {"t": ([sys.executable, str(tmp / "b.py"), str(rows), date], {"t": "."})}
            last = {} if last is None else last
            last.update(H.refresh("t", last, dry, fewer))
            return last

        s = run(100)
        check("a first build is pushed", sent == ["NaNoBotCo/t"])
        check("the build folder is removed after", not (H.WORK / "t").exists())
        run(100, "2026-01-02", s)
        check("a new date alone is not a new version", len(sent) == 1)
        run(101, "2026-01-03", s)
        check("a new row is", len(sent) == 2)
        run(95, last=s)
        check("a few rows fewer goes up", len(sent) == 3)
        try:
            run(40, last=s)
            check("a build that lost half its rows is refused", False)
        except RuntimeError as e:
            check("a build that lost half its rows is refused", "not pushed" in str(e) and len(sent) == 3)
        run(40, last=s, fewer=True)
        check("--fewer-is-right sends it", len(sent) == 4)
        run(41, last=dict(s), dry=True)
        check("--dry sends nothing", len(sent) == 4)

        day = lambda n: (dt.date.today() - dt.timedelta(days=n)).isoformat()
        H.late({"t": {"ok": day(1)}})
        check("a run yesterday puts no line in STATE", not H.LATE.exists())
        H.late({"t": {"ok": day(3), "error": "no network"}})
        check("three days without one does", H.LATE.exists() and "no network" in H.LATE.read_text())
        H.late({"t": {"ok": day(0)}})
        check("and a good run takes it out", not H.LATE.exists())

    hf_push.push = real_push
    check("sizes", [hf_push.size_category(n) for n in (937, 1000, 99668, 100000)]
          == ["n<1K", "1K<n<10K", "10K<n<100K", "100K<n<1M"])
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
