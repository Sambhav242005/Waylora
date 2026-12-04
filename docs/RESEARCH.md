# RESEARCH — what exists, what we can use, what we can copy

> Archive for humans. Not loaded as agent instructions; no code task needs this file.
> Verified source/licence notes are summarised in `README.md` and `src/stw/city/styles.py`.

> Research date: **2026-11-24** · Method: web searches + reading the pages returned (log in §J).
> Status legend
> - ✅ **Verified**: stated on a page I retrieved during this research (URL given).
> - ⚠️ **Partly verified**: some facts seen, others not. The gap is named.
> - ❓ **Lead / from memory**: not checked in this research. Verify before relying on it.
> Not legal advice. Licences change; re-check the repo before you copy anything.

---

## A. Country / world generators

### A1. Azgaar's Fantasy Map Generator ✅
- Repo: https://github.com/Azgaar/Fantasy-Map-Generator · Web app: azgaar.github.io/Fantasy-Map-Generator
- **Licence: MIT** (LICENSE file seen; its FAQ also says created maps are yours to sell or share).
- What it has: states, provinces, cultures, religions, settlements (called "burgs"), rivers, biomes, and a **routes layer with roads, trails and sea routes**. A "new routes generation algorithm" and a Routes overview tool arrived in v1.99 (2024-08-15). Changelog lists a v1.109 entry dated 2026-01-09.
- Data out: `.map` file, GeoJSON (cells, routes, rivers, markers, zones) and JSON export, per its Knowledge Base.
- Notes: heightmap resolution is low by its own FAQ; it has heightmap templates and a template editor; since 2018 it has integration with the Medieval Fantasy City Generator; code is moving from vanilla JavaScript to TypeScript (README).
- **How we use it:** reference for country-level structure (states, cultures, burgs) and a possible **importer** of its exported JSON. Compare its routes against ours. I did **not** read its route algorithm, so I cannot say whether it considers safety. ❓

### A2. mapgen4 (Red Blob Games) ✅
- Repo: https://github.com/redblobgames/mapgen4 (code and helper libs `dual-mesh`, `prng`).
- **Licence: Apache-2.0**; third-party libs it uses are MIT or ISC (simplex-noise, poisson-disk-sampling, Delaunator, flatqueue).
- What it is: real-time procedural **wilderness** map generator on a Delaunay + Voronoi mesh: elevation, rainfall, biomes, rivers. TypeScript.
- Not included (the author lists them as possible future work): towns, roads, nations.
- **How we use it:** study the river and rainfall methods and blog articles; port ideas to numpy if useful. Not a drop-in for roads or settlements.

---

## B. City and village generators

### B1. TownGeneratorOS (watabou) ⚠️
- Repo: https://github.com/watabou/TownGeneratorOS · Language: Haxe (needs OpenFL and msignal via haxelib).
- **Licence: GPL-3.0** (shown on the Ecosyste.ms index of the repo; I did not open the LICENSE file itself).
- It is the source of the Medieval Fantasy City Generator but lacks the author's later features (waterbodies, options UI). Index snapshot: last push 2021-01-09, ~1.6k stars.
- Forks exist (for example one listed as ~57% Python / 43% Haxe). I did not check what the Python part does. ❓
- **How we use it:** study the algorithm. **Port or copy only if GPL-3.0 is acceptable** for your release (§I). Style is medieval.

### B2. MapGenerator by ProbableTrain ⚠️
- Repo: https://github.com/ProbableTrain/MapGenerator (also mirrored in forks) · TypeScript · Web tool on itch.io.
- **Licence: GPL-3.0** per its README. A docs page I saw also lists a `COPYING.LESSER` file. **Open the repo LICENSE files to see exactly what applies.** ❓
- What it does: generates street maps from **tensor fields** (grid and radial basis fields), streamlines for roads, polygons for blocks, optional buildings; water generator; exports PNG, SVG, STL and heightmaps. Described as **"American-style" grid cities**. Setting degenerate tensors inside water makes streets stop at water automatically.
- Docs: algorithm overview at maps.probabletrain.com/#/algorithmoverview.
- **How we use it:** the best match if your game is **modern / GTA-like** (grid-ish streets). Reimplement the tensor-field idea in Python if you need a non-GPL release.

