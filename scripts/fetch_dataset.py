# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Download a targeted subset of the Eating Sound Collection (Kaggle, PDDL).

The full dataset is ~6.7 GB; we only need a few dozen clips per food class.

Auth: KAGGLE_USERNAME + KAGGLE_KEY env vars, or ~/.kaggle/kaggle.json.
A KGAT_... token in KAGGLE_KEY is sent as a bearer token.

Usage:
  uv run scripts/fetch_dataset.py --list                 # write file index only
  uv run scripts/fetch_dataset.py --per-class 40         # download clips
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import random
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
INDEX = RAW / "file_index.json"
OWNER, SLUG = "mashijie", "eating-sound-collection"
API = "https://www.kaggle.com/api/v1"

# Food classes used by the Northstar demo meals.
CLASSES = ["burger", "fries", "drinks", "carrots", "chocolate", "pizza",
           "salmon", "noodles", "pickles", "ice-cream", "chips", "wings"]


def auth_header() -> dict[str, str]:
    user, key = os.environ.get("KAGGLE_USERNAME"), os.environ.get("KAGGLE_KEY")
    if not key:
        cfg = Path.home() / ".kaggle" / "kaggle.json"
        if cfg.exists():
            d = json.loads(cfg.read_text())
            user, key = d.get("username"), d.get("key")
    if not key:
        sys.exit("Set KAGGLE_USERNAME/KAGGLE_KEY or create ~/.kaggle/kaggle.json")
    key = key.strip()
    if key.startswith("KGAT_"):
        return {"Authorization": f"Bearer {key}"}
    tok = base64.b64encode(f"{user.strip()}:{key}".encode()).decode()
    return {"Authorization": f"Basic {tok}"}


def get(url: str, headers: dict[str, str], tries: int = 8) -> bytes:
    import time
    import urllib.error
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or i == tries - 1:
                raise
            wait = float(e.headers.get("Retry-After") or 0) or min(60, 2 ** i * 2)
            time.sleep(wait)
    raise RuntimeError("unreachable")


def list_files(headers) -> list[dict]:
    files, token = [], None
    while True:
        q = {"pageSize": 200}
        if token:
            q["pageToken"] = token
        d = json.loads(get(f"{API}/datasets/list/{OWNER}/{SLUG}?{urllib.parse.urlencode(q)}", headers))
        files += [{"name": f["name"], "bytes": f.get("totalBytes", 0)} for f in d["datasetFiles"]]
        token = d.get("nextPageToken")
        print(f"\rlisted {len(files)} files", end="", flush=True)
        if not token:
            break
    print()
    return files


def download(name: str, headers) -> None:
    dest = RAW / name
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    url = f"{API}/datasets/download/{OWNER}/{SLUG}/{urllib.parse.quote(name, safe='')}"
    data = get(url, headers)
    if data[:2] == b"PK":  # some files come back zipped
        import io, zipfile
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            data = z.read(z.namelist()[0])
    dest.write_bytes(data)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true", help="only refresh the file index")
    ap.add_argument("--per-class", type=int, default=40)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    headers = auth_header()
    RAW.mkdir(parents=True, exist_ok=True)

    if a.list or not INDEX.exists():
        INDEX.write_text(json.dumps(list_files(headers)))
    files = json.loads(INDEX.read_text())
    by_class: dict[str, list[str]] = defaultdict(list)
    for f in files:
        parts = f["name"].split("/")
        if len(parts) == 3 and parts[0] == "clips_rd" and parts[2].endswith(".wav"):
            by_class[parts[1]].append(f["name"])
    print("classes:", {k: len(v) for k, v in sorted(by_class.items())})
    if a.list:
        return

    rng = random.Random(a.seed)
    todo = []
    for c in CLASSES:
        names = by_class.get(c, [])
        # spread picks across source videos so the classifier sees variety
        by_video: dict[str, list[str]] = defaultdict(list)
        for n in names:
            by_video[Path(n).stem.rsplit("_", 1)[0]].append(n)
        vids = sorted(by_video)
        for v in vids:
            rng.shuffle(by_video[v])
        picks, i = [], 0
        while len(picks) < min(a.per_class, len(names)):
            v = vids[i % len(vids)]
            if by_video[v]:
                picks.append(by_video[v].pop())
            i += 1
        todo += picks

    done = 0
    with ThreadPoolExecutor(2) as ex:
        for _ in ex.map(lambda n: download(n, headers), todo):
            done += 1
            print(f"\rdownloaded {done}/{len(todo)}", end="", flush=True)
    print()


if __name__ == "__main__":
    main()
