from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
OUT = HERE / 'composition'
(OUT / 'compositions').mkdir(exist_ok=True)

# Real UI recordings play at their original speed. Only generation omits waiting.
# Each gameplay scene uses GSAP camera pan/zoom + callout pills timed to actual UI events.
scenes = [
    {
        'id': 'intro',
        'duration': 2.6,
        'title': 'Waylore',
        'note': 'A world you can explore.',
        'src': 'terrain.png',
        'kind': 'image',
        'tag': 'WORLD BUILDER / PROTOTYPE',
    },
    {
        'id': 'generate',
        'duration': 7.0,
        'title': '01 / Describe a world',
        'note': 'Local AI generation · waiting time shortened',
        'src': 'generate-edit.mp4',
        'kind': 'video',
        'tag': 'ACTUAL GAMEPLAY',
        'pill': ('Prompt → local AI → new archipelago', 3.7, 6.6),
        'cam': [
            # Focus on the Generate a world prompt & button first, then reveal the new map
            {'t': 0.0, 'scale': 1.82, 'ox': '16%', 'oy': '24%', 'dur': 0.01},
            {'t': 3.1, 'scale': 1.0, 'ox': '50%', 'oy': '50%', 'dur': 0.85},
        ],
    },
    {
        'id': 'pickup',
        'duration': 7.1,
        'title': '02 / Collect the medicine',
        'note': 'Enter the shop → collect the parcel → receive the destination',
        'src': 'pickup.mp4',
        'kind': 'video',
        'tag': 'ACTUAL GAMEPLAY',
        'pill': ('Satchel updated: Medicine parcel · 73 tiles SE', 5.2, 6.9),
        'cam': [
            {'t': 0.0, 'scale': 1.32, 'ox': '52%', 'oy': '46%', 'dur': 0.01},
            {'t': 1.1, 'scale': 1.28, 'ox': '54%', 'oy': '48%', 'dur': 0.6},
            {'t': 5.1, 'scale': 1.62, 'ox': '18%', 'oy': '44%', 'dur': 0.75},
        ],
    },
    {
        'id': 'walk',
        'duration': 7.2,
        'title': '03 / Travel toward the healer',
        'note': 'WASD movement · walking advances the world clock',
        'src': 'walk.mp4',
        'kind': 'video',
        'tag': 'ACTUAL GAMEPLAY',
        'pill': ('World clock: Hour 0 → Hour 2', 4.3, 6.9),
        'cam': [
            {'t': 0.0, 'scale': 1.48, 'ox': '60%', 'oy': '58%', 'dur': 0.01},
            {'t': 4.1, 'scale': 1.32, 'ox': '24%', 'oy': '56%', 'dur': 0.85},
        ],
    },
    {
        'id': 'storm',
        'duration': 8.7,
        'title': '04 / Change the weather',
        'note': 'God mode experiment → advance six hours → inspect flooded roads',
        'src': 'storm.mp4',
        'kind': 'video',
        'tag': 'ACTUAL GAMEPLAY',
        'pill': ('Day 1, Hour 8 · 55 road tiles flooded', 4.8, 8.4),
        'cam': [
            {'t': 0.0, 'scale': 1.72, 'ox': '18%', 'oy': '56%', 'dur': 0.01},
            {'t': 3.3, 'scale': 1.18, 'ox': '62%', 'oy': '44%', 'dur': 0.9},
        ],
    },
    {
        'id': 'drainage',
        'duration': 4.0,
        'title': '05 / Inspect the flow',
        'note': 'Drainage overlay · move the pointer to inspect downstream flow',
        'src': 'drainage.mp4',
        'kind': 'video',
        'tag': 'ACTUAL GAMEPLAY',
        'pill': ('Live watershed & downstream trace', 0.4, 3.8),
        'cam': [
            {'t': 0.0, 'scale': 1.08, 'ox': '64%', 'oy': '54%', 'dur': 0.01},
            {'t': 0.2, 'scale': 1.46, 'ox': '64%', 'oy': '54%', 'dur': 3.4},
        ],
    },
    {
        'id': 'outro',
        'duration': 3.4,
        'title': 'Waylore',
        'note': 'Local AI world builder · prototype',
        'src': 'terrain.png',
        'kind': 'outro',
        'tag': 'WORLD BUILDER / PROTOTYPE',
    },
]

