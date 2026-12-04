"""City style registry + gallery checks."""

import json

from stw.city.gallery import write_gallery
from stw.city.styles import STYLES, build_manifest, city_seed, city_url


def test_deterministic_seeds_and_urls():
    a = city_seed(42, "detailed", "Ashford")
    b = city_seed(42, "detailed", "Ashford")
    assert a == b and 0 < a < 2147483647
    url = city_url("detailed", "Ashford", a, size=25)
    assert "watabou/index.html" in url
    assert f"seed={a}" in url and "name=Ashford" in url
    assert "?size" not in city_url("modern", "Ashford", a)  # unseeded tool


def test_manifest_covers_all_styles():
    manifest = build_manifest(["Ashford", "Greywater"], 42)
    assert len(manifest) == 6
    assert {m["style"] for m in manifest} == set(STYLES)


def test_gallery_writes_manifest_and_page(tmp_path):
    manifest = build_manifest(["Ashford"], 42)
    out = write_gallery(tmp_path / "cities", manifest)
    assert json.loads((out / "manifest.json").read_text(encoding="utf-8"))[0]["name"] == "Ashford"
    html = (out / "index.html").read_text(encoding="utf-8")
    assert "Generate / open" in html and "detailed" in html
