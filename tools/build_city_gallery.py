"""Build a per-town city-style gallery using deterministic generator seeds.

Usage:
    .venv/Scripts/python tools/build_city_gallery.py \
        --burgs runs/fmg_world/burgs.json --out runs/cities
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from stw.city.gallery import write_gallery
from stw.city.styles import build_manifest


def main():
    ap = argparse.ArgumentParser(description="Build city generator gallery")
    ap.add_argument("--burgs", default="runs/fmg_world/burgs.json")
    ap.add_argument("--names", default=None, help="comma-separated names instead of burgs.json")
    ap.add_argument("--master-seed", type=int, default=None)
    ap.add_argument("--out", default="runs/cities")
    ap.add_argument("--size", type=int, default=25)
    args = ap.parse_args()

    if args.names:
        names = [n.strip() for n in args.names.split(",") if n.strip()]
        seed = args.master_seed or 0
    else:
        path = Path(args.burgs)
        burgs = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
        names = [b["name"] for b in burgs if b.get("name")][:12]
        stats_path = path.parent / "stats.json"
        seed = args.master_seed
        if seed is None and stats_path.exists():
            raw = json.loads(stats_path.read_text(encoding="utf-8")).get("seed", 0)
            try:
                seed = int(raw)
            except (TypeError, ValueError):
                seed = abs(hash(str(raw))) % 2147483647
        seed = seed or 0

    manifest = build_manifest(names, seed, size=args.size)
    out = write_gallery(args.out, manifest)
    print(f"City gallery: {len(manifest)} entries for {len(names)} towns → {out}")
    print(f"Example: {manifest[0]['url'] if manifest else '(no towns)'}")


if __name__ == "__main__":
    main()
