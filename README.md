# Waylore

Waylore is a playable open-world prototype. Describe a place, walk out of town in 3D, and
combine powers against creatures that roam the same roads and countryside. Switch to the
overhead map to see which routes are open as floods, wildfires and landslides unfold.

[Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator) (MIT) supplies the
geography. New towns fit street patterns from two local Watabou exports to the terrain and trade
roads. A local Ollama model can choose the climate, settlement style, monster population and
upcoming weather from the story. The game validates those choices and computes the actual terrain,
streets and incident locations. See the [controls and power guide](PLAY.md#powers-and-creatures).

Press **H** to [track a shrine](PLAY.md#shrine-expeditions) in the wilderness. Defeat its Warden
and claim a permanent blessing. Hold a direction and tap **Shift** to dodge an incoming strike.

In the first playable chapter, **The rain seal**, explore a castle and a dungeon, gather riverstone and decide the fate of a trade road. The choice map shows three possible endings. Your decision changes local weather or flood clearance and stays with the saved world. See the [play guide](PLAY.md#the-rain-seal).

## Videos

- [Four Worlds, Four Choices](docs/media/Waylore-Worlds-and-Stories.mp4) (1 min 41 sec) follows four quests from the frozen empire to the low tide market. [Try the prompts and seeds](PLAY.md#try-the-four-filmed-worlds).
- [The Coast Road](docs/media/Waylore-The-Coast-Road.mp4) (36 sec) follows a tropical archipelago from the first prompt to a flood. Watch the road between the markers at 0:23.
- [Launch video — describe a world, explore its terrain](brag-output/brag.mp4)
- [Gameplay video — collect medicine, walk to the healer, watch a storm close roads](brag-output-gameplay/brag-gameplay.mp4)

*Four Worlds, Four Choices* and *The Coast Road* share an original score. Music for the launch and gameplay videos is by Sascha Ende, ende.app (CC BY 4.0).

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
| `vendor/Fantasy-Map-Generator` | vendored FMG (MIT), with the Waylore page under `src/waylore/` |
| `vendor/Watabou-City-Generator` | vendored city generator (standalone) |
| `docs/RESEARCH.md` | human source/licence archive |
| `DOC_AUDIT.md` | documentation audit, ablation design and scorecard |

## Local apps

| URL | What |
|---|---|
| <http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/> | playable Waylore world with settlements on the same map |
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
