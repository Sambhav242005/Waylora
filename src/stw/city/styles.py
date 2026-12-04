"""City generator styles backed by real external tools.

We do not copy their code (licences differ). We generate deterministic seeds
and open the tools with those seeds; exported PNG/SVG images become assets.
URL parameters verified from the tools' own pages/source on 2026-11-24.
"""

from dataclasses import dataclass

from stw.core.seeds import stage_seed_from


@dataclass(frozen=True)
class CityStyle:
    key: str
    label: str
    url_template: str
    seeded: bool
    licence: str
    note: str


WATABOU_LOCAL = "http://127.0.0.1:8127/Fantasy-Map-Generator/watabou/index.html"

STYLES = {
    "detailed": CityStyle(
        key="detailed", label="Watabou city (detailed districts/port)",
        url_template=WATABOU_LOCAL + "?size={size}&seed={seed}&name={name}",
        seeded=True, licence="tool: GPL-3.0 source; check output terms before commercial use",
        note="URL params size/seed/name verified in mfcg.js (URLState + Fd.fromURL); served locally from FMG's public/watabou.",
    ),
    "medieval": CityStyle(
        key="medieval", label="Watabou medieval fantasy city",
        url_template="http://fantasycities.watabou.ru/?size={size}&seed={seed}",
        seeded=True, licence="TownGeneratorOS GPL-3.0; outputs as art assets",
        note="Older hosted generator; seed URL verified in TownGeneratorOS README.",
    ),
    "modern": CityStyle(
        key="modern", label="ProbableTrain (American grid city)",
        url_template="https://probabletrain.itch.io/city-generator",
        seeded=False, licence="MapGenerator LGPL-3.0 (README)",
        note="No seed URL verified; generate manually, export PNG/SVG, drop into assets.",
    ),
}


def city_seed(master_seed, style, name):
    """Deterministic per-town seed within watabou's 32-bit range."""
    return stage_seed_from(int(master_seed), f"city:{style}:{name}") % 2147483647 or 1


def city_url(style, name, seed, size=25):
    spec = STYLES[style]
    if not spec.seeded:
        return spec.url_template
    return spec.url_template.format(
        size=size, seed=seed, name=name.replace(" ", "%20")
    )


def build_manifest(names, master_seed, styles=("detailed", "medieval", "modern"), size=25):
    """One entry per (town, style) with a stable seed and generator URL."""
    out = []
    for style in styles:
        for name in names:
            seed = city_seed(master_seed, style, name)
            out.append({
                "name": name, "style": style, "label": STYLES[style].label,
                "seed": seed, "size": size, "url": city_url(style, name, seed, size),
            })
    return out
