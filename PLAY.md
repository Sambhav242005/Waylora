# Play Waylore

> Player guide. For setup, local URLs and videos see [README.md](README.md).

On this Windows workstation, double-click **Play Waylore.cmd**. It opens the world builder in your browser. If the launcher started the server, leave its window open while playing.

The app starts on foot in **Explore**. Walk with WASD or the arrow keys, drag to look around, turn a quarter turn with Q or R, and zoom with the wheel or the − and + buttons. Press E near a marked entrance. **2D** switches to the overhead camera without moving the player. The game also uses that camera if WebGL 2 is unavailable. **Whole world** fits the continent on screen. Choose **Explore** to return to the same position.

Open **Journal** for the clock, road guide, atlas, story choices and optional courier quest. **New world** opens the story prompt. Try **Clockwork siege** for a dry mountain citadel with hostile machines. Keep the seed, landscape, map size and description to revisit a generated world.

**Wildlands** adds seeded ridges, terraces, meadows and groves before rivers and towns are placed. Select **Original terrain** to use the earlier generator. **Generate from seed** uses a preset selected by the seed and skips the description and local model. **Generate with local AI** uses your description. For the earlier large starter map use [original Alder Reach](http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/?legacy=1). Classic retains the original starter layout.

### Design a world with local AI

In **New world**, describe what you want to see, including directions if they matter. Try “A frozen north with pine forests and a volcanic south with black rock.” Enter a seed and choose **Generate with local AI**. Open the Journal to check the source, regions and any substitutions.

The local model chooses a design using terrain, materials, plants, weather appearance and building parts that Waylore can draw. A design can combine two main landscapes. For example, a request for lava rivers can give the water a red tint. It still behaves like water. The model does not create arbitrary new 3D objects.

If the model cannot supply a design, choose **Retry AI** or **Generate with offline rules**. Both keep the description and seed. Offline rules interpret fewer details. A previously generated design may load from the local model cache.

The browser stores the last world's blueprint so the campaign and new frontier areas can use it after a reload without another model call. Earlier worlds retain their original generation rules. Keep the description, seed, map size and landscape setting if you want to recreate a world. The country map download alone does not include the full playable world.

## Play your world’s quests

Press **L**, tap **Quests** under your health, or open **Journal → World quests**. The book pauses the game. Each world has four linked entries.

1. **World story** introduces a local character. Follow a lead, investigate the evidence and choose a response. Your choice sets the next destination, the ending and the keepsake you earn.
2. **Local mystery** can be played at any time. Follow a missing apprentice, identify a forgery, aim a sun mirror or answer a coded signal. Read the clue again in **Travel notes**. A wrong answer gives a hint and lets you try again.
3. **Aftermath** opens when you finish the world story. Help the community build a camp at the site of your decision. Reopen the completed entry and choose **Travel to camp** to return from anywhere in Explore.
4. **Finale** unlocks when you’ve built the camp and solved the mystery. Fit the two keepsakes to the seal, choose whose advice to hear and bring them back to camp. Decide whether to accept the relic’s price. Your camp keeps a blue ward flame or a brass warning bell. The bargain affects the story and the camp. Weather and combat still follow their usual rules.

Choose **Track from Wild landing** to leave the campaign. Follow the gold trail, check **M** for a route, or select **Walk trail**. Walking stops when you move manually or a creature closes in. Press **E** or tap the gold action at the marker. Tracking a pin or arch replaces the route. Open **L** to pick up a quest again. **T** returns you to the campaign.

The local model can supply a character, guild, relic, proverb, mystery type and the terms of a magical bargain from your description. Naming a character by trade can shape the main plot. Try “a cartographer named Neve” or “a bellmaker named Tor” in two worlds with the same terrain. Waylore builds playable stories around these details, the local landscape and the world’s towns. Presets, older saves and worlds without model lore use seeded regional details. Story patterns can recur across worlds. The cast, decisions and keepsakes stay in this browser with that world. A map download or simulation export does not include them.

### Try the four filmed worlds

