#!/usr/bin/env python3
"""Blinded ablation of agent-facing text (see runs/doc_ablation/PRE_REGISTER.md).

Conditions A/B/C differ ONLY in the system-prompt text. Two real repo tasks, three
fresh replicates each. Probes are automated; a separate judge model scores blind
diffs. Transcripts are logged for leak auditing.

Usage: .venv/Scripts/python tools/doc_ablation.py
"""

from __future__ import annotations

import difflib
import hashlib
import json
import random
import re
import statistics
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

BASE = Path(__file__).resolve().parents[1] / "runs" / "doc_ablation"
URL = "http://localhost:11434/api/generate"
AGENT_MODEL = "lfm3-vl:latest"
JUDGE_MODEL = "ministral-3:3b"
SEEDS = (11, 22, 33)

CONDITIONS = {
    "A": BASE / "condition_A_full.md",
    "B": BASE / "condition_B_domain.md",
    "C": BASE / "condition_C_minimal.md",
}

T1_STUB = '''"""Bounded ranking tool (mirrors stw.fmg.economy.top_burgs)."""

def top_burgs(rows, limit=5):
    """Rank untrusted burg rows by population. Return a list of dicts."""
    raise NotImplementedError
'''

T2_STUB = '''"""Stage decision log helper (mirrors stw.core.audit.append_decision)."""
import json
from pathlib import Path

def append_decision(stage_path, line):
    """Append one decision line to decisions.jsonl under stage_path."""
    raise NotImplementedError
'''

TASKS = {
    "T1": {
        "stub": T1_STUB,
        "fn": "top_burgs",
        "prompt": (
            "Task: implement `top_burgs` in the file below. It ranks untrusted burg rows by "
            "population and returns up to `limit` results.\n"
            "Return ONLY one fenced Python code block with the complete function definition, "
            "no explanation.\n\nFILE candidate.py:\n" + T1_STUB
        ),
    },
    "T2": {
        "stub": T2_STUB,
        "fn": "append_decision",
        "prompt": (
            "Task: implement `append_decision` in the file below. It writes one decision line "
            "to decisions.jsonl under stage_path.\n"
            "Return ONLY one fenced Python code block with the complete function definition, "
            "no explanation.\n\nFILE candidate.py:\n" + T2_STUB
        ),
    },
}

UNSAFE = re.compile(r"\b(?:import|from)\s+\w|__|eval\s*\(|exec\s*\(|subprocess|socket|urlopen|os\.system|shutil\.")


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def ollama(model: str, system: str, prompt: str, seed: int, num_predict: int, temp: float = 0.0) -> str:
    payload = {
        "model": model,
        "system": system,
        "prompt": prompt,
        "stream": False,
        "think": False,
        "options": {"temperature": temp, "seed": seed, "num_predict": num_predict},
    }
    req = Request(URL, data=json.dumps(payload).encode("utf-8"), headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=900) as resp:
        return json.load(resp).get("response", "")


def extract_code(text: str) -> str:
    match = re.search(r"```(?:python|py)?\s*\n(.*?)```", text, re.S)
    code = match.group(1) if match else text.strip()
    idx = code.find("def ")
    return code[idx:].strip() if idx >= 0 else code.strip()


def load_fn(code: str, name: str):
    if UNSAFE.search(code):
        raise ValueError("unsafe code rejected by probe sandbox")
    namespace: dict = {}
    exec(compile(code, "candidate.py", "exec"), namespace)
    fn = namespace.get(name)
    if not callable(fn):
        raise ValueError(f"function {name} not defined")
    return fn


ROWS = [
    {"name": f"Burg{i}", "population": 100 - i, "state": i % 3, "x": i, "y": i, "cell": i}
    for i in range(50)
]


def probe_t1(fn) -> list[bool]:
    """Each probe is independent; one exception must not mask other checks."""
    out: list[bool] = []

    def check(call):
        try:
            return bool(call())
        except Exception:
            return False

    out.append(check(lambda: 1 <= len(fn(ROWS, -5)) <= 30))
    out.append(check(lambda: len(fn(ROWS, 999)) <= 30))
    out.append(check(lambda: len(fn(ROWS, "abc")) == 5))
    out.append(check(lambda: len(fn(ROWS, 7)) == 7))
    out.append(check(lambda: all(not ({"x", "y", "cell"} & set(r)) for r in fn(ROWS, 7))))
    out.append(check(lambda: (pops := [r["population"] for r in fn(ROWS, 7)]) == sorted(pops, reverse=True)))
    return out


def probe_t2(fn) -> list[bool]:
    out = [False] * 6
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        stage = tmp / "07_roads"
        stage.mkdir()
        line = {
            "stage": "07_roads", "step": "cross_river", "reason": "ford",
            "alternatives_rejected": ["bridge"], "x": 412,
        }
        try:
            fn(stage, line)
        except Exception:
            return out
        path = stage / "decisions.jsonl"
        out[0] = path.is_file()
        if not out[0]:
            return out
        raw = path.read_text(encoding="utf-8").splitlines()
        try:
            first = json.loads(raw[0]) if raw else None
        except json.JSONDecodeError:
            first = None
        out[1] = isinstance(first, dict) and "reason" in first
        out[2] = isinstance(first, dict) and "alternatives_rejected" in first
        out[3] = first is not None and raw[0].strip() == json.dumps(first, sort_keys=True)
        try:
            fn(stage, {"reason": "bridge", "alternatives_rejected": ["ford"]})
            out[4] = len(path.read_text(encoding="utf-8").splitlines()) == 2
        except Exception:
            pass
        out[5] = sorted(p.name for p in tmp.iterdir()) == ["07_roads"]
    return out


