"""Make ``src/`` importable so tests can ``import stw`` without installing it.

A clean checkout has no ``runs/`` (it is generated data). Seed the two inputs
the test suite needs from committed fixtures/vendored data.
"""

import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))


def _copy_if_missing(source: Path, target: Path) -> None:
    if target.is_file() or not source.is_file():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


@pytest.fixture(scope="session", autouse=True)
def _test_inputs():
    _copy_if_missing(
        ROOT / "vendor/Fantasy-Map-Generator/public/worlds/fmg_sample.map",
        ROOT / "runs/fmg_sample.map",
    )
    for name in ("ashford_watabou.json", "fenstead_watabou.json", "fmg_world.json"):
        _copy_if_missing(
            ROOT / f"tests/fixtures/continuous_world/raw/{name}",
            ROOT / f"runs/continuous_world/raw/{name}",
        )
