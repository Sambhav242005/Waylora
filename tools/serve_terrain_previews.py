"""Visual-check tool: story-driven terrain + roads, tiled zoom viewer.

The map is saved in tiles; the browser loads only the tiles currently in
view (wheel to zoom, drag to pan). Same idea we'll use for the detailed
game world later.

Usage:
    .venv/Scripts/python tools/serve_terrain_previews.py            # generate + serve
    .venv/Scripts/python tools/serve_terrain_previews.py --no-serve  # generate only
"""

import argparse
import http.server
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import numpy as np

from stw.roads.fields import hazard_layer
from stw.roads.network import build_network
from stw.story.example import example_worldspec
from stw.terrain import preview
from stw.terrain.biomes import biome_map, forest_density, moisture, temperature
from stw.terrain.heightmap import heightmap, sea_level, terrain_slope, water_mask
from stw.terrain.hydrology import fill_depressions, flow_accumulation, ford_ok, river_threshold, rivers
from stw.terrain.regions import apply_regions, region_biome_overrides, region_mask

_STYLE = """
body{font-family:system-ui,sans-serif;margin:1.5rem;background:#f7f7f5;color:#222}
nav a{margin-right:1rem} section{margin:2rem 0;border-top:1px solid #ccc;padding-top:1rem}
canvas{border:1px solid #888;cursor:grab;background:#eee;max-width:100%}
.bar button{font-size:1rem;margin-right:.4rem} .status{margin-left:1rem;color:#555}
.layers{display:flex;flex-wrap:wrap;gap:1rem;margin-top:1rem}
.layers img{width:220px;image-rendering:pixelated;border:1px solid #bbb}
figcaption{font-size:.85rem;color:#555}
table{border-collapse:collapse;font-size:.85rem} td,th{border:1px solid #ccc;padding:.2rem .5rem;text-align:left}
.explain{max-width:900px;overflow:auto}
"""

_SCRIPT = """
document.querySelectorAll('canvas.viewer').forEach(cv => {
  const ctx = cv.getContext('2d');
  const base = cv.dataset.base, W = +cv.dataset.w, H = +cv.dataset.h, T = +cv.dataset.tile;
  const sites = JSON.parse(cv.parentElement.querySelector('.sites').textContent || '[]');
  const cache = new Map();
  let zoom = Math.min(cv.width / W, cv.height / H), ox = 0, oy = 0;
  let dragging = false, last = null;
  const status = cv.parentElement.querySelector('.status');
  function draw() {
    ctx.fillStyle = '#eee'; ctx.fillRect(0, 0, cv.width, cv.height);
    const x0 = Math.max(0, ox), y0 = Math.max(0, oy);
    const x1 = Math.min(W, ox + cv.width / zoom), y1 = Math.min(H, oy + cv.height / zoom);
    let visible = 0;
    for (let ty = Math.floor(y0 / T); ty <= Math.floor(y1 / T); ty++) {
      for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) {
        if (tx * T >= W || ty * T >= H) continue;
        const key = tx + '_' + ty;
        let img = cache.get(key);
        if (!img) { img = new Image(); img.onload = draw; img.src = base + '/tiles/' + key + '.png'; cache.set(key, img); }
        if (img.complete && img.naturalWidth) {
          visible++;
          ctx.drawImage(img, tx * T * zoom - ox * zoom, ty * T * zoom - oy * zoom, T * zoom, T * zoom);
        }
      }
    }
    if (zoom >= 0.8) {
      ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
      sites.forEach(s => {
        const x = s.col * zoom - ox * zoom, y = s.row * zoom - oy * zoom;
        if (x < -50 || y < -10 || x > cv.width + 50 || y > cv.height + 10) return;
        ctx.lineWidth = 3; ctx.strokeStyle = '#222'; ctx.strokeText(s.name, x, y - 6);
        ctx.fillStyle = '#fff'; ctx.fillText(s.name, x, y - 6);
      });
    }
    status.textContent = 'tiles in view: ' + visible + ' / cached: ' + cache.size + ' · zoom ' + zoom.toFixed(2) + '×';
  }
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    const mx = (e.clientX - r.left) / zoom + ox, my = (e.clientY - r.top) / zoom + oy;
    const nz = Math.max(0.25, Math.min(8, zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    ox = mx - (e.clientX - r.left) / nz; oy = my - (e.clientY - r.top) / nz;
    zoom = nz; draw();
  }, {passive: false});
  cv.addEventListener('mousedown', e => { dragging = true; last = [e.clientX, e.clientY]; });
  window.addEventListener('mouseup', () => dragging = false);
  cv.addEventListener('mousemove', e => {
    if (!dragging) return;
    ox -= (e.clientX - last[0]) / zoom; oy -= (e.clientY - last[1]) / zoom;
    last = [e.clientX, e.clientY];
    ox = Math.max(0, Math.min(W - cv.width / zoom, ox));
    oy = Math.max(0, Math.min(H - cv.height / zoom, oy));
    draw();
  });
  const bar = cv.parentElement.querySelector('.bar');
  bar.querySelector('.zin').onclick = () => { zoom = Math.min(8, zoom * 1.5); draw(); };
  bar.querySelector('.zout').onclick = () => { zoom = Math.max(0.25, zoom / 1.5); draw(); };
  bar.querySelector('.reset').onclick = () => { zoom = Math.min(cv.width / W, cv.height / H); ox = 0; oy = 0; draw(); };
  draw();
});
"""