css = '''
@font-face{font-family:WayloreDisplay;src:url('assets/fonts/georgia.ttf')}
@font-face{font-family:WayloreBody;src:url('assets/fonts/segoeui.ttf')}
*{box-sizing:border-box;margin:0}
#root{position:absolute;inset:0;font-family:WayloreBody;color:#f1efe2;overflow:hidden}
.ground{position:absolute;inset:0;background:#182622}
.viewport{position:absolute;left:0;right:0;top:110px;bottom:96px;overflow:hidden;background:#182622}
.stage{position:absolute;inset:0;transform-origin:50% 50%;will-change:transform}
.media{position:absolute;inset:0;width:1920px;height:874px;object-fit:contain}
.top{position:absolute;left:0;right:0;top:0;height:110px;background:#182622;border-bottom:1px solid #3e5148}
.bottom{position:absolute;left:0;right:0;bottom:0;height:96px;background:#182622;border-top:1px solid #3e5148}
.title{position:absolute;left:120px;top:28px;font:400 45px/1.2 WayloreDisplay;color:#f1efe2}
.note{position:absolute;left:120px;top:1008px;font:400 28px/1.2 WayloreBody;color:#d2ec9b;max-width:1680px}
.tag{position:absolute;right:120px;top:42px;font-size:26px;letter-spacing:2px;color:#adbcab}
.pill{position:absolute;right:120px;bottom:124px;padding:12px 22px;background:rgba(24,38,34,0.94);border:1px solid #d2ec9b;border-radius:8px;font-size:24px;color:#f1efe2;opacity:0;box-shadow:0 8px 24px rgba(0,0,0,0.45)}
.hero .viewport{inset:0;top:0;bottom:0}
.hero .media{left:820px;top:160px;width:980px;height:740px;object-fit:cover;border:1px solid #3e5148;border-radius:10px}
.hero .title{left:120px;top:300px;font-size:142px;width:660px}
.hero .note{left:120px;top:540px;font-size:34px;width:620px;color:#d2ec9b}
.hero .top,.hero .bottom{display:none}
.hero .tag{left:120px;top:170px;right:auto;letter-spacing:3px}
.credit{position:absolute;left:120px;top:830px;width:640px;font-size:26px;line-height:1.5;color:#adbcab}
.recap{position:absolute;left:820px;top:170px;width:980px;display:grid;grid-template-columns:1fr 1fr;gap:24px}
.card{background:#1f302b;border:1px solid #3e5148;border-radius:10px;padding:28px 30px}
.card-num{font-size:22px;letter-spacing:2px;color:#d2ec9b;margin-bottom:10px}
.card-title{font:400 32px/1.25 WayloreDisplay;color:#f1efe2;margin-bottom:8px}
.card-desc{font-size:22px;line-height:1.4;color:#adbcab}
.outro-thumb{position:absolute;left:820px;top:630px;width:980px;height:270px;object-fit:cover;border:1px solid #3e5148;border-radius:10px}
'''

start = 0.0
hosts = []

