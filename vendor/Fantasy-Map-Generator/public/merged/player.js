const $ = (id) => document.getElementById(id);
const canvas = $("mapCanvas");
const ctx = canvas.getContext("2d");

let bundle = null;
let atlas = null;
let crossingState = "open"; // "open" | "bridge_closed" | "blocked"
let activePreset = "whole_road";
let activeStepIdx = 0;
let hoveredBend = null;
let animId = null;

// Single continuous camera over FMG world coordinates (x, y)
// scale = CSS pixels per FMG map unit
const cam = { x: 7751, y: 2445, scale: 8.0 };
const MIN_SCALE = 0.14;
const MAX_SCALE = 900.0;

let width = 800;
let height = 600;
let dpr = 1;

function resizeCanvas() {
  const rect = $("mapViewport").getBoundingClientRect();
  width = Math.max(1, Math.round(rect.width));
  height = Math.max(1, Math.round(rect.height));
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  draw();
}

function worldToScreen(wx, wy) {
  return [width / 2 + (wx - cam.x) * cam.scale, height / 2 + (wy - cam.y) * cam.scale];
}

function screenToWorld(sx, sy) {
  return [cam.x + (sx - width / 2) / cam.scale, cam.y + (sy - height / 2) / cam.scale];
}

function lodLabel(scale) {
  if (scale < 3) return "World atlas";
  if (scale < 18) return "Countryside road";
  if (scale < 65) return "Crossings & gates";
  if (scale < 220) return "Town streets";
  return "Houses & lanes";
}

function presetToScale(span) {
  const ref = Math.min(width, height * 1.15);
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, ref / span));
}

function flyTo(tx, ty, targetScale, durationMs = 460) {
  if (animId) cancelAnimationFrame(animId);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || durationMs <= 0;
  const sx = cam.x, sy = cam.y, ss = cam.scale;
  const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale));
  if (reduced) {
    cam.x = tx;
    cam.y = ty;
    cam.scale = clampedScale;
    draw();
    return;
  }
  const t0 = performance.now();
  function tick(now) {
    const u = Math.min(1, (now - t0) / durationMs);
    const ease = 1 - Math.pow(1 - u, 3);
    cam.x = sx + (tx - sx) * ease;
    cam.y = sy + (ty - sy) * ease;
    // Exponential zoom interpolation keeps screen motion steady across 500x ranges
    cam.scale = ss * Math.pow(clampedScale / ss, ease);
    draw();
    if (u < 1) animId = requestAnimationFrame(tick);
    else animId = null;
  }
  animId = requestAnimationFrame(tick);
}

