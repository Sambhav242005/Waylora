"""Phase 0 done-when checks (PLAN Phase 0):

a dummy stage writes all audit files, and re-running with the same seed
gives identical hashes.
"""

import json

from stw.core.audit import DUMMY_STAGE_NAME, dummy_stage, stage_dir
from stw.core.seeds import stage_seed_from


def test_dummy_stage_writes_audit_files(tmp_path):
    run_dir, hashes = dummy_stage("run1", 42, root=tmp_path)
    assert run_dir == stage_dir("run1", DUMMY_STAGE_NAME, root=tmp_path)
    assert (run_dir / "params.json").is_file()
    assert (run_dir / "decisions.jsonl").is_file()
    assert (run_dir / "dummy_output.txt").is_file()
    on_disk = json.loads((run_dir / "hashes.json").read_text(encoding="utf-8"))
    assert on_disk == hashes


def test_same_seed_same_hashes(tmp_path):
    _, h1 = dummy_stage("run_a", 7, root=tmp_path)
    _, h2 = dummy_stage("run_b", 7, root=tmp_path)
    assert h1 == h2


def test_stage_seeds_are_deterministic_and_stage_specific():
    assert stage_seed_from(42, "00_dummy") == stage_seed_from(42, "00_dummy")
    assert stage_seed_from(42, "00_dummy") != stage_seed_from(42, "01_story")
