#!/usr/bin/env python3
"""One door to Hugging Face, so four builders do not grow four dialects.

The token is HUGGINGFACE_TOKEN in the token store. It belongs to the account
NaNoBotCo — a user, not an organisation — which is why every repo id below
starts with that and not with an org that does not exist.

Each make_hf_*.py writes a complete repo folder and stops; this uploads one.
hf_refresh.py does both for every dataset, each night.

    python3 publish/hf_push.py <folder> <repo_id> [--space] [--sdk static]
"""

import os
import subprocess
import sys
from pathlib import Path


def out_dir(default):
    """Where a builder writes: its own folder in publish/, or the one hf_refresh.py names."""
    return Path(os.environ.get("MD_HF_OUT") or default)


def size_category(n):
    """The size tag Hugging Face files a dataset under, from its row count."""
    for top, tag in ((10**3, "n<1K"), (10**4, "1K<n<10K"), (10**5, "10K<n<100K"),
                     (10**6, "100K<n<1M"), (10**7, "1M<n<10M")):
        if n < top:
            return tag
    return "10M<n<100M"


def token():
    """Her write token, from the token store (~/.claude/bin/token save HUGGINGFACE_TOKEN)."""
    r = subprocess.run([str(Path.home() / ".claude" / "bin" / "token"), "get", "HUGGINGFACE_TOKEN"],
                       capture_output=True, text=True)
    if r.returncode or not r.stdout.strip():
        raise RuntimeError("no HUGGINGFACE_TOKEN in the token store")
    return r.stdout.strip()


def push(folder, repo_id, repo_type="dataset", private=False, sdk=None,
         message="build from motdang publish/"):
    """The folder as the repo's next version. A file gone from one of its
    subfolders (data/, images/, svg/) goes from the repo too."""
    from huggingface_hub import HfApi
    folder = Path(folder)
    api = HfApi(token=token())
    kw = {"repo_id": repo_id, "repo_type": repo_type,
          "exist_ok": True, "private": private}
    if sdk:
        kw["space_sdk"] = sdk
    api.create_repo(**kw)
    api.upload_folder(folder_path=str(folder), repo_id=repo_id,
                      repo_type=repo_type, commit_message=message,
                      delete_patterns=[f"{d.name}/*" for d in folder.iterdir() if d.is_dir()])
    kind = "spaces" if repo_type == "space" else "datasets"
    return f"https://huggingface.co/{kind}/{repo_id}"


if __name__ == "__main__":
    argv = sys.argv[1:]
    space = "--space" in argv
    sdk = "static"
    if "--sdk" in argv:
        sdk = argv[argv.index("--sdk") + 1]
        argv = [a for i, a in enumerate(argv)
                if i not in (argv.index("--sdk"), argv.index("--sdk") + 1)]
    args = [a for a in argv if not a.startswith("--")]
    folder, repo_id = Path(args[0]), args[1]
    print(push(folder, repo_id,
               repo_type="space" if space else "dataset",
               sdk=sdk if space else None))