for s in scenes:
    n = s['id']
    d = s['duration']
    title = s['title']
    note = s['note']
    src = s['src']
    kind = s['kind']
    tag = s['tag']
    hero = kind in ('image', 'outro')

    if kind == 'video':
        media = f'<div class="viewport"><div id="{n}-stage" class="stage"><video id="{n}-video" class="clip media" data-start="0" data-duration="{d}" data-track-index="0" src="assets/{src}" muted playsinline></video></div></div>'
    elif kind == 'image':
        media = f'<div class="viewport"><img id="{n}-image" class="clip media" data-start="0" data-duration="{d}" data-track-index="0" src="assets/{src}" alt="Current Waylore terrain"></div>'
    else:
        media = f'''<div class="recap">
  <div class="card"><div class="card-num">01 / GENERATE</div><div class="card-title">Describe a world</div><div class="card-desc">Local AI turns text prompts into terrain &amp; biomes.</div></div>
  <div class="card"><div class="card-num">02 / QUEST</div><div class="card-title">Collect &amp; deliver</div><div class="card-desc">Visit shops, pick up parcels, follow road guides.</div></div>
  <div class="card"><div class="card-num">03 / SIMULATE</div><div class="card-title">Dynamic weather</div><div class="card-desc">Storms advance the clock and flood low roads.</div></div>
  <div class="card"><div class="card-num">04 / INSPECT</div><div class="card-title">Watershed flow</div><div class="card-desc">Trace upstream drainage and flood risk live.</div></div>
</div>
<img id="{n}-image" class="clip outro-thumb" data-start="0" data-duration="{d}" data-track-index="0" src="assets/{src}" alt="Waylore terrain preview">'''

    credit = '<p class="credit">Music: Sascha Ende, ende.app (CC BY 4.0)</p>' if kind == 'outro' else ''
    pill_html = f'<div id="{n}-pill" class="pill">{s["pill"][0]}</div>' if 'pill' in s else ''

    # Build GSAP timeline
    tl_lines = []
    if kind == 'image':
        tl_lines.append(f"tl.fromTo('#{n}-tag',{{opacity:0,y:12}},{{opacity:1,y:0,duration:.4,ease:'power3.out'}},.05);")
        tl_lines.append(f"tl.fromTo('#{n}-title',{{opacity:0,y:20}},{{opacity:1,y:0,duration:.55,ease:'power4.out'}},.12);")
        tl_lines.append(f"tl.fromTo('#{n}-note',{{opacity:0,y:14}},{{opacity:1,y:0,duration:.45,ease:'power3.out'}},.25);")
        tl_lines.append(f"tl.fromTo('#{n}-image',{{scale:1.0}},{{scale:1.06,duration:{d:.2f},ease:'none'}},0);")
        tl_lines.append(f"tl.to('#root',{{opacity:0,duration:.25,ease:'power2.in'}},{d - 0.25:.2f});")
    elif kind == 'outro':
        tl_lines.append("tl.fromTo('#root',{opacity:0},{opacity:1,duration:.3,ease:'power2.out'},0);")
        tl_lines.append(f"tl.fromTo('#{n}-title',{{opacity:0,y:16}},{{opacity:1,y:0,duration:.45,ease:'power3.out'}},.08);")
        tl_lines.append("tl.fromTo('.card',{opacity:0,y:16},{opacity:1,y:0,duration:.4,stagger:.08,ease:'power3.out'},.15);")
    else:
        # Gameplay scene: smooth fade in/out, title slide, camera pan/zoom, optional pill
        tl_lines.append("tl.fromTo('#root',{opacity:0},{opacity:1,duration:.22,ease:'power2.out'},0);")
        tl_lines.append(f"tl.fromTo('#{n}-title',{{opacity:0,x:-18}},{{opacity:1,x:0,duration:.35,ease:'power3.out'}},.05);")
        tl_lines.append(f"tl.fromTo('#{n}-note',{{opacity:0,y:8}},{{opacity:1,y:0,duration:.35,ease:'power3.out'}},.1);")
        for step in s.get('cam', []):
            tl_lines.append(
                f"tl.to('#{n}-stage',{{scale:{step['scale']},transformOrigin:'{step['ox']} {step['oy']}',duration:{step['dur']},ease:'power2.inOut'}},{step['t']});"
            )
        if 'pill' in s:
            txt, t_in, t_out = s['pill']
            tl_lines.append(f"tl.fromTo('#{n}-pill',{{opacity:0,y:10}},{{opacity:1,y:0,duration:.3,ease:'power3.out'}},{t_in});")
            tl_lines.append(f"tl.to('#{n}-pill',{{opacity:0,y:6,duration:.25,ease:'power2.in'}},{t_out});")
        tl_lines.append(f"tl.to('#root',{{opacity:0,duration:.22,ease:'power2.in'}},{d - 0.22:.2f});")

    extra = '\n'.join(tl_lines)
    html = f'''<template><style>{css}</style>
<div id="root" data-composition-id="{n}" data-width="1920" data-height="1080">
<div class="ground"></div><div class="{'hero' if hero else 'game'}">
{media}<div class="top"></div><div class="bottom"></div>
<h1 id="{n}-title" class="title">{title}</h1><p id="{n}-note" class="note">{note}</p><p id="{n}-tag" class="tag">{tag}</p>{pill_html}{credit}
</div></div><script>const tl=gsap.timeline({{paused:true}});\n{extra}\nwindow.__timelines['{n}']=tl;</script></template>'''
    (OUT / 'compositions' / f'{n}.html').write_text(html, encoding='utf-8')
    hosts.append(
        f'<div id="{n}" class="clip" data-composition-id="{n}" data-composition-src="compositions/{n}.html" '
        f'data-start="{start:.3f}" data-duration="{d}" data-track-index="0" data-track-kind="graphics" '
        f'data-width="1920" data-height="1080"></div>'
    )
    start += d

root = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Waylore — gameplay walkthrough</title><script src="assets/gsap.min.js"></script>
<style>*{{margin:0;box-sizing:border-box}}html,body,#root{{width:1920px;height:1080px;overflow:hidden;background:#182622}}#root{{position:relative}}.clip{{position:absolute;inset:0}}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{start:.3f}" data-width="1920" data-height="1080" data-fps="30">
{''.join(hosts)}
<audio id="music" class="clip" data-start="0" data-duration="{start:.3f}" data-track-index="1" data-volume=".28" data-fade-in=".5" data-fade-out="1.5" src="assets/music.mp3"></audio>
</div><script>window.__timelines=window.__timelines||{{}};window.__timelines.main=gsap.timeline({{paused:true}});</script></body></html>'''
(OUT / 'index.html').write_text(root, encoding='utf-8')

print(f'Built upgraded gameplay walkthrough: {start:.1f}s')
