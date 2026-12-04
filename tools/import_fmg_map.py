"""Import an Azgaar Fantasy Map Generator .map file into a viewable world.

Usage:
    .venv/Scripts/python tools/import_fmg_map.py runs/fmg_sample.map \
        --out runs/fmg_world
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from stw.fmg.importer import parse_map, write_viewer


def main():
    ap = argparse.ArgumentParser(description="Import an FMG .map file")
    ap.add_argument("map", help="path to the .map file")
    ap.add_argument("--out", default="runs/fmg_world")
    args = ap.parse_args()

    fmg = parse_map(args.map)
    if not fmg.svg:
        print("ERROR: no SVG rendering found in that map file")
        return 1
    out = write_viewer(args.out, fmg)
    print(f"Imported FMG map (seed {fmg.meta.get('seed')}) into {out}")
    print(f"  burgs={len(fmg.burgs)} rivers={len(fmg.rivers)} "
          f"routes={len(fmg.routes)} biomes={len(fmg.biomes)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
