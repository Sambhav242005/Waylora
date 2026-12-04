"""Import an FMG `.map` file.

FMG saves a plain-text file: a header line, one metadata JSON line, the
SVG rendering, then data lines (biomes, burgs, rivers, routes, styles).
We keep FMG's SVG as the visual map and export its data as GeoJSON/JSON so
the rest of our pipeline can use story facts and roads on top of it.
"""

import json
import re
from dataclasses import dataclass
from pathlib import Path


@dataclass
class FmgMap:
    meta: dict
    svg: str
    biomes: list
    burgs: list
    rivers: list
    routes: list
    features: list

    @property
    def width(self):
        return int(self.meta.get("graph", {}).get("width", 1000))

    @property
    def height(self):
        return int(self.meta.get("graph", {}).get("height", 1000))


def _is_biomes(value):
    return (isinstance(value, list) and value and isinstance(value[0], dict)
            and {"name", "color", "i"} <= set(value[0]) and "habitability" in value[0])


def _is_burgs(value):
    # Real .map files start this array with {"removed": true}; entries have
    # population/state. Relief icons also have x/y/name, so exclude them.
    if not isinstance(value, list) or len(value) < 5:
        return False
    for item in value[:3]:
        if isinstance(item, dict) and {"cell", "x", "y", "name"} <= set(item) \
                and {"population", "state", "capital"} & set(item) \
                and "icon" not in item:
            return True
    return False


def _is_rivers(value):
    return (isinstance(value, list) and value and isinstance(value[0], dict)
            and {"source", "mouth", "cells", "name"} <= set(value[0]))


def _is_routes(value):
    return (isinstance(value, list) and value and isinstance(value[0], dict)
            and {"group", "points"} <= set(value[0]))


def parse_map(path):
    """Parse an FMG .map file into an FmgMap (MIT-licensed format)."""
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    meta = json.loads(lines[1])
    svg_start = next((i for i, l in enumerate(lines) if "<svg" in l), None)
    svg_end = next((i for i, l in enumerate(lines) if "</svg>" in l), None)
    svg = "\n".join(lines[svg_start:svg_end + 1]) if svg_start is not None and svg_end else ""
    data = {"biomes": [], "burgs": [], "rivers": [], "routes": [], "features": []}
    for line in lines[2:]:
        s = line.strip()
        if not s or s[0] not in "[{":
            continue
        try:
            value = json.loads(s)
        except (ValueError, json.JSONDecodeError):
            continue
        if _is_biomes(value):
            data["biomes"] = value
        elif _is_burgs(value):
            data["burgs"] = [b for b in value if b.get("name") and "population" in b]
        elif _is_rivers(value):
            data["rivers"] = value
        elif _is_routes(value):
            data["routes"] = value
    return FmgMap(meta=meta, svg=svg, **data)


def as_geojson(fmg):
    """Export FMG burgs/rivers/routes as one GeoJSON FeatureCollection."""
    features = []
    for burg in fmg.burgs:
        features.append({
            "type": "Feature",
            "properties": {"kind": "burg", "name": burg.get("name", ""),
                           "state": burg.get("state")},
            "geometry": {"type": "Point", "coordinates": [burg.get("x", 0), burg.get("y", 0)]},
        })
    for river in fmg.rivers:
        features.append({
            "type": "Feature",
            "properties": {"kind": "river", "name": river.get("name", ""),
                           "discharge": river.get("discharge")},
            "geometry": {"type": "LineString", "coordinates": river.get("cells", [])},
        })
    for route in fmg.routes:
        points = [[p[0], p[1]] for p in route.get("points", []) if len(p) >= 2]
        if len(points) < 2:
            continue
        features.append({
            "type": "Feature",
            "properties": {"kind": "route", "group": route.get("group", "")},
            "geometry": {"type": "LineString", "coordinates": points},
        })
    return {"type": "FeatureCollection", "features": features}


