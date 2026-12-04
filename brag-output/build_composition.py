from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
OUT = HERE / 'composition'
(OUT / 'compositions').mkdir(exist_ok=True)
audio = json.loads((OUT / 'assets/audio-data.json').read_text())
scenes = [
    ('hook', 0, 3.70, 'WAYLORE / WORLD BUILDER', 'A world worth<br>getting lost in.', 'Local AI. Explorable terrain.', 'terrain.png', '01 / THE WORLD'),
    ('builder', 3.70, 4.74, 'START WITH A LANDSCAPE', 'Describe it.<br>Explore it.', 'Generate a world · Explore · God mode', 'builder.png', '02 / MAKE YOUR WORLD'),
    ('shop', 8.44, 4.21, 'YOUR JOURNEY', 'Pick up<br>the medicine.', 'A parcel. A destination.<br>A changing world.', 'shop-detail.png', '03 / TAKE THE JOURNEY'),
    ('weather', 12.65, 5.35, 'WEATHER & WATER', 'The weather<br>changes<br>the road.', 'Storms can flood your route.', 'flood.png', '04 / WATCH THE WORLD CHANGE'),
    ('outro', 18, 4, 'WORK IN PROGRESS', 'Waylore', 'World builder', 'terrain.png', 'PROTOTYPE'),
]
css = '''
@font-face{font-family:WayloreDisplay;src:url('assets/fonts/georgia.ttf')}
@font-face{font-family:WayloreBody;src:url('assets/fonts/segoeui.ttf')}
*{box-sizing:border-box;margin:0}
#root{position:absolute;inset:0;color:var(--color-ink,#f1efe2);font-family:WayloreBody}
.ground{position:absolute;inset:0;background:var(--color-ground,#182622)}
.layout{position:absolute;inset:0}
.eyebrow{position:absolute;left:120px;top:140px;font-size:28px;letter-spacing:3px;color:#d2ec9b}
.heading{position:absolute;left:120px;top:290px;width:610px;font:400 88px/1.08 WayloreDisplay;letter-spacing:-3px;color:#f1efe2}
.sub{position:absolute;left:120px;top:660px;width:525px;font:400 28px/1.5 WayloreBody;color:#adbcab}
.frame{position:absolute;left:760px;top:225px;width:1040px;height:650px;overflow:hidden;border:2px solid #3e5148;border-radius:10px;background:#1b2b27}
.picture{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.builder .frame,.weather .frame{left:710px;top:235px;width:1090px;height:614px}
.builder .picture,.weather .picture{object-fit:contain}
.shop .frame{left:920px;top:240px;width:680px;height:600px;border:0;border-radius:0}
.shop .sub{top:610px}
.weather .heading{font-size:78px;top:270px}
.weather .sub{top:620px}
.outro .heading{font-size:142px;top:320px;width:630px}
.outro .sub{top:520px;font-size:38px;color:#d2ec9b}
.outro .frame{left:850px;width:950px;top:185px;height:710px}
.outro .prototype{position:absolute;left:120px;top:630px;font-size:28px;letter-spacing:5px;color:#adbcab}
.footer{position:absolute;left:120px;top:965px;font-size:28px;letter-spacing:2px;color:#adbcab}
.footnote{position:absolute;left:710px;top:887px;width:1090px;font-size:28px;color:#adbcab}
.accent{position:absolute;left:120px;top:238px;width:72px;height:5px;background:#d2ec9b;transform-origin:left center}
.credit{position:absolute;left:120px;top:800px;width:630px;font-size:28px;line-height:1.5;color:#adbcab}
'''
for name, start, duration, eyebrow, title, sub, asset, footer in scenes:
    rms = max(f['rms'] for f in audio['frames'][int(start*30):int((start+.4)*30)])
    footnote = '<p class="footnote">Simplified game simulation · provisional parameters</p>' if name == 'weather' else ''
    extras = '<p class="prototype">PROTOTYPE</p><p class="credit">Music: Sascha Ende, ende.app (CC BY 4.0)</p>' if name == 'outro' else ''
    # Adapted catalog directional-wipe mask; no RGB flash or placeholder art.
    picture_motion = f"tl.fromTo('#{name}-frame',{{clipPath:'inset(0 100% 0 0)',x:60}},{{clipPath:'inset(0 0% 0 0)',x:0,duration:.65,ease:'power3.inOut'}},0);"
    title_motion = f"tl.fromTo('#{name}-title',{{opacity:0,y:24}},{{opacity:1,y:0,duration:.6,ease:'power4.out'}},.14);"
    if name == 'shop':
        title_motion = f"tl.fromTo('#{name}-title',{{opacity:0,clipPath:'inset(0 100% 0 0)'}},{{opacity:1,clipPath:'inset(0 0% 0 0)',duration:.55,ease:'power3.out'}},.1);"
    if name == 'outro':
        title_motion = f"tl.fromTo('#{name}-title',{{opacity:0}},{{opacity:1,duration:.65,ease:'power2.out'}},.08);"
    html = f'''<template>
<style>{css}</style>
<div id="root" data-composition-id="{name}" data-width="1920" data-height="1080">
<div class="ground"></div><div class="layout {name}">
<p class="eyebrow">{eyebrow}</p><div id="{name}-accent" class="accent" data-layout-ignore></div>
<h1 id="{name}-title" class="heading">{title}</h1><p id="{name}-sub" class="sub">{sub}</p>
<div id="{name}-frame" class="frame" data-hold><img id="{name}-image" class="clip picture" data-start="0" data-duration="{duration}" data-track-index="0" src="assets/{asset}" alt="Current Waylore {name} UI"></div>
{footnote}{extras}<p class="footer">{footer}</p>
</div></div>
<script>
const tl=gsap.timeline({{paused:true}});
{picture_motion}
{title_motion}
tl.fromTo('#{name}-sub',{{opacity:0}},{{opacity:1,duration:.45}},.45);
// Actual music RMS shapes the decorative entrance, without pulsing readable type.
tl.fromTo('#{name}-accent',{{scaleX:0}},{{scaleX:{1+rms*.15:.4f},duration:.55,ease:'power3.out'}},.18);
tl.to('#{name}-accent',{{scaleX:1,duration:.3}},.75);
window.__timelines['{name}']=tl;
</script>
</template>'''
    (OUT/'compositions'/f'{name}.html').write_text(html,encoding='utf-8')
