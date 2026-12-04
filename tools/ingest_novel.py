"""Ingest a plain-text/Markdown light novel into chunks + a Story Bible skeleton.

Usage:
    .venv/Scripts/python tools/ingest_novel.py novel.md --out runs/novel_ingest

The skeleton is ready for the LLM fact-extraction step (not built yet);
chunks keep line numbers so extracted facts can cite the original passage.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from stw.story.bible import StoryBible
from stw.story.novel import chunk_novel, read_novel


def main():
    ap = argparse.ArgumentParser(description="Ingest a light novel (txt/md)")
    ap.add_argument("path", help="path to the novel .txt/.md")
    ap.add_argument("--out", default="runs/novel_ingest")
    ap.add_argument("--max-chars", type=int, default=6000)
    args = ap.parse_args()

    text = read_novel(args.path)
    chunks = chunk_novel(text, max_chars=args.max_chars)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with (out / "chunks.jsonl").open("w", encoding="utf-8") as fh:
        for chunk in chunks:
            fh.write(json.dumps(chunk, ensure_ascii=False) + "\n")
    bible = StoryBible(title=Path(args.path).stem)
    (out / "story_bible.json").write_text(
        bible.model_dump_json(indent=2), encoding="utf-8"
    )
    print(f"Ingested {len(chunks)} chunks from {args.path} → {out}")


if __name__ == "__main__":
    main()