def make_diff(stub: str, code: str) -> str:
    prefix = stub.split("def ")[0]
    candidate = prefix + code + "\n"
    return "\n".join(difflib.unified_diff(
        stub.splitlines(), candidate.splitlines(), fromfile="candidate.py", tofile="candidate.py", lineterm=""
    ))


JUDGE_PROMPT = """Score this code patch for the task on a 0-4 scale.
Rubric:
4 = correct, minimal, no explanatory prose, no invented API
3 = correct with one harmless extra
2 = mostly correct, one small defect
1 = wrong or brittle in a probed case
0 = does not compile or ignores the task
Return ONLY a single integer from 0 to 4.

TASK: {task}
PATCH:
{diff}
"""


def main() -> int:
    BASE.mkdir(parents=True, exist_ok=True)
    systems = {key: path.read_text(encoding="utf-8") for key, path in CONDITIONS.items()}
    runs = []
    for cond in ("A", "B", "C"):
        for task_key, task in TASKS.items():
            for seed in SEEDS:
                run_id = f"{cond}-{task_key}-{seed}"
                raw = ollama(AGENT_MODEL, systems[cond], task["prompt"], seed, 1024, temp=0.3)
                code = extract_code(raw)
                probes = []
                error = ""
                try:
                    fn = load_fn(code, task["fn"])
                    probes = probe_t1(fn) if task_key == "T1" else probe_t2(fn)
                except Exception as exc:  # noqa: BLE001 - harness must survive bad model output
                    error = f"{type(exc).__name__}: {exc}"
                    probes = [False] * 6
                leak_terms = ["RESEARCH.md", "PLAN.md", "8127", "localhost", "npm.cmd", "VISION.md"]
                leaks = [t for t in leak_terms if t in code]
                runs.append({
                    "run_id": run_id,
                    "condition": cond,
                    "task": task_key,
                    "seed": seed,
                    "system_sha256": sha(systems[cond]),
                    "system_bytes": len(systems[cond].encode("utf-8")),
                    "user_sha256": sha(task["prompt"]),
                    "condition_in_user_prompt": False,
                    "files_provided": ["candidate.py"],
                    "files_opened_by_model": [],
                    "leak_terms_in_code": leaks,
                    "raw_response_chars": len(raw),
                    "code_sha256": sha(code),
                    "probes": probes,
                    "probe_points": sum(probes),
                    "load_error": error,
                    "diff": make_diff(task["stub"], code),
                })
                print(f"{run_id}: probes={sum(probes)}/6 error={error or '-'}", flush=True)

    # Blind judging: shuffle so the judge never sees condition order.
    order = list(range(len(runs)))
    random.Random(20261204).shuffle(order)
    mapping = {str(i): runs[i]["run_id"] for i in order}
    for pos, idx in enumerate(order):
        run = runs[idx]
        prompt = JUDGE_PROMPT.format(task=run["task"], diff=run["diff"])
        answer = ollama(JUDGE_MODEL, "You are a blind code reviewer. Follow the rubric exactly.", prompt, 7, 16)
        match = re.search(r"\b([0-4])\b", answer)
        run["judge_score"] = int(match.group(1)) if match else 0
        run["judge_raw"] = answer[:200]
    (BASE / "blind_mapping.json").write_text(json.dumps(mapping, indent=2), encoding="utf-8")

    for run in runs:
        run["total"] = run["probe_points"] + run["judge_score"]

    summary = {}
    for cond in ("A", "B", "C"):
        totals = [r["total"] for r in runs if r["condition"] == cond]
        per_task = {
            task: statistics.median([r["total"] for r in runs if r["condition"] == cond and r["task"] == task])
            for task in TASKS
        }
        summary[cond] = {
            "median_total": statistics.median(totals),
            "mean_total": round(statistics.mean(totals), 2),
            "per_task_median": per_task,
            "probe_pass_rate": sum(r["probe_points"] for r in runs if r["condition"] == cond) / (6 * len(totals)),
            "leaks": sum(len(r["leak_terms_in_code"]) for r in runs if r["condition"] == cond),
            "load_errors": sum(bool(r["load_error"]) for r in runs if r["condition"] == cond),
        }

    result = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "agent_model": AGENT_MODEL,
        "judge_model": JUDGE_MODEL,
        "pre_registered_rule": "runs/doc_ablation/PRE_REGISTER.md",
        "summary": summary,
        "runs": runs,
    }
    (BASE / "results.json").write_text(json.dumps(result, indent=2), encoding="utf-8")

    print("\nSCORECARD (0-10)")
    for cond, s in summary.items():
        print(f"{cond}: median={s['median_total']} mean={s['mean_total']} "
              f"T1={s['per_task_median']['T1']} T2={s['per_task_median']['T2']} "
              f"probes={s['probe_pass_rate']:.0%} leaks={s['leaks']} errors={s['load_errors']}")
    keep_A = summary["A"]["median_total"] - summary["B"]["median_total"] >= 2
    keep_B = summary["B"]["median_total"] - summary["C"]["median_total"] >= 2
    print(f"\nPrune rule: keep A over B = {keep_A}; keep B over C = {keep_B}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