### B3. Village Generator (watabou) ⚠️
- Page: https://watabou.github.io/village.html · itch.io page with author comments.
- **Closed source:** the author says in a comment there is no code to share. He points to another generator with open code and explanations ("City Map Generator"). I did not identify which one. ❓
- Design: villages are made of **winding roads** with sparse houses, fields, orchards, squares, bridges and piers, trees; exports **PNG, SVG, JSON**. Author comments say generated images may be used freely, including commercially, attribution appreciated. **Re-check the current terms on the itch.io page** before using outputs in a game.
- **How we use it:** visual reference. Maybe as an asset source (after checking terms). We cannot copy its algorithm code.

### B4. Other
- HTANV/City-Generator (Unity/C#): a rule-based starter project; low relevance because it targets Unity. ✅ (README only)

**Setting warning:** the open generators I found are **medieval** (B1, B3) or **American grid** (B2). If you want a modern, GTA-like city with every shop, B2's approach fits best; for fantasy, B1/B3. Decide the setting early (`VISION.md` §9).

---

## C. Road and network algorithms (papers and methods)

### C1. Galin, Peytavie, Maréchal, Guérin (2010). *Procedural Generation of Roads.* ✅
- Computer Graphics Forum 29(2): 429–438 · DOI 10.1111/j.1467-8659.2009.01612.x · https://diglib.eg.org/items/0aba12a9-bdbc-43a2-982c-5d1a9a43a2ba
- A weighted **anisotropic shortest path** between two points. The cost depends on terrain slope and on obstacles like rivers, lakes, mountains and forests. The road is then built into the terrain with parameterised models (excavation, tunnels, bridges).
- **Use:** our cost-field routing is a simplified version of this idea. Read it for cost design and for how they handle bridges and tunnels.

### C2. Galin, Peytavie, Guérin, Benes (2011). *Authoring Hierarchical Road Networks.* ✅
- Computer Graphics Forum · DOI 10.1111/j.1467-8659.2011.02055.x · https://www.cs.purdue.edu/homes/bbenes/papers/Galin11CGF.pdf
- Generates **highway, primary and secondary networks connecting cities, towns and villages** using a non-Euclidean metric and **path merging** that creates junctions. The user controls density and pattern, and can paint an **influence map** (or use primitives) to mark areas the roads should favour or avoid.
- **Use:** closest published match to your problem. Influence maps = our story hazards. Merging = our reuse discount, in a more rigorous form. Candidate for Phase 3 comparison.

### C3. Tero et al. (2010). *Rules for Biologically Inspired Adaptive Network Design.* ✅
- Science 327(5964): 439–442 · DOI 10.1126/science.1177894 · https://pubmed.ncbi.nlm.nih.gov/20093467/
- Slime-mould model whose networks matched the Tokyo rail system in cost, efficiency and **fault tolerance**. Supplementary figures show parameters moving the result from near a minimum spanning tree toward richer, more redundant connectivity.
- **Use:** optional experiment for network topology. Redundant links are a kind of "safety" (a closed road does not cut a town off).

### C4. Tobler's hiking function ✅
- Wikipedia: https://en.wikipedia.org/wiki/Tobler%27s_hiking_function · comparison study: https://arxiv.org/pdf/2303.16065v6
- `W = 6·exp(−3.5·|S + 0.05|)` km/h, `S` = slope (dh/dx) in the direction of travel. Flat ground ≈ 5 km/h. Off-path travel is commonly multiplied by about **0.6**; horseback by **5/4** (Wikipedia).
- The comparison paper tests walking-speed models on UK GPS tracks and discusses their limits. A modified Kondo–Seino version models up/downhill asymmetry.
- **Use:** the effort term, and the source of our road-reuse factor (§SPEC 10.3).

### C5. scikit-image least-cost path ✅
- Docs: `skimage.graph.route_through_array(array, start, end, fully_connected=True, geometric=True)` returns the path and its cost; built on `MCP` / `MCP_Geometric`. Path cost is the sum of cell costs (geometric mode adjusts for diagonal step length).
- **Caveat found:** a scikit-image mailing-list thread shows a path crossing "barrier" cells valued 255 because the alternative detour cost more. Use true masks and test them.
- **Limit:** per-cell costs cannot express uphill vs downhill asymmetry. Custom Dijkstra later.

---

## D. LLM + procedural content generation

### D1. Word2World (Nasir, James, Togelius, 2024) ✅
- Paper: https://arxiv.org/abs/2405.06686 · Code: https://github.com/umair-nasir14/Word2World (code licence not checked ❓)
- An LLM writes a **story**, extracts characters, tiles and goals, generates a 2D world as characters, then algorithmic fixes and evaluation (including an A* agent check) refine it over rounds. The paper states that generating a 2D level **directly** from a prompt is a significant challenge for LLMs.
- **Use:** pipeline inspiration, and evidence for rule P1 (LLM must not draw geometry). Their world is a small tile grid, far smaller than ours.

### D2. Word2Minecraft (2025) ✅
- https://arxiv.org/pdf/2503.16536 · Structured stories → game levels; the LLM makes a 2D layout of the main map. The paper identifies a scaling problem (one tile per object regardless of real size) and adds adaptive tile scaling.
- **Use:** supports our multi-scale design (world grid vs settlement frames).

### D3. GameTraversalBenchmark (2024) ⚠️
- https://export.arxiv.org/pdf/2410.07765 · Evaluates LLM **planning** by having models traverse 2D game maps; mentions errors such as invalid actions and broken constraints.
- **Use:** supporting context for "don't ask an LLM to plan paths". I did not read the results section, so **check the numbers before citing**.

---

## E. Local LLM tooling

| Item | Finding | Status |
|---|---|---|
| Ollama structured output | The `format` field takes a JSON schema and applies constrained decoding. A community article reports far fewer parse failures and one anecdotal speed-up (single measurement) | ✅ (community source) |
| Reliability caveat | Spring AI docs warn that not every Ollama model honours schema constraints equally | ✅ |
| Small-model difficulty | A Towards Data Science tutorial notes that filling a big nested schema is a lot for a small local model and splits the work into steps | ✅ |
| Kern | https://github.com/ndxrocks/kern, a framework for 1B–7B models using lightweight fill-in templates instead of full JSON Schema; includes JSON repair | ⚠️ young project; quality unverified |
| Osmosis-Structure-0.6B | A 0.6B model specialised for structured-output extraction (Hugging Face) | ⚠️ evaluate before use |

**Candidate models** (all available through Ollama per the sources):
- **Qwen3 4B**: described as strong at structure; Apache-2.0 (per a Hugging Face community article).
- **Gemma 4 E2B / E4B**: Google's family released 2026-04-02 (per KDnuggets). Check the Gemma licence terms yourself ❓.
- **Phi-4-mini 3.8B**: MIT licence (same community article).
- **Llama 3.2 3B**: general default.
- RAM rule of thumb from one self-hosting wiki: 8 GB → 3–4B models, 16 GB → 7–8B.

**Evidence quality warning:** one community benchmark dataset (LemOneLabs OMNIX) scores qwen-3-4b-q4 at 92/100 and gemma-4-e4b-q4 at 89/100, with Gemma best at format adherence. Another blog post reports Gemma 4 E4B failing silently at 16 GB RAM in a UI-generation workload. These are small, unrelated tests. **Use your own eval harness** (`SPEC.md` §6.5) on your hardware instead.

---

## F. Python libraries

| Need | Candidate | Notes | Status |
|---|---|---|---|
| Noise | `opensimplex` (PyPI) | numpy array functions `noise2array` etc.; simple | ✅ (licence not seen ❓) |
| Noise (alt) | `pyfastnoiselite` | Cython wrapper of FastNoise Lite. Original release 0.0.7 has no Python 3.14 wheels and no sdist per a fork's notes; the fork `pyfastnoiselite-ledfx` builds stable-ABI wheels | ⚠️ prefer `opensimplex` or your own FBM |
| Least-cost path | `scikit-image` | §C5 | ✅ |
| Distance transforms, filters | `scipy.ndimage` | e.g. nearest-river distance with indices | ❓ (standard) |
| Graphs | `networkx` | settlement graph, Delaunay pruning | ❓ (standard) |
| Geometry | `shapely` | smoothing checks, intersections | ❓ (standard) |
| Speed | `numba` | custom Dijkstra | ❓ (standard) |
| Validation | `pydantic` | WorldSpec | ❓ (standard) |
| LLM client | `ollama` (Python) | structured output as in `SPEC.md` §6 | ✅ (usage seen in articles) |

---

## G. Leads (not verified in this research)

- Chen, Esch, Wonka, Müller, Zhang (2008), *Interactive Procedural Street Modeling*: tensor-field streets. I believe MapGenerator builds on it ❓.
- Parish & Müller (2001), *Procedural Modeling of Cities*, cited by the Galin 2011 paper ❓ (reference label only seen).
- Barnes et al. (2014), *Priority-Flood*: depression filling ❓.
- Wave Function Collapse (mxgmn/WaveFunctionCollapse): possible for shop and building interiors; I believe MIT ❓.
- Haxe can target several languages, which may allow compiling TownGeneratorOS to JS or Python ❓ (check against its GPL licence anyway).
- `scikit-fmm`: fast marching, to reduce grid bias ❓.
- Engines: Godot (believed MIT), Tiled, LDtk ❓.
- The open-source "City Map Generator" that watabou pointed to ❓.

---

## H. Adopt vs reimplement (recommendations, **[PROPOSED]**)

| Component | Recommendation | Reason |
|---|---|---|
| Terrain noise | **Reimplement** (numpy + `opensimplex`) | The LLM must steer a handful of knobs and masks; small code |
| Hydrology | **Reimplement**, studying mapgen4 and priority-flood | Need ford and flood layers that no generator exposes |
| Country layer (states, cultures) | v1: simple own states, or **import FMG JSON** (MIT) | Decide in Phase 3 |
| **Road network** | **Reimplement** (core of the project) using C1, C2, C4 | Nobody's roads here use your story hazards |
| Fantasy city layout | **Study** B1; port only if GPL is fine | Licence |
| Modern city layout | **Reimplement tensor fields in Python** (idea from B2/G) | Licence, setting fit |
| Villages | **Own generator** (organic road growth) or B3 outputs as assets after terms check | Closed source |
| Shop interiors | Templates now; WFC later (G) | Not needed for the first slice |
| LLM structure | Ollama + Pydantic | §E |

---

## I. Licence rules of thumb (not legal advice)

- **MIT / Apache-2.0** (Azgaar FMG, mapgen4): may be used in commercial and closed projects. Keep copyright and licence notices; Apache-2.0 also carries a patent grant and NOTICE handling.
- **GPL-3.0** (TownGeneratorOS, MapGenerator): if you copy, port or link their code into software you **distribute**, the whole distributed program must be GPL-3.0 with source available. For a personal, never-distributed project this does not bite. For a closed-source or commercial release it does. Reimplementing a *published algorithm* in your own code is different from copying their code, but keep your implementation independent and from the paper or docs.
- **Closed source** (Village Generator): no code to reuse; outputs are governed by the author's stated terms. Re-check them.
- **Papers:** ideas and algorithms are not copyright-protected the way code is. Patents were not researched. If you go commercial, check.
- **Model weights:** read each model's licence (Apache-2.0, MIT, and custom terms differ).

---

## J. Research log (for audit)

All on 2026-11-24, standard mode.

| # | Query (short) | Used for |
|---|---|---|
| 1 | Azgaar Fantasy Map Generator license, routes, burgs | A1 |
| 2 | watabou TownGeneratorOS license, source | B1 |
| 3 | ProbableTrain MapGenerator tensor field license | B2 |
| 4 | Galin "Procedural Generation of Roads" | C1, C2 |
| 5 | Word2World LLM stories and 2D worlds | D1–D3 |
| 6 | Ollama structured outputs JSON schema small local model | E |
| 7 | Tobler hiking function formula | C4 |
| 8 | redblobgames mapgen4 license | A2 |
| 9 | scikit-image route_through_array | C5 |
| 10 | open source procedural village generator | B3, B4 |
| 11 | Tero 2010 Physarum network design | C3 |
| 12 | best small local LLM for JSON output 2026 | E |
| 13 | opensimplex / pyfastnoiselite Python noise | F |

**Not searched or not found:** a Python-native village generator; Azgaar's route algorithm source; LICENSE file of TownGeneratorOS and MapGenerator opened directly; Word2World code licence; Gemma 4 licence terms; any patents. These are the first things to check next.

---

## K. Real-world story → game systems (2026-11-24, direct page reads)

Status: ✅ = page retrieved this session; ⚠️ = partial; ❓ = lead only.

### K1. Word2World — closest match to "story → playable world" ✅
- Repo https://github.com/umair-nasir14/Word2World (Apache-2.0, 69 stars/11 forks) · paper https://arxiv.org/abs/2405.06686 (2024, CC BY-SA 4.0).
- Flow: LLM writes a story → extracts characters/tiles/goals → places tiles → **algorithmic fixes + evaluation** refine over rounds; outputs `game_data.json`, playable with its `play_game.py`. Ablation study validates each step.
- It states that direct level generation by an LLM is challenging — matches VISION §2. Limits stated by authors: OpenAI models only, Windows only, most stable `gpt-4-turbo-2024-04-09`.
- **Use:** confirms our architecture (story → symbolic facts → code geometry → validate/repair). Their world is a small tile grid, not our 1024² map.

### K2. Generative Agents / Smallville ✅
- Repo https://github.com/joonspk-research/generative_agents (Apache-2.0, 22.4k stars) · paper https://arxiv.org/abs/2304.03442.
- Architecture: **memory stream → reflection → planning**; the paper's ablation says all three contribute critically to believable behaviour. One user-specified party idea spread autonomously over two days.
- Needs an OpenAI key; tested on Python 3.9.12; not a local-model project.
- **Use:** our StoryBible/PlotEvent facts need memory/reflection/planning only when we get to believable NPCs (Phase 5+), not for world generation.

### K3. AI Town ✅
- Repo https://github.com/a16z-infra/ai-town (MIT, 10.8k stars); `ARCHITECTURE.md` read directly.
- Stack: Convex backend + PixiJS client + **Ollama default** (`llama3`) · memories are LLM summaries + embeddings in a vector DB, cached by text hash · maps authored in Tiled, exported JSON, converted by `data/convertMap.js`.
- Design: game engine decoupled from agents — agents submit **inputs**, never write game state; 60 ticks/s batched into 1 step/s; "keep game state under a few dozen kilobytes".
- **Use:** precedent for our engine-neutral export and separate LLM layer; warning about full-world state size supports tiled loading.

### K4. Voyager ✅
- Paper https://arxiv.org/abs/2305.16291 (2023), code https://voyager.minedojo.org/.
- Three parts: automatic curriculum, growing skill library of executable code, iterative prompting with **environment feedback + execution errors + self-verification**.
- **Use:** quest chains for full plot adaptation should be generated with verification against world facts, not one shot — same validate/repair/log rule as SPEC 6.3.

### K5. Ollama structured outputs (official) ✅
- https://ollama.com/blog/structured-outputs (2024-12-06): `format=` takes a JSON schema; Python uses Pydantic `model_json_schema()` + `model_validate_json()`. Tips: say "return as JSON" in the prompt, temperature 0 for determinism. Official extraction example uses an `items: list[Pet]` wrapper — matches our per-type extraction schemas.
- Local finding: `lfm3-vl:latest` needs `think=False` and `num_predict` ≥ 800, otherwise hidden thinking tokens leave an empty `content` ❓ (model-specific, not in the docs).

### K6. Discarded lead
- arXiv 1709.00539 was guessed as a PCGML survey; it is an unrelated HR compatibility paper. **Do not cite.** The real PCGML survey ID remains unverified ❓.

### K7. Lost in the Middle ✅
- arXiv:2307.03172 (TACL 2023): models use the beginning and end of long contexts best; relevant facts in the middle are used much less reliably, even by explicitly long-context models.
- **Use:** we already chunk the novel; when building extraction prompts, put the key instruction and any cross-chunk digest at the **edges** of the prompt, not in a long middle block.

### K8. Outlines ✅
- github.com/dottxt-ai/outlines (Apache-2.0, 16k stars) · paper arXiv:2307.09702: constrains generation at decode time (JSON/Pydantic, regex, grammars); works with Ollama; guarantees valid structure instead of repairing after generation.
- **Use:** if validate/repair/retry still leaves invalid JSON, guided generation is the next lever. Adding it means a new dependency — ask before installing.

### K9. llama.cpp KV streaming / SWA ✅
- llama.cpp server README: `--context-shift` (default off) shifts old tokens out on infinite generation; `--cache-reuse N` reuses cached KV via shifting (needs prompt caching); `--swa-full` uses a **full-size** SWA cache (default off — enabling it disables the streaming/pruning behaviour); `-ctk/-ctv` set KV types; `--cache-prompt` is on by default.
- llama.cpp PR #13194 (iSWA, merged 2025-05): the SWA cache "automatically forgets/prunes old tokens on commit"; it is much smaller than the full cache. Advanced cache ops (shift/reuse/branching) are **not** possible with a pruning SWA cache — pick streaming *or* shifting, not both.
- Our Ollama log shows `llama_kv_cache_iswa: creating SWA KV cache, size = 1280 cells` for lfm3-vl: streaming KV is already active and model-driven. `OLLAMA_KV_CACHE_TYPE=q8_0` is global per Ollama FAQ, but this hybrid model still logs `f16`.
- Measured on machine: 65k context → 64% CPU/36% GPU with streaming KV intact; 8k → 100% GPU but shorter context. User requires full context, so we keep it and accept the split.

### K10. Adaptive KV streaming forks (Oceanus) ✅ / ⚠️
- RaymondHuang210129/llama.cpp-adaptive-kv-streaming V3 "Oceanus" ✅ (MIT, 502★): full KV history in **pinned host RAM**, VRAM holds resident KV + a shared prefetch ring; adaptive repartitioning; `--shared-device-memory-mib` arena found by `benchmarks/find-max-arena.py`. Quick-start flags: `--n-gpu-layers 999 --flash-attn on --fit off --no-context-shift --cache-ram 0`, KV types `q8_0`/`q4_0`.
- troed fork ✅ (40★): synced to upstream llama.cpp 2026-11-22; **requires** `-DGGML_CUDA_FA_QUANTS="q8_0-q4_0,q8_0-q8_0,q4_0-q4_0"` or long decodes silently fall back to f16 conversion and die at prefill→decode. Windows caveats: NVIDIA control-panel "Sysmem Fallback = Prefer No Sysmem Fallback", auto-arena over-probes on Windows.
- ggml discussion #28216 ✅: author states implementation is **CUDA-specific**, experimental, benchmarked on RTX 5070 Ti 16 GB / PCIe 5.0; a PCIe 4.0 x16 user saw throughput collapse past 80k; PCIe 3.0 user saw "strong quadratic slowdown". V3 supported models are **only Qwen3.8-27B and Gemma 4 31B** — no LFM/1.7B models. GPU evidence table: SM61 (GTX 10-series) = build/forward-JIT checks only, actual hardware evidence **pending**.
- Local hardware ✅: GTX 1050, compute 6.1, 4 GB VRAM, **PCIe 3.0 x8** (~8 GB/s), 15.8 GB RAM but only 4.1 GB free; no `cl.exe`, `cmake` or `nvcc` installed. Conclusion: the fork cannot help this machine with lfm3-vl — unsupported model, no qualified SM61 runtime, ~8x less PCIe bandwidth, and weights of the supported 27B models (≈16 GB) cannot fit 4 GB anyway (fork streams KV, not weights). ⚠️ decision deferred to user.

- K10 correction ✅: **upstream** llama.cpp v1.0.0 (2026-11-13) does ship several streaming-adjacent features: `-kvo/--no-kv-offload` (KV offload, default on), `-ctk/-ctv` quantized KV incl. new OCP FP8, iSWA cache pruning (`llama_kv_cache_iswa`), `--context-shift`, `--cache-reuse`, and context checkpoints. However the upstream server flag list has **no** `--shared-device-memory-mib`, `--kv-stream-arena-mib` or ring-buffer prefetch — that adaptive pinned-RAM + lookahead streaming is fork-only. Upstream publishes prebuilt binaries (nightly b12359), so a no-compiler experiment is possible: point llama-server at Ollama's lfm3-vl GGUF blob with `-ctk q8_0 -ctv q4_0 -kvo -c 65536`, measure CPU/GPU split and speed. ⚠️ not yet attempted (new tool download → ask first).

### K9. Hugging Face PyBot (candidate memory layer) ✅
- Repo https://github.com/huggingface/pybot (Apache-2.0, 1.2k stars); README read directly.
- It is a **complete rule-based chatbot** (no weights, no training): ~640k lines / 528 Python files, CLI (`python -m pybot`), an arbiter that picks one of many modules' replies, and a few seconds of startup to load. Its `bot/memory/` (~109k lines) stores "what you and PyBot have said so far"; `bot/knowledge/` (~317k lines) holds world facts as data.
- Assessment: **not a usable memory library for us**. There is no documented public memory API; its memory is a conversation log, not retrieval over extracted facts with provenance/aliases. Importing internal modules would mean vendoring a 640k-line app with slow startup and no interface stability. Licence would be fine (Apache-2.0, keep notices), but the fit is poor.
- **Use:** study its *idea* (separate memory store, knowledge-as-data, arbiter) as reference only; keep our lightweight adaptive context (`src/stw/llm/context.py`) + StoryBible provenance. Adding it as a dependency requires user approval (CONTEXT §4.10).

### K10. City generator URLs / licences (direct source reads) ✅
- Watabou **city-generator** (`https://watabou.github.io/city-generator/`) is the Medieval Fantasy City Generator web app (`mfcg.js`); its `URLState` + `Fd.fromURL` read `?size=`, `?seed=`, `?name=`, `?population=` etc. So deterministic per-town URLs are possible. Source code of the older generator (TownGeneratorOS) is GPL-3.0; check output terms before commercial use.
- TownGeneratorOS README gives a seed-able hosted copy: `http://fantasycities.watabou.ru/?size=15&seed=682063530` ✅.
- ProbableTrain **MapGenerator** README: procedurally generates American-style cities, exports PNG/SVG/STL; licence **LGPL-3.0** (README, corrects the earlier ⚠️ GPL note); generator at `https://probabletrain.itch.io/city-generator`, docs `https://maps.probabletrain.com`. No seed URL verified ❓.
- **Use:** `src/stw/city/` generates a stable seed per (town, style) and a gallery linking each tool; exported PNG/SVG become assets. No code was copied from any of these tools.

### K11. Local generators + LLM tool control (verified) ✅
- Watabou MFCG is a static OpenFL build: `index.html`, `mfcg.js`, `favicon.png` plus `Assets/` (fonts, `default/ink/bw/vivid/natural/modern/grammar.json`, name lists). All fetched from `https://watabou.github.io/city-generator/` and served locally; headless Edge screenshot is pixel-identical to the hosted version. Its `URLState`/`Fd.fromURL` accept `size/seed/name`; `Aa.baseURL` strings in `mfcg.js` are for share links/legacy assets, not needed for local rendering.
- FMG 1.158 ships a complete Assistant (`src/controllers/assistant`, `src/services/assistant`), including `read_map`, `show_chart`, `show_card`, `read_docs`, `propose_change` with dry-run/undo, and a "local" provider whose default base URL is `http://localhost:11434/v1` (Ollama's OpenAI-compatible endpoint). CORS preflight from FMG's origin succeeds. `lfm3-vl:latest`, `qwen3.5:2b`, `granite4.1:3b`, `ministral-3:3b`, `bonsai-2:4b` all report the `tools` capability.
- The Assistant's `read_map` asks the model to author JS against `FMG.pack`; on a 3–8B local model this fails intermittently (syntax/runtime errors). We therefore added explicit bounded tools (`src/stw/tools/registry.py`) that read FMG's `.map` economy arrays (states, markets, goods, deals) and can write a clamped tax edit to a **new** `.map`, plus deterministic Watabou links and chart output. Verified end-to-end with `lfm3-vl:latest` tool calls grounded in real data.

### Adopt recommendations **[PROPOSED]**
- Keep the narrow WorldSpec interface and code-owned geometry (K1).
- Add reflection/planning to NPCs only after the world/quest slice works (K2).
- Keep LLM output out of engine state; submit validated facts/quests as inputs (K3).
- Feed verifier results back into prompts (K4) — our eval harness already scores grounding/recall.

### Log additions
| # | Page (short) | Used for |
|---|---|---|
| 14 | github.com/umair-nasir14/Word2World + arxiv 2405.06686 | K1 |
| 15 | github.com/joonspk-research/generative_agents + arxiv 2304.03442 | K2 |
| 16 | github.com/a16z-infra/ai-town + ARCHITECTURE.md | K3 |
| 17 | arxiv 2305.16291 (Voyager) | K4 |
| 18 | ollama.com/blog/structured-outputs | K5 |
| 19 | arxiv 2307.03172 (Lost in the Middle) | K7 |
| 20 | github.com/dottxt-ai/outlines + arxiv 2307.09702 | K8 |
| 21 | github.com/huggingface/pybot + README | K9 |
| 21 | llama.cpp server README (context-shift, swa-full, cache-reuse) | K9 |
| 22 | llama.cpp PR 13194 (iSWA streaming KV cache) | K9 |
| 23 | Ollama FAQ (global KV cache type) + local `ollama ps` | K9 |
| 24 | RaymondHuang210129/llama.cpp-adaptive-kv-streaming README | K10 |
| 25 | troed/llama.cpp-adaptive-kv-streaming README (build flags, Windows caveats) | K10 |
| 26 | ggml-org/llama.cpp discussion 28216 (scope, PCIe results) | K10 |
