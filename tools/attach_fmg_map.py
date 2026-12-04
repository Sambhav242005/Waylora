"""Copy a .map into the local FMG app and print its auto-load URL.

Usage:
    .venv/Scripts/python tools/attach_fmg_map.py runs/fmg_sample.map
"""

import argparse
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FMG_PUBLIC = ROOT / "vendor" / "Fantasy-Map-Generator" / "public" / "worlds"
BASE = "http://127.0.0.1:8127/Fantasy-Map-Generator"


def main():
    ap = argparse.ArgumentParser(description="Attach a .map file to the local FMG app")
    ap.add_argument("map", help="path to the .map file")
    ap.add_argument("--name", default=None, help="served filename")
    args = ap.parse_args()

    source = Path(args.map)
    if not source.exists():
        print(f"ERROR: {source} not found")
        return 1
    FMG_PUBLIC.mkdir(parents=True, exist_ok=True)
    target = FMG_PUBLIC / (args.name or source.name)
    shutil.copyfile(source, target)
    print(f"Copied {source} → {target}")
    print(f"Open: {BASE}/?maplink={BASE}/worlds/{target.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