variables = [
    {'id':'color-ground','type':'color','label':'Background','default':'#182622'},
    {'id':'color-ink','type':'color','label':'Text','default':'#f1efe2'},
    {'id':'color-accent','type':'color','label':'Accent','default':'#d2ec9b'},
]
hosts = '\n'.join(f'<div id="{n}" class="clip" data-composition-id="{n}" data-composition-src="compositions/{n}.html" data-start="{s}" data-duration="{d}" data-track-index="0" data-track-kind="graphics" data-width="1920" data-height="1080"></div>' for n,s,d,*_ in scenes)
root = f'''<!doctype html>
<html lang="en" data-composition-variables='{json.dumps(variables)}'>
<head><meta charset="utf-8"><title>Waylore — World builder</title><script src="assets/gsap.min.js"></script>
<style>*{{margin:0;box-sizing:border-box}}html,body{{width:1920px;height:1080px;overflow:hidden;background:#182622}}#root{{position:relative;width:1920px;height:1080px}}.clip{{position:absolute;inset:0}}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="22" data-width="1920" data-height="1080" data-fps="30">
{hosts}
<audio id="music" class="clip" data-start="0" data-duration="22" data-track-index="1" data-volume=".32" data-fade-in=".4" data-fade-out="1.5" src="assets/music.mp3"></audio>
<audio id="world-reveal" class="clip" data-start="3.70" data-duration=".18" data-track-index="2" data-volume=".24" src="assets/impact.ogg"></audio>
<audio id="shop-click" class="clip" data-start="8.44" data-duration=".01" data-track-index="2" data-volume=".35" src="assets/click.ogg"></audio>
<audio id="storm-reveal" class="clip" data-start="12.65" data-duration=".18" data-track-index="2" data-volume=".24" src="assets/impact.ogg"></audio>
</div><script>window.__timelines=window.__timelines||{{}};window.__timelines.main=gsap.timeline({{paused:true}});</script></body></html>'''
(OUT/'index.html').write_text(root,encoding='utf-8')
print('Built five current-UI scenes, 22 seconds at 1920x1080.')

