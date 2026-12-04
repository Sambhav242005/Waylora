"""Gallery page for externally generated city maps + imported assets."""

import json
from pathlib import Path


def _safe(name):
    return "".join(c if c.isalnum() or c in "-_" else "_" for c in name)


def write_gallery(out_dir, manifest):
    """Write manifest.json and a browsable index.html."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    rows = []
    for item in manifest:
        slug = _safe(item["name"])
        img = ""
        for ext in ("png", "svg"):
            rel = f"assets/{item['style']}/{slug}.{ext}"
            if (out / rel).exists():
                img = f'<a href="{rel}" target="_blank"><img src="{rel}" alt="{_safe(item["name"])}"></a>'
                break
        rows.append(
            f'<tr data-style="{item["style"]}"><td>{item["name"]}</td>'
            f'<td>{item["style"]}</td><td>{item["seed"]}</td>'
            f'<td><a href="{item["url"]}" target="_blank">Generate / open</a></td>'
            f'<td>{img}</td></tr>'
        )
    (out / "index.html").write_text(
        _HTML.replace("<!--ROWS-->", "\n".join(rows)), encoding="utf-8"
    )
    return out


_HTML = """<!doctype html><html><head><meta charset='utf-8'><title>City styles</title>
<style>body{font-family:system-ui,sans-serif;margin:20px;background:#f7f7f5;color:#222}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left}
img{max-width:220px;max-height:160px}button{margin-right:6px;cursor:pointer}
.note{color:#555;font-size:13px}</style></head><body>
<h1>City generators — one style per tool</h1>
<p class='note'>The detailed style runs locally inside FMG (<code>/watabou/index.html</code>); medieval and modern open their hosted tools.
Click "Generate / open", export PNG/SVG, and drop it into <code>assets/&lt;style&gt;/&lt;name&gt;.png</code> to see it here.</p>
<button id='all'>all</button><button data-filter='detailed'>detailed</button>
<button data-filter='medieval'>medieval</button><button data-filter='modern'>modern</button>
<table><tr><th>town</th><th>style</th><th>seed</th><th>generator</th><th>imported asset</th></tr>
<!--ROWS--></table>
<script>
function filter(s){document.querySelectorAll('tr[data-style]').forEach(r=>{r.style.display=(s==='all'||r.dataset.style===s)?'':'none'})}
document.getElementById('all').onclick=()=>filter('all');
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>filter(b.dataset.filter));
</script></body></html>"""
