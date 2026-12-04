# Play Waylore

> Player guide. For setup, local URLs and videos see [README.md](README.md).

On this Windows workstation, double-click **Play Waylore.cmd**. It opens the world builder in your browser. If the launcher started the server, leave its window open while playing.

The app now starts on **Whole world**. Choose **Explore** or **On foot** to return to the character, or use **God mode** to pan and zoom. Exploration is the default focus; the optional courier side quest is off until enabled.

The **World clock** runs automatically: one simulated hour per eight visible seconds **(default)**, or one per three seconds in Fast mode **(default)**. These rates need calibration. Choose Paused to stop automatic turns. Hidden tabs, open shops, saves, and generation pause the automatic clock without a catch-up burst. Walking still advances time through the existing travel rules.

Weather is entirely simulated: seeded moving fronts produce changing rain, snow, temperature and occasional heavy rain. No real-world weather service or location access is used. Clouds use an irregular world-anchored field; storm rain, restrained lightning, tree movement, day/night shading and moving water highlights animate locally. Flood overlays blend between physical simulation turns; these visual transitions do not change stored water or safety thresholds. The river valley fades along the river course instead of cutting a circular bowl around the crossing.

Describe a landscape, choose a seed, and select **Generate with local AI**. Ollama's `lfm3-vl:latest` supplies bounded terrain settings. Azgaar generates the heightmap, water, biomes, and routes. The app opens a starter world while Ollama is offline.

Use **Explore** to walk through the top-down 2D terrain with WASD or the arrow keys. Touch screens have movement buttons. **−** and **+** adjust the zoom, and **Back to start** returns you to your spawn.

Use **Visit … valley** to start on one bank of a river at an existing Azgaar road crossing. Follow the road to the opposite bank. Small streams are shallow and narrow. Wider channels leave room for the existing road to cross on a bridge.

**God mode** opens a free camera. Drag or use WASD to pan across land and water, scroll to zoom, and choose **Fit world** for the whole map. **Drainage** shows runoff and highlights the downstream route beneath the pointer. The readout gives elevation, contributing upstream tiles, and relative runoff. Return to **Explore** to resume at your character.

Explorer rivers collect rainfall across the finer terrain grid and merge downstream toward standing water or the map edge. Their sources require sufficient contributing land and rainfall, and their widths increase with runoff. Depressions display their spill elevation so the channels follow the drainage surface. Runoff and elevation are generator values from a steady-rainfall model. The Azgaar map retains its original country-scale rivers.

The explorer starts beside an existing road near a settlement. Named city and town markers appear in the world and minimap, with small roadside building footprints, outlined roads and bridge planks. These footprints are a world-scale representation of the native settlements.

**Weather & water** advances the living world in one-hour turns. Choose seasonal weather, a dry spell experiment, or an upstream storm experiment, then advance one or six hours. Temperature and moving weather fronts produce rain or snow. Water infiltrates soil, recharges local groundwater, evaporates, and flows over the original basin floors. Ponds store water until the water surface reaches their rim. Surface flow transports a small amount of topsoil into sediment deposits. **Inspect floodwater** visits a road whose measured water depth makes travel unsafe. Storms can flood roads while a higher bridge stays passable.

**Your journey** puts the medicine parcel in your character's satchel. Start at the marked apothecary, press **E** or **Enter shop**, and collect the medicine at the counter. Walk to the healer in the destination town and hand it over. An on-time delivery earns more coins and a river report to bring home. A late delivery changes the healer's dialogue, reduces payment, and produces an urgent resupply request for the return trip. Hand the message back to the apothecary to finish the round trip. The journal uses deterministic text grounded in your actions and the simulated world.

Follow the gold road guide or use **Show safe road** to check for a route around current floodwater. Trees, buildings, steep ground, and water give obstruction messages. Walking advances the world by one hour per twelve crossed tiles **(default)**. **Rest 1 hour** advances time while you stay in place. The highlighted character marked **YOU** is the player. The map interaction button supports touch screens. Shops open a small interior view with dialogue and a handover action.

Weather overrides, biome jumps, flood inspection, and the full audit export are available in **God mode**. Ordinary exploration uses seasonal weather. Saved worlds from before the player quest keep their water and clock state and receive a new pickup objective. The novel files are authored through the existing novel tools.

Weather, water stores, soil, courier progress, and the event journal auto-save together in this browser's IndexedDB, keyed to the generated terrain. Reloading resumes the saved turn. **Export simulation & audit** downloads the snapshot, generation fingerprint, provisional parameters, commands, conservation records, and chained hashes. **Save .map** exports Azgaar's country map. Keep the simulation export for weather and story records. Storage failures and conflicting saves from another tab are reported in the weather panel.

This is a simplified game simulation. Elevation-to-metres conversion, hourly travel, weather intensity, storage capacities, infiltration, erosion, and flood safety limits are **(default)** values that need calibration. Groundwater uses local storage and slow spring release. Deposited sediment and topsoil loss affect soil storage, while the base terrain geometry stays fixed. The model forecasts its own synthetic weather.

Use **Azgaar map** to inspect the same world and **Save .map** to download an editable Azgaar file. The browser reopens the last generated world from its saved seed and settings. Generation audits are in `runs/fmg_generation/`.

**The Blackmarsh** story atlas is available at `http://127.0.0.1:8127/Fantasy-Map-Generator/merged/index.html`.

This launcher uses the existing project Python environment and vendored FMG dependencies. The server listens on this computer’s loopback address.