def write_viewer(out_dir, fmg):
    """Save FMG SVG + data + a zoom/pan viewer page."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "map.svg").write_text(fmg.svg, encoding="utf-8")
    (out / "map.geojson").write_text(
        json.dumps(as_geojson(fmg), ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (out / "burgs.json").write_text(
        json.dumps(fmg.burgs, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (out / "stats.json").write_text(json.dumps({
        "source": "Azgaar Fantasy Map Generator (MIT)",
        "seed": fmg.meta.get("seed"),
        "size": [fmg.width, fmg.height],
        "burgs": len(fmg.burgs), "rivers": len(fmg.rivers),
        "routes": len(fmg.routes), "biomes": len(fmg.biomes),
    }, indent=2), encoding="utf-8")
    group_ids = set(re.findall(r'<g[^>]*id="([^"]+)"', fmg.svg))
    layers = [name for name in _LAYERS if name in group_ids]
    checks = "".join(
        f'<label><input type="checkbox" checked data-layer="{name}"> {name}</label>'
        for name in layers
    )
    (out / "index.html").write_text(
        _HTML.replace("<!--SVG-->", fmg.svg).replace("<!--LAYERS-->", checks),
        encoding="utf-8",
    )
    return out


_LAYERS = (
    "ocean", "lakes", "landmass", "texture", "biomes", "cells", "gridOverlay",
    "coordinates", "compass", "rivers", "terrain", "regions", "states", "borders",
    "cultures", "religions", "burgIcons", "labels", "routes", "markers", "relief",
)

_HTML = """<!doctype html><html><head><meta charset='utf-8'><title>FMG world</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#eef1f3;font-family:system-ui,sans-serif;overflow:hidden;color:#222}
#stage{position:absolute;left:0;top:0;transform-origin:0 0;cursor:grab;will-change:transform}
#stage svg{display:block}
.panel{background:#fffffff2;border:1px solid #ccd;padding:6px 10px;border-radius:8px;box-shadow:0 1px 4px #0002}
#hud{position:fixed;top:10px;left:10px;right:10px;display:flex;gap:8px;align-items:center;z-index:5}
#layers{position:fixed;top:60px;left:10px;z-index:5;max-height:72vh;overflow:auto;display:none;flex-direction:column;gap:3px;font-size:12px}
#layers label{white-space:nowrap}
#info{position:fixed;right:10px;bottom:10px;z-index:5;font-size:12px}
button{cursor:pointer;margin-right:4px}
</style></head><body>
<div id='stage'><!--SVG--></div>
<div id='hud'><div class='panel'><b>Azgaar FMG world</b></div>
<div class='panel'><button id='in'>+</button><button id='out'>−</button><button id='fit'>fit</button>
<button id='layersBtn'>Layers</button> <span id='z'></span></div></div>
<div id='layers' class='panel'><!--LAYERS--></div>
<div id='info' class='panel'>drag to pan · wheel to zoom</div>
<script>
const stage=document.getElementById('stage'),svg=stage.querySelector('svg');
let z=1,x=0,y=0,drag=false,last=null;
const W=+svg.getAttribute('width'),H=+svg.getAttribute('height');
function draw(){stage.style.transform=`translate(${x}px,${y}px) scale(${z})`;document.getElementById('z').textContent=(z*100).toFixed(0)+'%'}
function fit(){z=Math.min(innerWidth/W,innerHeight/H)*0.98;x=(innerWidth-W*z)/2;y=(innerHeight-H*z)/2;draw()}
function zoom(f,cx,cy){x=cx-(cx-x)*f;y=cy-(cy-y)*f;z*=f;draw()}
document.getElementById('fit').onclick=fit;
document.getElementById('in').onclick=()=>zoom(1.3,innerWidth/2,innerHeight/2);
document.getElementById('out').onclick=()=>zoom(1/1.3,innerWidth/2,innerHeight/2);
stage.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?1.15:1/1.15,e.clientX,e.clientY)},{passive:false});
window.addEventListener('mousedown',e=>{if(e.target.closest('.panel'))return;drag=true;last=[e.clientX,e.clientY]});
window.addEventListener('mouseup',()=>drag=false);
window.addEventListener('mousemove',e=>{if(!drag)return;x+=e.clientX-last[0];y+=e.clientY-last[1];last=[e.clientX,e.clientY];draw()});
const lp=document.getElementById('layers');
document.getElementById('layersBtn').onclick=()=>lp.style.display=lp.style.display==='flex'?'none':'flex';
document.querySelectorAll('[data-layer]').forEach(cb=>cb.onchange=()=>{const g=document.getElementById(cb.dataset.layer);if(g)g.style.display=cb.checked?'':'none'});
fit();
</script></body></html>"""