plan = '''# Brag Plan: Waylore World builder

Source of truth: PLAY.md and vendor/Fantasy-Map-Generator/src/waylore/{index.html,style.css,main.ts}. Fresh browser captures from the current /waylore/ page. The older /merged/ atlas and its screenshots are excluded.

## Nine planning answers
1. Waylore is a local-AI world builder with explorable pixel terrain and a living weather simulation.
2. Strongest visible payoff: a storm floods roads during a medicine courier journey.
3. Hook: actual pixel terrain and the line “A world worth getting lost in.”
4. Real UI: generation workbench, apothecary interior, weather controls and floodwater.
5. Duration: 22 seconds (creative default), landscape 1920×1080 at 30 fps.
6. Tone: polished, adventurous; restrained editorial type around the actual product.
7. Audio: quiet instrumental, soft transition accents and one pickup click; no narration.
8. Caption: Waylore: describe a world, explore its terrain, and carry medicine through changing weather. A work-in-progress world builder powered by local AI and Azgaar.
9. Flow: describe/explore → collect medicine at the apothecary → inspect roads flooded by a storm.

## Storyboard
- 0–3.70s: “A world worth getting lost in.” Real current terrain beside the title, settled hook.
- 3.70–8.44s: “Describe it. Explore it.” Full current World builder UI and generation controls. No fake generation result or speed claim.
- 8.44–12.65s: “Pick up the medicine.” Actual apothecary interior cropped for readability. Animated capture, not a live recording.
- 12.65–18s: “The weather changes the road.” Actual storm experiment and flooded terrain. Labeled simplified game simulation. Generated readouts reflect provisional simulation values.
- 18–22s: “Waylore / World builder / Prototype.” Actual terrain and final lockup, held for at least two seconds.

## Look and sound
Ground #182622, panel #1b2b27, ink #f1efe2, accent #d2ec9b, quiet #adbcab (current style.css). Local Georgia display and Segoe UI body files. No old parchment branding. Display 88px and margins 120px (creative defaults).

Happy Beats / Business Moves Vol.9 by Sascha Ende, ende.app, CC BY 4.0, credited in the outro. Cue preset read: 3.70, 8.44 and 12.65s guide major changes. Natural reading holds take precedence. Kenney CC0 soft impact and click accents. Audio extraction succeeded: real RMS shapes decorative entrances without pulsing readable type.

## Grounding
All images freshly captured from the actual current UI. Generated towns and the medicine quest are fictional game content. No old atlas screenshots, assistant chats, private records, local URLs or performance claims appear. No source app files or generation schemas changed.
'''
(HERE/'brag-plan.md').write_text(plan,encoding='utf-8')
(HERE/'composition-brief.md').write_text('''# Hyperframes Composition Brief: Waylore

Create a local 22-second 1920×1080 launch film from the current World builder. Follow brag-plan.md; all source images are fresh captures in composition/assets. The old merged atlas is excluded.

LOOK: #182622 ground; #f1efe2 ink; #d2ec9b accent; #adbcab quiet; Georgia display and Segoe UI body; 88px display and 120px margins (creative defaults). Real pixel terrain provides the visual texture.
BANNED: old screenshots, parchment style, fabricated gameplay, speed claims, generic SaaS language, floating titles, waveform graphics.

Five editable scene sub-compositions with a local GSAP runtime and local fonts. Adapt the registry directional-wipe mask without its RGB flashes or placeholder art. Vary title entrances and settle readable type quickly. The actual builder, apothecary and storm/flood view are the centerpiece. Animated captures, no fabricated cursor.

Music: Happy Beats / Business Moves Vol.9, Sascha Ende, ende.app (CC BY 4.0). Gain .32, fade in .4s and fade out 1.5s (creative defaults). Kenney CC0 accents. Major entrances use preset cues at 3.70, 8.44 and 12.65s. Real extracted RMS shapes decorative entrances only.

Run full Hyperframes check with DOM text contrast coverage; inspect snapshots; render delivery MP4; verify duration, resolution and audio; pick a settled product-bearing poster and replace only frame zero. Keep everything local. No publishing.
''',encoding='utf-8')
(HERE/'share-copy.txt').write_text('Waylore: describe a world, explore its terrain, and carry medicine through changing weather. A work-in-progress world builder powered by local AI and Azgaar.\n\nMusic: Sascha Ende, ende.app (CC BY 4.0).\n',encoding='utf-8')
