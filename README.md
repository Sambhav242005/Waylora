# Waylore

A work-in-progress 2D world builder: describe a world with a small local LLM, explore the map on
foot, and watch weather and water change which roads are passable. Country-scale geography comes
from [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator) (MIT);
city layouts come from local Watabou tooling. The LLM never emits coordinates — it supplies
symbols and bounded scores, and deterministic Python code builds the geometry.

## Videos

- [Launch video — describe a world, explore its terrain](brag-output/brag.mp4)
- [Gameplay video — collect medicine, walk to the healer, watch a storm close roads](brag-output-gameplay/brag-gameplay.mp4)

Music: Sascha Ende, ende.app (CC BY 4.0).

Play locally with [`Play Waylore.cmd`](Play%20Waylore.cmd), or open
<http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/> once the local app is running.

## Quick start

```powershell
.venv/Scripts/python tools/waylore.py setup   # create venv + install requirements
.venv/Scripts/python tools/waylore.py test    # full pytest suite
.venv/Scripts/python tools/waylore.py check   # doc lint + agent-rule tests
.venv/Scripts/python tools/waylore.py audit <run_id>
```

See `tools/waylore.py --help` for all commands. Python 3.11+ is expected; dependencies are in
`requirements.txt`.

## Layout

| Path | What it is |
|---|---|
| `src/stw/` | world, terrain, roads, FMG import, LLM client, bounded tools, city gallery |
| `tests/` | unit, property and agent-rule tests |
| `tools/` | CLI, FMG/city checks, chart and eval harnesses |
| `vendor/Fantasy-Map-Generator` | vendored FMG (MIT), with the Waylore page under `public/waylore/` |
| `vendor/Watabou-City-Generator` | vendored city generator (standalone) |
| `docs/RESEARCH.md` | human source/licence archive |
| `DOC_AUDIT.md` | documentation audit, ablation design and scorecard |

## Local apps

| URL | What |
|---|---|
| <http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/> | playable Waylore page (FMG + city pane) |
| <http://127.0.0.1:8127/Fantasy-Map-Generator/> | stock FMG map; its Assistant can use a local OpenAI-compatible provider |
| <http://127.0.0.1:8126/> | city gallery (12 towns × 3 styles) and saved charts |
| <http://127.0.0.1:8128/> | standalone Watabou generator |
| <http://127.0.0.1:8123/> | terrain previews |

Start FMG with:

```powershell
Start-Process -FilePath "C:\Program Files\nodejs\npm.cmd" `
  -ArgumentList "run","dev","--","--host","127.0.0.1","--port","8127","--strictPort" `
  -WorkingDirectory vendor\Fantasy-Map-Generator -WindowStyle Hidden
```

## LLM tools

Import a map and ask bounded questions about its real economy data:

```powershell
.venv/Scripts/python tools/import_fmg_map.py <file.map> --out runs/fmg_world
.venv/Scripts/python tools/ask_world.py "Which 5 states have the highest sales tax? Show a bar chart."
```

`src/stw/tools/registry.py` exposes nine bounded tools (`fmg_summary`, `fmg_top_states`,
`fmg_top_burgs`, `fmg_top_goods`, `fmg_markets`, `fmg_trade_partners`, `fmg_set_tax`,
`watabou_city`, `show_chart`). All arguments are clamped, no tool emits coordinates or accepts
model-supplied file paths, and writes stay under `runs/`.

Novel → world:

```powershell
.venv/Scripts/python tools/generate_from_novel.py novel.md --out runs/novel_world --chunks 0 --map --model lfm3-vl:latest
```

Model eval: `.venv/Scripts/python tools/eval_harness.py --model lfm3-vl:latest`.

The default chat model is `lfm3-vl:latest` (needs `think=False` and `num_predict >= 800` for
structured JSON). It uses llama.cpp streaming KV automatically; do not enable `--swa-full`.
On this machine the full context is kept at the cost of a CPU/GPU split.

## Rules and docs

The rules that used to be prose (`AGENTS.md`, `CONTEXT.md`) are now executable in
`tests/test_agent_rules.py` and `tools/lint_agent_rules.py`. `AGENTS.md` keeps only the three
judgment calls automation cannot make. `SPEC.md`, `VISION.md`, `PLAN.md` and `docs/RESEARCH.md`
are human reference, not context to paste into every session. `DOC_AUDIT.md` records what was
removed and the blinded ablation that decided what stayed; raw transcripts, pre-registration and
blind judge mapping are in [`docs/ablation/`](docs/ablation/).
