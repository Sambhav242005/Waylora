"""Make ``src/`` importable so tests can ``import stw`` without installing it.

A clean checkout has no ``runs/`` (it is generated data). Copy the vendored FMG
sample map into place once so economy tests can run in CI.
"""

import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))


@pytest.fixture(scope="session", autouse=True)
def _sample_map():
    target = ROOT / "runs/fmg_sample.map"
    if target.is_file():
        return
    source = ROOT / "vendor/Fantasy-Map-Generator/public/worlds/fmg_sample.map"
    if source.is_file():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
