"""End-to-end: light novel (txt/md) → Story Bible → WorldSpec → map + roads.

Uses the local Ollama model (default lfm3-vl:latest) for symbolic facts and
bounded knobs; all geometry is produced by the existing code pipeline.

Usage:
    .venv/Scripts/python tools/generate_from_novel.py novel.md \
        --out runs/novel_world --model lfm3-vl:latest --chunks 2 --map
"""

import argparse
import json
import sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS_DIR.parent / "src"))
sys.path.insert(0, str(TOOLS_DIR))

from stw.llm.config import DEFAULT_MODEL
from stw.memory.store import FactStore
from stw.story.extract import bible_to_worldspec, build_bible
from stw.story.narrate import write_manuscript as write_template_manuscript
from stw.story.novel import chunk_novel, read_novel


def main():
    ap = argparse.ArgumentParser(description="Generate a game world from a light novel")
    ap.add_argument("novel", help="path to the novel .txt/.md")
    ap.add_argument("--out", default="runs/novel_world")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--chunks", type=int, default=2, help="max chunks to extract (0 = all)")
    ap.add_argument("--chars", type=int, default=6000)
    ap.add_argument("--map", action="store_true", help="also generate the tiled map/roads viewer")
    ap.add_argument("--write-story", action="store_true", help="have the LLM write the light novel from the facts")
    ap.add_argument("--shape", type=int, nargs=2, default=[256, 256], help="map grid height width")

    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    cache = out / "llm_cache"
    text = read_novel(args.novel)
    chunks = chunk_novel(text, max_chars=args.chars)
    print(f"Read {len(chunks)} chunks from {args.novel}; extracting with {args.model} ...")

    store = FactStore(out / "memory" / "facts.jsonl")
    bible = build_bible(chunks, title=Path(args.novel).stem, model=args.model,
                        cache_dir=cache, max_chunks=args.chunks or None,
                        seed=args.seed, store=store)
    (out / "story_bible.json").write_text(bible.model_dump_json(indent=2), encoding="utf-8")
    write_template_manuscript(out / "light_novel.md", bible)
    print(f"Story bible: {len(bible.places)} places, {len(bible.characters)} characters, "
          f"{len(bible.events)} plot events, {len(bible.quests)} quests")

    spec = bible_to_worldspec(bible, model=args.model, cache_dir=cache, seed=args.seed)
    (out / "world_spec.json").write_text(spec.model_dump_json(indent=2), encoding="utf-8")
    print(f"WorldSpec: {spec.title}, {len(spec.regions)} regions, "
          f"{len(spec.settlements)} settlements, {len(spec.hazards)} hazards")

    if args.map:
        from serve_terrain_previews import generate_previews
        map_dir = generate_previews(out / "map", seeds=[args.seed], spec=spec,
                                    shape=tuple(args.shape))
        print(f"Map + roads generated in {map_dir}")
    if args.write_story:
        from stw.story.write import write_manuscript as write_llm_manuscript
        explanations = []
        edir = out / "map" / f"seed_{args.seed:03d}" / "road_explain"
        if edir.exists():
            explanations = [json.loads(p.read_text(encoding="utf-8"))
                            for p in edir.glob("*.json")]
        novel = write_llm_manuscript(out / "light_novel_llm.md", bible, model=args.model,
                                 cache_dir=cache, explanations=explanations,
                                 store=store, chapters=3, seed=args.seed)
        from stw.story.grounding import check_prose
        report = check_prose(novel.read_text(encoding="utf-8"), bible, store)
        (out / "grounding_report.json").write_text(
            json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        print(f"LLM light novel written to {novel}")
        print(f"Prose grounding: {len(report['unknown'])} unknown proper nouns "
              f"across {report['sentences']} sentences → grounding_report.json")
    print(f"Fact memory: {len(store.facts)} records at {out / 'memory' / 'facts.jsonl'}")
    print(f"All artifacts in {out}")


if __name__ == "__main__":
    main()
