"""CLI for the LLM eval harness.

Usage:
    .venv/Scripts/python tools/eval_harness.py --model lfm3-vl:latest \
        --cases tests/fixtures/eval_cases.json --out runs/eval
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from stw.llm.config import DEFAULT_MODEL
from stw.llm.harness import EvalCase, run_case


def load_cases(path):
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    return [EvalCase(**item) for item in raw]


def main():
    ap = argparse.ArgumentParser(description="Evaluate an Ollama model on extraction cases")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--cases", default="tests/fixtures/eval_cases.json")
    ap.add_argument("--out", default="runs/eval")
    ap.add_argument("--cache", default=None, help="LLM cache dir (default: <out>/cache)")
    ap.add_argument("--no-verify", action="store_true", help="disable the verifier feedback pass")
    ap.add_argument("--case", default=None, help="run only this case_id")
    args = ap.parse_args()

    cases = load_cases(args.cases)
    if args.case:
        cases = [c for c in cases if c.case_id == args.case]
    cache = args.cache or str(Path(args.out) / "cache")
    results = []
    for case in cases:
        print(f"Running {case.case_id} with {args.model} ...", flush=True)
        result = run_case(case, args.model, cache_dir=cache, verify=not args.no_verify)
        results.append(result.as_dict())
        print(f"  facts={result.facts} grounded={result.grounded} "
              f"recall(place/char/hazard)={result.place_recall}/{result.character_recall}/"
              f"{result.hazard_recall} noise={result.noise} time={result.seconds}s", flush=True)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "eval_results.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    if results:
        avg = lambda k: round(sum(r[k] for r in results) / len(results), 3)
        print(f"AVERAGE grounded={avg('grounded')} place_recall={avg('place_recall')} "
              f"char_recall={avg('character_recall')} hazard_recall={avg('hazard_recall')} "
              f"noise={avg('noise')} seconds={avg('seconds')}")
    print(f"Wrote {out / 'eval_results.json'}")


if __name__ == "__main__":
    main()