function selectPreset(key, immediate = false) {
  if (!bundle?.presets?.[key]) return;
  activePreset = key;
  for (const btn of document.querySelectorAll("nav [data-preset]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === key));
  }
  const p = bundle.presets[key];
  $("label").textContent = p.label + (key === "whole_road" ? " · Ashford ↔ Fenstead" : "");
  $("where").textContent = "Anchored view";
  flyTo(p.x, p.y, presetToScale(p.span), immediate ? 0 : 480);
  if (matchMedia("(max-width: 760px)").matches) toggleJournal(false);
}

function toggleJournal(open) {
  document.body.classList.toggle("journal-open", open);
  $("journalToggle").setAttribute("aria-expanded", String(open));
}
$("journalToggle").onclick = () => toggleJournal(!document.body.classList.contains("journal-open"));

function buildSteps() {
  const ash = bundle.towns.ashford;
  const fen = bundle.towns.fenstead;
  const route = bundle.routes[crossingState];
  const crossingPoint =
    crossingState === "open"
      ? bundle.corridor.bridge_xy
      : crossingState === "bridge_closed"
        ? bundle.corridor.ford_xy
        : route.blocked_at;

  const steps = [
    { id: "ash_house", title: "Lira's House (Ashford)", sub: "Starting lane inside Ashford", x: ash.house.centroid[0], y: ash.house.centroid[1], span: 1.6 },
    { id: "ash_gate", title: "Ashford West Gate", sub: "Main street joins the country road", x: ash.gate[0], y: ash.gate[1], span: 4.5 },
    {
      id: "crossing",
      title: crossingState === "open" ? "Old Stone Bridge" : crossingState === "bridge_closed" ? "Wetheas North Ford" : "Blocked Bridgehead",
      sub: crossingState === "open" ? "Firm crossing over Almarennead" : crossingState === "bridge_closed" ? "Alternate ford north of marsh" : "Bridge closed · ford flooded",
      x: crossingPoint[0],
      y: crossingPoint[1],
      span: 24.0,
    },
  ];
  if (route.reachable) {
    steps.push(
      { id: "fen_gate", title: "Fenstead East Gate", sub: "Country road enters Fenstead", x: fen.gate[0], y: fen.gate[1], span: 4.5 },
      { id: "fen_house", title: "Elder's Cottage (Fenstead)", sub: "Arrival along village lane", x: fen.house.centroid[0], y: fen.house.centroid[1], span: 2.2 },
    );
  }
  return steps;
}

function renderJournal() {
  const route = bundle.routes[crossingState];
  const questEl = $("quest");
  questEl.dataset.state = crossingState;
  $("questState").textContent =
    crossingState === "open"
      ? "Direct route · Bridge open"
      : crossingState === "bridge_closed"
        ? "Rerouted · Bridge closed"
        : "Journey blocked";
  $("objective").textContent = route.summary;

  for (const btn of document.querySelectorAll("[data-crossing]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.crossing === crossingState));
  }

  const legend = $("routeLegend");
  legend.dataset.state = crossingState;
  legend.textContent =
    crossingState === "open"
      ? "Quest road · Old Stone Bridge"
      : crossingState === "bridge_closed"
        ? "Detour · Wetheas North Ford (bridge closed)"
        : "Blocked · Old Stone Bridge & flooded ford";

  const steps = buildSteps();
  if (activeStepIdx >= steps.length) activeStepIdx = steps.length - 1;
  $("progress").textContent = `${activeStepIdx + 1} / ${steps.length}`;
  const trail = $("trail");
  trail.replaceChildren();
  steps.forEach((step, idx) => {
    const row = document.createElement("button");
    row.className = "stop";
    row.dataset.step = step.id;
    row.setAttribute("aria-current", String(idx === activeStepIdx));
    row.innerHTML = '<span class="seal"></span><span><b></b><small></small></span><span class="arrow">→</span>';
    row.querySelector(".seal").textContent = idx < activeStepIdx ? "✓" : String(idx + 1);
    row.querySelector("b").textContent = step.title;
    row.querySelector("small").textContent = step.sub;
    row.onclick = () => goToStep(idx);
    trail.append(row);
  });

  const bendsList = $("bendsList");
  bendsList.replaceChildren();
  for (const bend of route.bends || []) {
    const card = document.createElement("button");
    card.className = "bend-card";
    card.innerHTML = "<strong></strong><span></span>";
    card.querySelector("strong").textContent = bend.title;
    card.querySelector("span").textContent = bend.reason;
    card.onclick = () => {
      hoveredBend = bend;
      flyTo(bend.xy[0], bend.xy[1], presetToScale(18.0));
      $("label").textContent = bend.title;
      $("where").textContent = "Road reason";
      if (matchMedia("(max-width: 760px)").matches) toggleJournal(false);
    };
    bendsList.append(card);
  }

  $("nextStep").disabled = false;
  $("nextStep").textContent = activeStepIdx + 1 < steps.length ? "Next step →" : "Whole road ⌖";
}

function goToStep(idx) {
  const steps = buildSteps();
  activeStepIdx = Math.max(0, Math.min(steps.length - 1, idx));
  const step = steps[activeStepIdx];
  $("label").textContent = step.title;
  $("where").textContent = `Step ${activeStepIdx + 1} of ${steps.length}`;
  for (const btn of document.querySelectorAll("nav [data-preset]")) {
    btn.setAttribute("aria-pressed", "false");
  }
  flyTo(step.x, step.y, presetToScale(step.span));
  renderJournal();
  if (matchMedia("(max-width: 760px)").matches) toggleJournal(false);
}

function setCrossingState(next) {
  if (!["open", "bridge_closed", "blocked"].includes(next)) return;
  crossingState = next;
  hoveredBend = null;
  renderJournal();
  draw();
}

function drawPolygon(ring) {
  if (!ring || ring.length < 3) return;
  ctx.moveTo(ring[0][0], ring[0][1]);
  for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i][0], ring[i][1]);
  ctx.closePath();
}

function drawPolyline(pts) {
  if (!pts || pts.length < 2) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}