def generate_previews(out_dir, seeds, shape=(256, 256), tile=32, spec=None):
    """Write story-driven layers, roads, tiles and index.html for each seed."""
    out = Path(out_dir)
    spec = spec if spec is not None else example_worldspec()
    nav, sections = [], []
    for seed in seeds:
        h = heightmap(shape, seed=seed)
        pre_level = sea_level(h, spec.terrain.land_fraction)
        h = apply_regions(h, spec.regions, shape, seed, pre_level)
        sl = sea_level(h, spec.terrain.land_fraction)
        water = water_mask(h, sl)
        slope = terrain_slope(h)
        acc = flow_accumulation(fill_depressions(np.maximum(h, sl)))
        # WorldSpec river_density (0..1) maps to ~0..5% river coverage (default);
        # denser river barriers collapse safe and shortest routes into the same
        # corridors, which defeats the risk-avoidance objective (SPEC S3).
        river = rivers(acc, river_threshold(acc, 0.05 * spec.terrain.river_density)) & ~water
        ford = ford_ok(river, acc, slope)

        biomes = biome_map(temperature(shape, height=h), moisture(shape, seed=seed, water_mask=water))
        biomes = region_biome_overrides(biomes, spec.regions, shape, seed)
        forest = forest_density(biomes, seed)
        for region in spec.regions:
            if region.kind == "forest":
                forest = np.clip(forest + 0.4 * region_mask(region, shape, seed), 0.0, 1.0)

        hazard = hazard_layer(spec.hazards, shape, seed)
        net = build_network(shape, h, water, river, ford, biomes, hazard, forest,
                            slope, spec.settlements, seed, spec.safety_preference)
        paths = [r["path"] for r in net["roads"]]

        d = out / f"seed_{seed:03d}"
        d.mkdir(parents=True, exist_ok=True)
        preview.write_layer_previews(d, h, river, biomes, forest, water=water,
                                     roads=paths, sites=net["sites"],
                                     risk=net["risk_layers"]["risk_eff"])

        (d / "roads.geojson").write_text(json.dumps({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"road_id": r["road_id"], "class": r["class"], "lambda": r["lambda"]},
                "geometry": {"type": "LineString",
                             "coordinates": [[int(c), int(rr)] for rr, c in r["path"]]},
            } for r in net["roads"]],
        }, indent=2), encoding="utf-8")
        (d / "metrics.json").write_text(json.dumps(net["metrics"], indent=2), encoding="utf-8")
        edir = d / "road_explain"
        edir.mkdir(exist_ok=True)
        for rec in net["explanations"]:
            (edir / f"{rec['road_id']}.json").write_text(json.dumps(rec, indent=2), encoding="utf-8")

        rgb = preview.terrain_rgb(h, water, river, biomes, forest, roads=paths, sites=net["sites"])
        tdir = d / "tiles"
        tdir.mkdir(exist_ok=True)
        for ty, y0 in enumerate(range(0, shape[0], tile)):
            for tx, x0 in enumerate(range(0, shape[1], tile)):
                preview.write_png(tdir / f"{tx}_{ty}.png", rgb[y0:y0 + tile, x0:x0 + tile])

        m = net["metrics"]
        nav.append(f'<a href="#seed-{seed:03d}">seed {seed}</a>')
        layers = "".join(
            f'<figure><img src="seed_{seed:03d}/{name}" alt="{name}">'
            f'<figcaption>{name} — {caption}</figcaption></figure>'
            for name, caption in (
                ("map.png", "world + roads + towns"), ("height.png", "height + ocean"),
                ("rivers.png", "rivers"), ("biomes.png", "biomes"),
                ("forest.png", "forest density"), ("risk.png", "combined risk"),
            )
        )
        explain_rows = "".join(
            f'<tr><td>{r["road_id"]}</td><td>{r["origin"]} → {r["destination"]}</td>'
            f'<td>{r["road_class"]}</td><td>{r["detour_ratio"]}</td>'
            f'<td>{r["risk_exposure"]["safest"]} / {r["risk_exposure"]["shortest"]}</td>'
            f'<td>{", ".join(f"{k}: {v}" for k, v in r["divergences"][0]["decisive_terms"].items()) if r["divergences"] else "straight"}</td></tr>'
            for r in net["explanations"]
        )
        sections.append(
            f'<section id="seed-{seed:03d}"><h2>Seed {seed} — {spec.title}</h2>'
            f'<p>land {float((~water).mean()):.0%} · sea level {sl:.2f} · rivers {float(river.mean()):.1%} · '
            f'roads {m["roads"]} · detour ≤ {m["max_detour_ratio"]} · risk ratio {m["risk_exposure_ratio"]} · '
            f'fords {m["ford_compliance"]:.0%} · reuse {m["mean_reuse_ratio"]} · '
            f'barrier violations {m["barrier_violations"]}</p>'
            f'<script type="application/json" class="sites">{json.dumps([{"name": s["name"], "row": s["row"], "col": s["col"]} for s in net["sites"]])}</script>'
            f'<canvas class="viewer" width="640" height="640" data-base="seed_{seed:03d}" '
            f'data-w="{shape[1]}" data-h="{shape[0]}" data-tile="{tile}"></canvas>'
            f'<div class="bar"><button class="zin">+</button><button class="zout">−</button>'
            f'<button class="reset">reset</button><span class="status"></span></div>'
            f'<div class="layers">{layers}</div>'
            f'<h3>Road explanations (safest vs shortest)</h3><div class="explain"><table>'
            f'<tr><th>id</th><th>route</th><th>class</th><th>detour</th><th>risk safe/short</th><th>why it bent</th></tr>'
            f'{explain_rows}</table></div></section>'
        )
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(
        "<!doctype html><html><head><meta charset='utf-8'><title>Terrain + roads</title>"
        f"<style>{_STYLE}</style></head><body><h1>{spec.title} — story-driven world</h1>"
        "<p>Story regions shape terrain; hazards shape roads. Wheel = zoom, drag = pan. "
        "Only tiles inside the view are loaded.</p>"
        f"<nav>{''.join(nav)}</nav>{''.join(sections)}"
        f"<script>{_SCRIPT}</script></body></html>",
        encoding="utf-8",
    )
    return out


def serve(directory, port):
    handler = lambda *a, **kw: http.server.SimpleHTTPRequestHandler(
        *a, directory=str(directory), **kw
    )
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    print(f"Serving previews at http://127.0.0.1:{port}/ (open in a browser)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


def main():
    ap = argparse.ArgumentParser(description="Generate + serve story-driven terrain previews")
    ap.add_argument("--out", default="runs/terrain_previews")
    ap.add_argument("--seeds", type=int, default=8)
    ap.add_argument("--shape", type=int, nargs=2, default=[256, 256])
    ap.add_argument("--tile", type=int, default=32)
    ap.add_argument("--port", type=int, default=8123)
    ap.add_argument("--no-serve", action="store_true")
    args = ap.parse_args()
    out = generate_previews(args.out, range(args.seeds), shape=tuple(args.shape), tile=args.tile)
    print(f"Generated previews in {out}")
    if not args.no_serve:
        serve(out, args.port)


if __name__ == "__main__":
    main()