[Watch Four Worlds, Four Choices](docs/media/Waylore-Worlds-and-Stories.mp4) (1 min 41 sec). The film shows one possible outcome for each story. It was recorded at 1080p with [High graphics and FXAA](#adjust-the-3d-view). The edit shortens world generation and travel.

In **New world**, choose **Wildlands**, set the seed, paste a description below and select **Generate with local AI**. Press **L** in Explore to open your quest journal. Waylore can reuse a local AI design from its cache. A fresh model run can change names, scenery and story details.

| Time | World | Seed | Description |
| --- | --- | --- | --- |
| 0:09.6 | Frozen Empire | 31821 | A frozen empire with snowy mountains, glaciers, pine forests and ancient stone fortresses with steep roofs. |
| 0:31.2 | Copper Reach | 628471 | A quiet desert country of golden dunes, flat sandstone houses and green oases called Copper Reach. A cartographer named Neve and the Brass Swifts guard the Amber Compass. A mapmaker is accused of forgery. |
| 0:52.8 | Crystal Haven | 31821 | A crystal wonderland with glowing turquoise crystal formations, spires, violet rivers and magical forests. |
| 1:14.4 | Tropical Archipelago | 31821 | A tropical archipelago of small islands, palms, clear turquoise water, thatched roofs and sandy beaches. |

## Explore the endless frontier

Press **T** to set out from a wilderness landing or resume your last expedition. Press **T** again to return to your campaign position. To set out directly from the campaign, press **G**. You can swim across deep water and walk past the charted coast. Both the 3D and overhead views follow you into new terrain.

The world generates **128 × 128 tile chunks** as you travel. Each tile spans five metres. The number beside **Chunk** identifies the area you are in. Negative coordinates are west or north of the campaign origin. Revisiting the same coordinates in the same world restores the landscape, settlements and monster dens.

- Choose **Journal → Visit a keep** to stand on the road into a fortified frontier village. The camera starts facing the gate and towers. Turn down a side street for a closer look at the houses.
- Choose **Journal → Visit a shore** to find a bank overlooking water. Cross the water to see your wake, ripples and the opposite bank reflected in the surface.
- Choose **Journal → Forest clearing** to walk between trees. Look toward the light at dawn to see the glow through the leaves. The shore and clearing are places in the current seed, so you can also reach them on foot.
- Choose **Journal → High pass** for a view of steep rock faces and mountain ridges.
- Choose **Journal → Wild landing** to return to the first wilderness landing. The compass points to a nearby village when one is in range.
- Press **P → Creatures** to inspect all six species. Select one and use **Rotate** to see its attack from different angles. The list below the gallery shows nearby enemies.

Frontier villages and keeps are outdoor landmarks. The rain seal story, enterable castle and vault, shrines, weather simulation and road planner belong to the campaign. **Whole world** and **God mode** show that continent. Your campaign and frontier positions are saved separately in this browser. Combat rewards travel with you.

### Frontier map and The Bell Road

Press **M** or tap the small map while on the frontier. The open map pauses movement, combat and the world clock. North is up. The red arrow shows the direction of the camera in 3D and your heading overhead. The white line traces your recent walk and resets when you change landings.

- Choose a place from **Nearby** and select **Track**. The gold diamond marks your destination. Follow the dotted trail around houses and trees. The trail updates as you move and can cross water. Distances are measured straight to the destination. You still steer and fight.
- Choose **Story → Track next arch** to begin **The Bell Road**. Look for a stone arch with a bronze bell. If sound is on, listen for two strokes as you approach. Press **E** or tap **Read stone** when the prompt appears. Each of five different arches reveals a page. If the map has no lead deep inside the campaign, use **Journal → Wild landing**.
- Read all five pages to unlock the blue and gold **tidecloak**. Switch cloaks in **Story**. This changes your appearance in both the campaign and the frontier, with no effect on combat.
- Choose **Pin here** or tap open ground on the map to name a spot. With a keyboard, focus the map, move the pin with the arrow keys and press **Enter** to name it. **Saved** lists up to twelve pins, visited villages and keeps, and the arches you’ve read. Select a pin to rename, track or remove it.

Pins, discoveries, tracking and cloak choice are saved separately for each world in this browser. **Done**, **M** or **Esc** returns to play.

## Adjust the 3D view

Open **Journal → 3D graphics** to change quality while playing. Press **V** to hide the controls for a clear view. **V** or **Esc** brings them back.

On supported devices, **Journal → Extra edge smoothing** softens jagged outlines on roofs, trees and armour. **Auto** applies FXAA when the game is rendering at High, including in Adaptive mode. Choose **FXAA** to smooth Balanced too, or **Off** for sharper fine detail without changing the lighting. Fast and very small views skip this effect. The browser remembers both graphics settings across worlds.

For a still picture, press **K** in 3D or choose **Journal → Photo mode**. Time and combat pause. Drag or use the arrow keys to frame the view, and zoom with the wheel or **−** and **+**. Use **View** to widen or narrow the field of view. Toggle **Knight** for a landscape, turn on **Grid** for alignment or use **Reset** to return to your starting angle. **Save PNG** downloads the rendered scene at the current graphics resolution without the grid, controls or labels. **Done**, **K** or **Esc** restores the gameplay camera and resumes play.

- **Adaptive** starts at Balanced and aims for 30 fps. It lowers scene resolution or detail during sustained slowdowns and raises them again when there’s room. Menus and text stay sharp. Try this if looking around feels choppy.
- **High** uses finer ground relief, denser grass, reflected scenery and the most detailed lighting. On supported devices, bright surfaces give off a soft glow and subtle dithering reduces colour bands in skies and fog. This is the desktop default.
- **Balanced** lowers reflection and lighting resolution and reduces the number of grass blades and particles. This is the default on touch devices.
- **Fast** reduces resolution and foliage, keeps moving water and soft shadows, and skips the extra reflection and lighting passes.

The extra lighting pass adds contact shadows, sunlight through haze and one diffuse bounce from surfaces visible on screen. It needs a compatible WebGL 2 device and a supported canvas size. Water reflects the scene at sea level. Shallow floodwater on higher ground uses a wet surface shader. Small ground details are visual and leave movement, collision and saved elevations unchanged.

**Journal → Motion** follows your device preference by default. **Full motion** eases the camera ahead as you move and gives hits a brief pause and camera nudge. **Reduced motion** turns off those effects and makes camera turns and zoom changes immediate. The game remembers your choice.

## Powers and creatures

Press **P** to pause and inspect nearby creatures. Choose one or two powers. Choosing a third replaces the oldest and selecting an equipped power removes it if another remains.

- **Space** swings a **Sweep** through nearby enemies in a forward arc of 1.5 tiles. With a more distant enemy in range the same button changes to **Cast**. With no target you can practice a sweep in the direction you face.
- **F** triggers **Slam**. A shockwave spreads out three tiles and stuns creatures it hits. Magic increases its reach to four tiles. Machines shorten its recovery, Aura grants protection, Alchemy drains health and Summoning adds a second pulse.
- **Shift** dodges about two tiles in your movement direction. With no movement key held, you dodge forward. Watch the arrow beside you and the bar above your actions. When a dodge can cover the incoming strike, the arrow turns gold, a second notch appears and **Dodge now!** lights up. **Move clear!** means you’ll recover too late to dodge. Protection lasts 0.36 seconds. Terrain still blocks you and disasters can still hurt you.

You can press your next combat action up to **150 milliseconds early**. A highlight marks the queued action. Your last valid press wins. A queued dodge keeps the direction you chose, while an attack checks range and cover again when it starts. Opening the powers guide clears the queue.

In 3D, use the wheel or − and + to change your distance from the knight. Drag to aim the camera. Q and R return to a compass heading. A gold diamond beneath the compass marks a village or tracked destination. If it’s off the strip, follow the gold chevron left or right until the diamond lines up with the centre needle. Press **V** for a clear view, then **V** or **Esc** to restore the controls. Time and combat continue while the interface is hidden. When you pass under the keep, the roof cuts away to show the courtyard. Press **E** at the marked entrance to explore the interior.

| Discipline | Effect | Strong against |
| --- | --- | --- |
| Magic | Longer range and higher damage | Machines |
| Aura | A short protective ward after casting | Summoning |
| Machines | Faster recovery between casts | Aura |
| Alchemy | Restore health by draining an enemy | Magic |
| Summoning | A companion follows up a successful cast | Alchemy |

For example, Magic and Alchemy let you drain health from a distance. Monsters use the same matchups. The Ash Hound chases on foot, the Rime Hart spots you from farther away, and the Iron Tusker has heavy armour. The Mire Drake has long jaws, the Gravewing strikes quickly, and the Hollow Maul has a powerful close attack. Shrine Wardens are crowned variants. Winning restores health and earns shards that strengthen your attacks. Losing costs up to one shard and gives you a short recovery period. Health, powers, shards and enemy wounds are saved locally per world. Patrols and short-lived effects restart when you reload.

## Fusion arts

Press **P** and choose **Fusion arts** to equip both powers of a technique. In **Creatures**, select a nearby enemy to see which attacks it resists and which hit harder. Close the guide with **P** or **Esc**. Press **X** at full charge or tap the art beside Dodge. Offensive arts target the closest visible foe in range. A missed opportunity costs no charge.

New characters and older saves start fully charged. Recharge by landing a normal attack (+20%), hitting with Slam (+30%) or timing a dodge to avoid a strike (+25%). Every art shares one meter that saves with the world.

| Pair | Art | Effect |
| --- | --- | --- |
| Magic + Aura | Eclipse | Break a ward and gain protection |
| Magic + Machines | Storm Arc | Chain lightning through up to four enemies |
| Magic + Alchemy | Venom Bloom | Drain a cluster of enemies |
| Magic + Summoning | Starfall | Stun one enemy with a falling comet |
| Aura + Machines | Iron Bastion | Refresh cooldowns and gain an eight-second ward |
| Aura + Alchemy | Wellspring | Recover up to 35 HP and gain a ward |
| Aura + Summoning | Spirit Choir | Stun up to six enemies and gain a ward |
| Machines + Alchemy | Crucible | Drain a foe for double damage at half HP or less |
| Machines + Summoning | Brass Swarm | Divide three drone strikes between nearby foes |
| Alchemy + Summoning | Thorn Grove | Bind and drain up to three enemies |

Use the **speaker** in the top bar to enable wind, rain, birds and combat sounds. Listen for the dodge cue and a separate chime when you avoid a strike. In 3D, footsteps change between grass, paths and water. Sound starts muted and pauses while the guide is open.

## Shrine expeditions

Press **H** to pause and open the shrine guide. Choose **Track** for a colored trail and a beacon. **Walk trail** follows the path until a creature gives chase. Use WASD to take over. The trail updates as floods and disasters change the route. Tracking a shrine pauses courier guidance and leaves your quest progress intact.

Look for a crowned Warden near each shrine. Defeat it for four shards, then stand beside the altar and press **E** to claim the blessing. Red seals mark guarded shrines, gold marks a ready altar and green marks a claimed shrine. Blessings stack and stay active in this world when you change powers. Small islands may have fewer than five suitable sites.

| Shrine | Discipline | Permanent blessing |
| --- | --- | --- |
| The Pale Orrery | Magic | Cast one tile farther |
| Cairn of Noon | Aura | Take 20% less damage from creatures |
| The Brass Vigil | Machines | Shorten dodge cooldown by 25% |
| The Verdant Still | Alchemy | Restore 3 extra HP per kill |
| Grove of Echoes | Summoning | Deal 8 extra damage with Slam |

## A changing world

The **World clock** runs automatically: one simulated hour per eight visible seconds **(default)**, or one per three seconds in Fast mode **(default)**. These rates need calibration. Choose Paused to stop automatic turns. Hidden tabs, open shops, saves, and generation pause the automatic clock without a catch-up burst. Walking still advances time through the existing travel rules.

Weather is entirely simulated: seeded moving fronts produce changing rain, snow, temperature and occasional heavy rain. No real-world weather service or location access is used. Clouds use an irregular world-anchored field; storm rain, restrained lightning, tree movement, day/night shading and moving water highlights animate locally. Flood overlays blend between physical simulation turns; these visual transitions do not change stored water or safety thresholds. The river valley fades along the river course instead of cutting a circular bowl around the crossing.

Ollama's `lfm3-vl:latest` chooses terrain settings, street style, the dominant monster discipline, threat level and an initial hazard preference. The starter uses a preset. New worlds use a story-based fallback if Ollama is unavailable. The journal shows the source and applied settings.

The **Local AI director** requests a forecast ahead of each 16-hour cycle. It considers the story, rain seal, flooded roads, previous incident and earned shards. A forecast can steer three hours of weather and suggest a hazard. The simulation checks the actual terrain and moisture, so wet ground can prevent a fire. If the model is offline or late, the simulation continues on its own. Switch the director off in the journal to rely on the seasonal simulation. The advance buttons in God mode apply the selected weather experiment.

Choose **Inspect** on a warning to see its location. Orange ground marks an approaching disaster. Move away before a wildfire or landslide strikes. Active danger can hurt you and close roads. Fires dry the soil and landslides move topsoil downhill. The scar remains visible during recovery. Use **Explore** to return from inspection.

**Campaign size** changes the dimensions of the mapped continent. Both sizes have an endless frontier. Large (918 × 612 tiles) is the default. Choose Classic (612 × 408 tiles) to resume an older save. The two sizes keep separate weather, travel and story progress. Bookmark the URL to return to your chosen size.

On touch screens, slide between movement arrows to steer without lifting your finger. Use a second finger to attack or dodge. The numbers on Slam and Dodge show seconds left before reuse. Trees fade when they obscure the character. Buildings, steep ground and deep water block movement in the campaign.

Open **Settlement atlas** to search all cities and towns, including those without a road. Select a name for a close look at that place, or choose **World tour** to visit each settlement in population order. The camera moves independently of the player. Use the arrows to change stops, pause to look around, or press Escape to end the tour.

**Save CSV** exports the filtered atlas. Population estimates come from Azgaar's urban population scale. The game labels capitals as cities and other settlements as towns. The atlas counts each generated roadside building tile and resident marker once, even if floodwater temporarily hides a character. The keep and vault are separate landmarks. Farm counts describe plots. People per roof measures map compression, and a blank ratio means no roof tiles were generated. See the [Classic starter world census](docs/Alder-Reach-31821.csv).

Walking saves at the end of each travel hour and when you stop. The simulation uses a background worker when available. Open the [performance display](http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/?performance=1) to see frame rate, p95 frame time and the longest frame over each two-second sample. A p95 of 33 ms means 95% of frames took 33 ms or less. The display also shows the weather thread and either the current 3D detail and resolution or the overhead zoom level.

Use **Visit … valley** or **Explore a biome** to inspect another location in God mode. The character stays where you left them. Small streams are shallow and narrow. Wider channels leave room for the existing road to cross on a bridge.

**God mode** opens a free camera. Drag or use WASD to pan across land and water, scroll to zoom, and choose **Fit world** for the whole map. **Drainage** shows runoff and highlights the downstream route beneath the pointer. The readout gives elevation, contributing upstream tiles, and relative runoff. Return to **Explore** to resume at your character.

Explorer rivers collect rainfall across the finer terrain grid and merge downstream toward standing water or the map edge. Their sources require sufficient contributing land and rainfall, and their widths increase with runoff. Depressions display their spill elevation so the channels follow the drainage surface. Runoff and elevation are generator values from a steady-rainfall model. The Azgaar map retains its original country-scale rivers.

The explorer starts beside an existing road near a settlement. Named city and town markers appear in the world and minimap, with small roadside building footprints, outlined roads and bridge planks. These footprints are a world-scale representation of the native settlements.

With the courier quest off, choose a destination in **Road guide**. After landmarks, the menu lists reachable towns by road distance. Look for the gold ring on **Whole world**, then switch to **Explore** to follow the dotted line. A × marks the first flooded tile on the usual route. If another road is open, the guide shows the detour and its extra distance. Step back onto a road if you wander off. Choose **No destination** to clear the guide. The quest temporarily takes over the guide and restores your selection when switched off.

## The rain seal

On worlds with a connected pair of towns, the castle and dungeon share a trade road. The cart travels on its own each hour and waits at floodwater. Look for cultivated fields on flat ground near town roads. Their furrows change colour with soil moisture.

1. Leave the courier quest off. Choose **Find dungeon** to mark the route. Walk yourself or press **Walk route**. Movement keys interrupt the walk. The guide recalculates as conditions change and stops you if the road closes.
2. At the entrance press **E** or **Enter dungeon**. Walk with WASD or arrows, or click or tap a floor tile. Walk to gold deposits to mine up to three stones. Approach the blue seal to choose its fate. Leave with **Esc**. The world clock pauses inside buildings and while the story map is open.
3. On a road, press **B** or **Raise road** to place one stone underfoot. Use the same control on that block to reclaim it. Each block adds 45 cm of flood clearance to its tile. Deep water can still close it.
4. Press **J** in Explore or open **Journal → Story map**. Gold marks your path. Select any scene to read its consequences without committing. Break the seal in the dungeon, or carry it to the castle and walk to the red throne. The raised causeway requires all three stones in your pack.

| Ending | Lasting effect |
| --- | --- |
| The broken sky | Seasonal precipitation increases by 80% within 42 tiles of the dungeon. |
| The dry crown | Seasonal precipitation decreases by 60% within 42 tiles of the castle. |
| The common road | The entire trade road gains 45 cm of flood clearance. |

These are provisional game defaults. The weather effects apply to future seasonal rain and snow. The dry spell and storm experiments retain their original settings. The ending stays with your saved world. Keep exploring after the ending or use a different seed to try another branch.

## Weather and the courier

**Weather & water** advances the living world in one-hour turns. Choose seasonal weather, a dry spell experiment, or an upstream storm experiment, then advance one or six hours. Temperature and moving weather fronts produce rain or snow. Water infiltrates soil, recharges local groundwater, evaporates, and flows over the original basin floors. Ponds store water until the water surface reaches their rim. Surface flow transports a small amount of topsoil into sediment deposits. **Inspect floodwater** visits a road whose measured water depth makes travel unsafe. Storms can flood roads while a higher bridge stays passable.

**Your journey** puts the medicine parcel in your character's satchel. Start at the marked apothecary, press **E** or **Enter shop**, and collect the medicine at the counter. Walk to the healer in the destination town and hand it over. An on-time delivery earns more coins and a river report to bring home. A late delivery changes the healer's dialogue, reduces payment, and produces an urgent resupply request for the return trip. Hand the message back to the apothecary to finish the round trip. The journal uses deterministic text grounded in your actions and the simulated world.

Follow the gold road guide or use **Show safe road** to check for a route around current floodwater. Walking advances the world by one hour per twelve crossed tiles **(default)**. **Rest 1 hour** advances time while you stay in place. The highlighted character marked **YOU** is the player. The map interaction button supports touch screens. Shops open a small interior view with dialogue and a handover action.

Weather overrides, biome jumps, flood inspection, and the full audit export are available in **God mode**. Ordinary exploration uses seasonal weather. Saved worlds from before the player quest keep their water and clock state and receive a new pickup objective. The novel files are authored through the existing novel tools.

Weather, water stores, soil, courier progress, and the event journal auto-save together in this browser's IndexedDB, keyed to the generated terrain. Reloading resumes the saved turn. **Export simulation & audit** downloads the snapshot, generation fingerprint, provisional parameters, commands, conservation records, and chained hashes. **Save .map** exports Azgaar's country map. Keep the simulation export for weather and story records. Storage failures and conflicting saves from another tab are reported in the weather panel.

This is a simplified game simulation. Elevation-to-metres conversion, hourly travel, weather intensity, storage capacities, infiltration, erosion, and flood safety limits are **(default)** values that need calibration. Groundwater uses local storage and slow spring release. Deposited sediment and topsoil loss affect soil storage, while the base terrain geometry stays fixed. The model forecasts its own synthetic weather.

Use **Azgaar map** to inspect the same world and **Save .map** to download an editable Azgaar file. The browser reopens the last generated world from its saved seed and settings. Generation audits are in `runs/fmg_generation/`.

**The Blackmarsh** story atlas is available at `http://127.0.0.1:8127/Fantasy-Map-Generator/merged/index.html`.

This launcher uses the existing project Python environment and vendored FMG dependencies. The server listens on this computer’s loopback address.
