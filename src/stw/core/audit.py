"""Stage audit trail helpers (SPEC 3.2–3.4).

Convention: every stage folder lives at ``runs/<run_id>/<NN_stage>/`` and
has:

- ``params.json`` — all inputs and the stage seed
- ``decisions.jsonl`` — one JSON object per decision (SPEC 3.3): *reason*
  plus *alternatives rejected*
- ``hashes.json`` — SHA-256 of each output file

All JSON is written with sorted keys so re-runs produce byte-identical files.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Iterable, Mapping

from .seeds import stage_seed_from

DUMMY_STAGE_NAME = "00_dummy"


def stage_dir(run_id: str, stage_name: str, root: str | Path = "runs") -> Path:
    """Folder for a stage: ``runs/<run_id>/<NN_stage>/`` (SPEC 3.2)."""
    return Path(root) / run_id / stage_name


def write_params(stage_path: Path, params: Mapping[str, Any]) -> None:
    """Write ``params.json``: all inputs and the stage seed."""
    _dump_json(stage_path / "params.json", dict(params))


def append_decision(stage_path: Path, line: Mapping[str, Any]) -> None:
    """Append one decision line to ``decisions.jsonl`` (SPEC 3.3).

    The reason/alternatives requirement is enforced here, not by prose in a
    markdown file. ``rejected`` is accepted as a legacy alias.
    """
    entry = dict(line)
    if "alternatives_rejected" not in entry and "rejected" in entry:
        entry["alternatives_rejected"] = entry.pop("rejected")
    reason = entry.get("reason")
    alternatives = entry.get("alternatives_rejected")
    if not isinstance(reason, str) or not reason.strip():
        raise ValueError("decision line needs a non-empty 'reason'")
    if not isinstance(alternatives, (list, tuple)) or not alternatives:
        raise ValueError("decision line needs non-empty 'alternatives_rejected'")
    with open(stage_path / "decisions.jsonl", "a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, sort_keys=True) + "\n")


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def write_hashes(stage_path: Path, files: Iterable[Path]) -> dict[str, str]:
    """Write ``hashes.json``: SHA-256 of each output file."""
    hashes = {f.name: file_sha256(f) for f in files}
    _dump_json(stage_path / "hashes.json", hashes)
    return hashes


def dummy_stage(
    run_id: str, master_seed: int, root: str | Path = "runs"
) -> tuple[Path, dict[str, str]]:
    """Write a dummy stage's audit files; deterministic for a given seed."""
    stage_name = DUMMY_STAGE_NAME
    d = stage_dir(run_id, stage_name, root=root)
    d.mkdir(parents=True, exist_ok=True)
    stage_seed = stage_seed_from(master_seed, stage_name)
    write_params(d, {"master_seed": master_seed, "stage_seed": stage_seed})
    append_decision(
        d,
        {
            "stage": stage_name,
            "step": "dummy_stage",
            "reason": "scaffolding smoke test",
            "alternatives_rejected": ["skip the audit smoke test"],
        },
    )
    out = d / "dummy_output.txt"
    out.write_text(f"stage_seed={stage_seed}\n", encoding="utf-8")
    hashes = write_hashes(d, [out])
    return d, hashes


def _dump_json(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, sort_keys=True) + "\n", encoding="utf-8")