function drawTown(town, scale) {
  // Viewport bounds in world coords for fast building culling
  const [vx0, vy0] = screenToWorld(-40, -40);
  const [vx1, vy1] = screenToWorld(width + 40, height + 40);

  // Fields & greens (visible at medium+ scale)
  if (scale >= 8) {
    if (town.fields?.length) {
      ctx.fillStyle = "rgba(182, 198, 148, 0.45)";
      ctx.strokeStyle = "rgba(125, 144, 96, 0.5)";
      ctx.lineWidth = 0.7 / scale;
      ctx.beginPath();
      for (const f of town.fields) drawPolygon(f);
      ctx.fill();
      ctx.stroke();
    }
    if (town.greens?.length) {
      ctx.fillStyle = "rgba(155, 186, 134, 0.55)";
      ctx.beginPath();
      for (const g of town.greens) drawPolygon(g);
      ctx.fill();
    }
    if (town.squares?.length) {
      ctx.fillStyle = "#e6dfd0";
      ctx.strokeStyle = "#8a8576";
      ctx.lineWidth = 0.8 / scale;
      ctx.beginPath();
      for (const sq of town.squares) drawPolygon(sq);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Local river / planks inside village
  if (scale >= 12 && town.local_rivers?.length) {
    ctx.strokeStyle = "#5c8ca6";
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1.5 / scale, 0.08);
    ctx.beginPath();
    for (const r of town.local_rivers) drawPolyline(r);
    ctx.stroke();
  }
  if (scale >= 25 && town.planks?.length) {
    ctx.strokeStyle = "#6e4d29";
    ctx.lineWidth = Math.max(2.0 / scale, 0.04);
    ctx.beginPath();
    for (const pl of town.planks) drawPolyline(pl);
    ctx.stroke();
  }

  // Town streets
  if (scale >= 6 && town.streets?.length) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const st of town.streets) {
      ctx.strokeStyle = "#d9cfb8";
      ctx.lineWidth = Math.max(st.width * 1.4, 2.2 / scale);
      ctx.beginPath();
      drawPolyline(st.points);
      ctx.stroke();
      ctx.strokeStyle = "#faf6ea";
      ctx.lineWidth = Math.max(st.width * 0.9, 1.2 / scale);
      ctx.beginPath();
      drawPolyline(st.points);
      ctx.stroke();
    }
  }

  // City walls
  if (scale >= 6 && town.walls?.length) {
    ctx.strokeStyle = "#484f4c";
    ctx.lineWidth = Math.max(2.2 / scale, 0.06);
    ctx.beginPath();
    for (const w of town.walls) drawPolygon(w);
    ctx.stroke();
  }

  // Buildings (culled to viewport; rendered at town/house zoom)
  if (scale >= 16 && town.buildings?.length) {
    ctx.fillStyle = "#d7d0c1";
    ctx.strokeStyle = "#4c5450";
    ctx.lineWidth = Math.max(0.65 / scale, 0.004);
    ctx.beginPath();
    for (const b of town.buildings) {
      const p0 = b[0];
      if (p0[0] < vx0 - 1 || p0[0] > vx1 + 1 || p0[1] < vy0 - 1 || p0[1] > vy1 + 1) continue;
      drawPolygon(b);
    }
    ctx.fill();
    if (scale >= 36) ctx.stroke();
  }

  // Highlighted anchor house + doorstep
  if (scale >= 18 && town.house?.polygon) {
    ctx.fillStyle = "#d9a441";
    ctx.strokeStyle = "#472c0c";
    ctx.lineWidth = 1.6 / scale;
    ctx.beginPath();
    drawPolygon(town.house.polygon);
    ctx.fill();
    ctx.stroke();

    // Door dot
    ctx.fillStyle = "#914924";
    ctx.beginPath();
    ctx.arc(town.house.door[0], town.house.door[1], Math.max(3.5 / scale, 0.015), 0, Math.PI * 2);
    ctx.fill();
  }

  // Gate marker
  if (scale >= 10 && town.gate) {
    ctx.fillStyle = "#27534b";
    ctx.strokeStyle = "#faf8f1";
    ctx.lineWidth = 1.5 / scale;
    ctx.beginPath();
    ctx.arc(town.gate[0], town.gate[1], Math.max(4.5 / scale, 0.04), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

let terrainCanvas = null;

function buildTerrainOverlay() {
  const t = bundle.corridor.terrain;
  const off = document.createElement("canvas");
  off.width = t.cols;
  off.height = t.rows;
  const octx = off.getContext("2d");
  const img = octx.createImageData(t.cols, t.rows);
  for (let r = 0; r < t.rows; r++) {
    for (let c = 0; c < t.cols; c++) {
      if (!t.land[r][c]) continue;
      const m = t.marsh[r][c];
      const f = t.forest[r][c];
      const h = t.height[r][c];
      let R = 0, G = 0, B = 0, A = 0;
      if (m > 0.25) {
        R = 112; G = 144; B = 126; A = Math.min(130, m * 135);
      } else if (h > 0.42) {
        R = 168; G = 148; B = 110; A = Math.min(135, (h - 0.34) * 165);
      } else if (f > 0.4) {
        R = 120; G = 152; B = 104; A = Math.min(100, f * 95);
      }
      const idx = (r * t.cols + c) * 4;
      img.data[idx] = R;
      img.data[idx + 1] = G;
      img.data[idx + 2] = B;
      img.data[idx + 3] = Math.round(A);
    }
  }
  octx.putImageData(img, 0, 0);
  terrainCanvas = off;
}

function drawCorridorTerrain(scale) {
  if (scale < 2.2 || !terrainCanvas) return;
  const t = bundle.corridor.terrain;
  const alpha = Math.min(1, (scale - 2.2) / 3.5);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    terrainCanvas,
    t.x0 - t.step * 0.5,
    t.y0 - t.step * 0.5,
    t.cols * t.step,
    t.rows * t.step,
  );
  ctx.restore();
}

function bridgeAnchor() {
  const openBend = bundle.routes.open?.bends?.find((b) => b.id === "fenstead_bridge");
  return openBend?.xy || bundle.corridor.bridge_xy;
}

function fordAnchor() {
  const fordBend = bundle.routes.bridge_closed?.bends?.find((b) => b.id === "wetheas_ford");
  return fordBend?.xy || bundle.corridor.ford_xy;
}

function drawCrossings(scale) {
  if (scale < 3) return;
  const bridge = bridgeAnchor();
  const ford = fordAnchor();

  // Old Stone Bridge
  ctx.save();
  ctx.translate(bridge[0], bridge[1]);
  const bw = Math.max(12 / scale, 1.8);
  const bh = Math.max(5.5 / scale, 0.85);
  if (crossingState === "open") {
    ctx.fillStyle = "#dfd5bf";
    ctx.strokeStyle = "#3f3322";
    ctx.lineWidth = Math.max(1.4 / scale, 0.14);
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
  } else {
    // Broken / missing stones
    ctx.strokeStyle = "#9e3722";
    ctx.lineWidth = Math.max(2.4 / scale, 0.28);
    ctx.beginPath();
    ctx.moveTo(-bw / 2, -bh / 2);
    ctx.lineTo(bw / 2, bh / 2);
    ctx.moveTo(bw / 2, -bh / 2);
    ctx.lineTo(-bw / 2, bh / 2);
    ctx.stroke();
  }
  ctx.restore();

  // Wetheas North Ford
  ctx.save();
  ctx.translate(ford[0], ford[1]);
  ctx.fillStyle = crossingState === "blocked" ? "#9e3722" : crossingState === "bridge_closed" ? "#d9a441" : "#c8d4ca";
  ctx.strokeStyle = "#2b423f";
  ctx.lineWidth = Math.max(1.2 / scale, 0.12);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(5.5 / scale, 0.9), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function updateScaleBar() {
  // Choose a round world-distance bar ~90px wide
  const targetPx = 84;
  const units = targetPx / cam.scale;
  // Approximate regional display scale: 1 FMG unit ~ 125 m locally
  const meters = units * 125;
  const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000];
  const niceM = steps.reduce((a, b) => (Math.abs(b - meters) < Math.abs(a - meters) ? b : a));
  const barPx = Math.max(28, Math.min(130, (niceM / 125) * cam.scale));
  $("scaleLine").style.width = barPx.toFixed(0) + "px";
  $("scaleText").textContent = niceM >= 1000 ? `${niceM / 1000} km` : `${niceM} m`;
  $("zoom").textContent = `${cam.scale.toFixed(cam.scale >= 10 ? 0 : 1)}× · ${lodLabel(cam.scale)}`;
  $("lodTag").textContent = lodLabel(cam.scale);
  $("coords").textContent = `${cam.x.toFixed(1)}, ${cam.y.toFixed(1)}`;
}

function draw() {
  if (!bundle) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Ocean background
  ctx.fillStyle = "#b8cad6";
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);

  // 1. FMG land polygons
  ctx.fillStyle = "#f2ede0";
  ctx.strokeStyle = "#486068";
  ctx.lineWidth = Math.max(1.1 / cam.scale, 0.08);
  ctx.beginPath();
  for (const poly of bundle.world.landPolygons) drawPolygon(poly.points);
  ctx.fill();
  ctx.stroke();

  // 2. Corridor high-res terrain & marsh/woodland shading
  drawCorridorTerrain(cam.scale);

  // 3. FMG world routes (subtle parchment tracks; fades gently at street scale)
  ctx.strokeStyle = cam.scale > 40 ? "rgba(155, 118, 72, 0.25)" : "rgba(155, 118, 72, 0.55)";
  ctx.lineWidth = Math.max(1.2 / cam.scale, 0.22);
  ctx.setLineDash([Math.max(4 / cam.scale, 0.5), Math.max(3 / cam.scale, 0.4)]);
  ctx.beginPath();
  for (const r of bundle.world.worldRoutes) {
    if (r.group === "searoutes") continue;
    drawPolyline(r.points);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // 4. Corridor rivers (Almarennead & Wetheas)
  for (const rv of bundle.world.rivers) {
    ctx.strokeStyle = "#5f93ae";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2.2 / cam.scale, rv.width * 1.15);
    ctx.beginPath();
    drawPolyline(rv.points);
    ctx.stroke();
  }

  // 5. Fitted Watabou towns (Ashford & Fenstead) anchored on FMG land
  drawTown(bundle.towns.ashford, cam.scale);
  drawTown(bundle.towns.fenstead, cam.scale);

  // 6. Crossings (Old Stone Bridge & Wetheas North Ford)
  drawCrossings(cam.scale);

  // 7. Continuous house-to-house route + quest highlight
  const route = bundle.routes[crossingState];
  const pts = route.full_journey_points;
  // Casing
  ctx.strokeStyle = "rgba(250, 248, 241, 0.9)";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(5.5 / cam.scale, 0.05);
  ctx.beginPath();
  drawPolyline(pts);
  ctx.stroke();

  // Quest highlight line
  ctx.strokeStyle = route.reachable ? "#91631d" : "#a83820";
  ctx.lineWidth = Math.max(2.8 / cam.scale, 0.025);
  ctx.setLineDash([Math.max(7 / cam.scale, 0.08), Math.max(5 / cam.scale, 0.06)]);
  ctx.beginPath();
  drawPolyline(pts);
  ctx.stroke();
  ctx.setLineDash([]);

  // 8. Bend / crossing markers at corridor zoom
  if (cam.scale >= 4 && cam.scale <= 120) {
    for (const bend of route.bends || []) {
      const active = hoveredBend?.id === bend.id;
      ctx.fillStyle = active ? "#27534b" : route.reachable ? "#faf8f1" : "#9e3722";
      ctx.strokeStyle = route.reachable ? "#91631d" : "#faf8f1";
      ctx.lineWidth = 1.8 / cam.scale;
      ctx.beginPath();
      ctx.arc(bend.xy[0], bend.xy[1], (active ? 6.5 : 4.5) / cam.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();

  // 9. Screen-space crisp labels (states, burgs, houses, gates)
  ctx.textBaseline = "middle";
  if (cam.scale < 5) {
    ctx.font = "italic 600 13px Georgia, serif";
    ctx.fillStyle = "rgba(55, 72, 68, 0.55)";
    ctx.textAlign = "center";
    for (const st of bundle.world.states) {
      const [sx, sy] = worldToScreen(st.pole[0], st.pole[1]);
      if (sx < -80 || sx > width + 80 || sy < -30 || sy > height + 30) continue;
      ctx.fillText(st.name.toUpperCase(), sx, sy);
    }
  }

  // World & story burgs
  for (const b of bundle.world.burgs) {
    if (!b.story && cam.scale < 1.2) continue;
    if (!b.story && cam.scale > 15) continue;
    if (b.story && cam.scale > 55) continue;
    const [sx, sy] = worldToScreen(b.x, b.y);
    if (sx < -60 || sx > width + 60 || sy < -30 || sy > height + 30) continue;
    if (b.story) {
      ctx.font = "600 12px 'Segoe UI', sans-serif";
      const tw = ctx.measureText(b.name).width;
      ctx.fillStyle = b.name === "Ashford" ? "#76551d" : "#27534b";
      ctx.fillRect(sx - tw / 2 - 7, sy - 24, tw + 14, 19);
      ctx.strokeStyle = "#faf8f1";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - tw / 2 - 7, sy - 24, tw + 14, 19);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(b.name, sx, sy - 14.5);
    } else {
      ctx.fillStyle = "#485956";
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "11px 'Segoe UI', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(b.name, sx + 5, sy);
    }
  }

  // Street/House/Gate labels when zoomed in
  if (cam.scale >= 12) {
    const labels = [
      { text: "Ashford West Gate", xy: bundle.towns.ashford.gate, min: 14, max: 140 },
      { text: "Fenstead East Gate", xy: bundle.towns.fenstead.gate, min: 14, max: 140 },
      { text: bundle.towns.ashford.house.label, xy: bundle.towns.ashford.house.centroid, min: 35, max: 950 },
      { text: bundle.towns.fenstead.house.label, xy: bundle.towns.fenstead.house.centroid, min: 35, max: 950 },
      {
        text: crossingState === "open" ? "Old Stone Bridge" : "Old Stone Bridge (Closed)",
        xy: bridgeAnchor(),
        min: 5,
        max: 140,
      },
      {
        text: crossingState === "blocked" ? "Wetheas Ford (Flooded)" : "Wetheas North Ford",
        xy: fordAnchor(),
        min: 5,
        max: 140,
      },
    ];
    ctx.font = "600 11.5px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    for (const lb of labels) {
      if (cam.scale < lb.min || cam.scale > lb.max) continue;
      const [sx, sy] = worldToScreen(lb.xy[0], lb.xy[1]);
      if (sx < -100 || sx > width + 100 || sy < -30 || sy > height + 30) continue;
      const tw = ctx.measureText(lb.text).width;
      ctx.fillStyle = "rgba(250, 248, 241, 0.92)";
      ctx.strokeStyle = "#8d998d";
      ctx.lineWidth = 1;
      ctx.fillRect(sx - tw / 2 - 6, sy - 22, tw + 12, 17);
      ctx.strokeRect(sx - tw / 2 - 6, sy - 22, tw + 12, 17);
      ctx.fillStyle = "#1e302e";
      ctx.fillText(lb.text, sx, sy - 13.5);
    }
  }

  // Update floating bend tooltip
  const tip = $("bendTip");
  if (hoveredBend && cam.scale >= 4) {
    const [sx, sy] = worldToScreen(hoveredBend.xy[0], hoveredBend.xy[1]);
    tip.hidden = false;
    tip.innerHTML = `<strong></strong><span></span>`;
    tip.querySelector("strong").textContent = hoveredBend.title;
    tip.querySelector("span").textContent = hoveredBend.reason;
    tip.style.left = Math.max(8, Math.min(width - 268, sx + 12)) + "px";
    tip.style.top = Math.max(8, Math.min(height - 80, sy - 24)) + "px";
  } else {
    tip.hidden = true;
  }

  updateScaleBar();
}

// Pan & zoom pointer interactions (desktop mouse + touch)
let drag = null;
const activePointers = new Map();
let pinchDist0 = null;

canvas.addEventListener("pointerdown", (e) => {
  if (animId) cancelAnimationFrame(animId);
  canvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 1) {
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y };
    canvas.classList.add("dragging");
  } else if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    pinchDist0 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    drag = null;
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2 && pinchDist0) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const factor = dist / pinchDist0;
      pinchDist0 = dist;
      const rect = canvas.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const [wx, wy] = screenToWorld(midX, midY);
      cam.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.scale * factor));
      cam.x = wx - (midX - width / 2) / cam.scale;
      cam.y = wy - (midY - height / 2) / cam.scale;
      draw();
      return;
    }
    if (drag) {
      cam.x = drag.cx - (e.clientX - drag.x) / cam.scale;
      cam.y = drag.cy - (e.clientY - drag.y) / cam.scale;
      draw();
      return;
    }
  }

  // Hover detection on bend markers
  if (!bundle) return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const route = bundle.routes[crossingState];
  let hit = null;
  for (const bend of route.bends || []) {
    const [bx, by] = worldToScreen(bend.xy[0], bend.xy[1]);
    if (Math.hypot(sx - bx, sy - by) <= 12) {
      hit = bend;
      break;
    }
  }
  if (hit !== hoveredBend) {
    hoveredBend = hit;
    draw();
  }
});

function endPointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchDist0 = null;
  if (activePointers.size === 0) {
    drag = null;
    canvas.classList.remove("dragging");
  }
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (animId) cancelAnimationFrame(animId);
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [wx, wy] = screenToWorld(sx, sy);
    const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
    cam.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.scale * factor));
    cam.x = wx - (sx - width / 2) / cam.scale;
    cam.y = wy - (sy - height / 2) / cam.scale;
    draw();
  },
  { passive: false },
);

$("plus").onclick = () => flyTo(cam.x, cam.y, cam.scale * 1.8, 220);
$("minus").onclick = () => flyTo(cam.x, cam.y, cam.scale / 1.8, 220);
$("overview").onclick = () => selectPreset("whole_road");
$("nextStep").onclick = () => {
  const steps = buildSteps();
  if (activeStepIdx + 1 < steps.length) goToStep(activeStepIdx + 1);
  else selectPreset("whole_road");
};

for (const btn of document.querySelectorAll("nav [data-preset]")) {
  btn.onclick = () => selectPreset(btn.dataset.preset);
}
for (const btn of document.querySelectorAll("[data-crossing]")) {
  btn.onclick = () => setCrossingState(btn.dataset.crossing);
}

// Field guide (local Ollama lfm3-vl:latest, bounded enum responses only)
let leadTarget = null;
$("ask").onsubmit = async (event) => {
  event.preventDefault();
  const question = $("question").value.trim();
  if (!question || $("send").disabled) return;
  $("showLead").hidden = true;
  $("send").disabled = true;
  $("reply").textContent = "Consulting the local guide…";
  try {
    const response = await fetch("/waylore/guide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        crossingState,
        visited: [],
        current: 1,
        branch: null,
        finished: false,
        atDecision: false,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "The field guide could not answer.");
    $("reply").textContent = data.text;
    if (data.crossingState && data.crossingState !== crossingState) {
      setCrossingState(data.crossingState);
    }
    leadTarget = data.focus || (data.id ? bundle.world.burgs.find((b) => b.i === data.id) : null);
    if (leadTarget) {
      $("showLead").textContent = "Show on map →";
      $("showLead").hidden = false;
    }
  } catch (err) {
    $("reply").textContent = err.message;
  } finally {
    $("send").disabled = false;
  }
};
$("showLead").onclick = () => {
  if (!leadTarget) return;
  const x = Array.isArray(leadTarget) ? leadTarget[0] : leadTarget.x;
  const y = Array.isArray(leadTarget) ? leadTarget[1] : leadTarget.y;
  flyTo(x, y, presetToScale(18.0));
  if (matchMedia("(max-width: 760px)").matches) toggleJournal(false);
};

async function initialize() {
  const [contRes, atlasRes] = await Promise.all([fetch("/waylore/continuous"), fetch("/waylore/atlas")]);
  if (!contRes.ok) throw Error("Could not load continuous world bundle.");
  bundle = await contRes.json();
  atlas = atlasRes.ok ? await atlasRes.json() : null;
  buildTerrainOverlay();
  $("title").textContent = atlas?.title || "The Blackmarsh";

  const ashStop = atlas?.stops?.find((s) => s.name === "Ashford");
  if (ashStop?.entries?.[0]) {
    const entry = ashStop.entries[0];
    $("passage").hidden = false;
    $("chapter").textContent = entry.chapter;
    $("quote").textContent = entry.text;
    $("chapterText").replaceChildren(
      ...(atlas.passages || [])
        .filter((p) => p.chapter === entry.chapter)
        .map((p) => {
          const pEl = document.createElement("p");
          pEl.textContent = p.text;
          return pEl;
        }),
    );
  }

  new ResizeObserver(resizeCanvas).observe($("mapViewport"));
  resizeCanvas();
  renderJournal();
  selectPreset("whole_road", true);
  $("mapStatus").hidden = true;
}

initialize().catch((err) => {
  $("mapStatus").textContent = err.message;
});
