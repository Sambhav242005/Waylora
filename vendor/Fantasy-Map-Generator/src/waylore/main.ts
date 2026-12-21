import type { WayloreControls } from "@/services/waylore-generation";
import { loadVistaAssets } from "./art";
import { censusDialog, setupAtlas, stopTour, updateTour } from "./atlas";
import { type Blueprint, regionAt, regionNames, sea, validBlueprint, visualSummary } from "./blueprint";
import { branches, enterHall, hallDialog, updateChapter } from "./chapter";
import { Combat } from "./combat";
import { Compass } from "./compass";
import { WorldDirector } from "./director";
import { type CombatAction, DISCIPLINES } from "./encounters";
import { DEFAULT_TILE_PIXELS, Explorer } from "./explorer";
import { fieldGuide } from "./field-guide";
import { chunkOf } from "./frontier";
import {
  JOURNEY_DEFAULTS,
  journeyGoal,
  planJourney,
  RoadGuide,
  type RoadReport,
  type RoadStop,
  reachableStops,
  roadStops
} from "./journey";
import type { Lore } from "./legends";
import { chooseDetail, defaultDetail, edgeSmoothing } from "./patterns";
import { PhotoPanel } from "./photo-panel";
import { FrameMeter, MovementKeys, PlayClock } from "./play-loop";
import { QuestPanel, questDialog } from "./quest-panel";
import { nearby, type RealmAction, type Site } from "./realm";
import type { Shrine } from "./sanctuaries";
import { storyHash } from "./save-store";
import { METRES_PER_TILE } from "./scale";
import { ShrineGuide, shrineDialog } from "./shrine-guide";
import { bearingTo, nearShrine, shrineState, warden } from "./shrine-hunt";
import { type TravelChoice, type TurnAudit, type WeatherMode, WorldSimulation } from "./simulation";
import { SimulationSession } from "./simulation-session";
import { Soundscape } from "./soundscape";
import {
  COLUMNS,
  cellAt,
  defaultDirection,
  landColor,
  MAP_SIZES,
  mapSize,
  type NativeMap,
  nativeWorldHash,
  ROWS,
  riverColor,
  sampleNativeWorld,
  type Terrain,
  terrainAudit,
  type WorldDirection
} from "./terrain";
import { bearing, distance as distanceToSite, REACH } from "./trail-book";
import { mapDialog, TrailMap } from "./trail-map";
import { WorldClock } from "./weather";
import { WorldQuests } from "./world-quests";

interface Design {
  lore?: Lore;
  blueprint?: Blueprint;
  title: string;
  seed: number;
  controls: WayloreControls;
  reason: string;
  run?: string;
  story?: string;
  wildlands?: boolean;
  source?: "offline" | "model";
  direction?: WorldDirection;
}

const starter: Design = {
  title: "The Alder Reach",
  seed: 31821,
  direction:
    mapSize === "classic" || new URLSearchParams(location.search).has("legacy") ? undefined : defaultDirection(31821),
  story:
    "The mountain keep guards a rain seal. A living forest overlooks a trade road, where bound spirits roam the wet highlands.",
  controls: { template: "highIsland", relief: 0.5, precipitation: 120, equator: 18, pole: -28 },
  reason: "The dominant mountain region calls for high relief."
};
const examples: Record<string, string> = {
  forge:
    "Call this world The Cinder March. A dry mountain citadel overlooks a broken trade road. Hostile clockwork machines guard the pass. Wildfires threaten the last woodland.",
  coast:
    "Call this world The Alder Reach. A broad temperate coast with evergreen forests and rolling meadows. A river winds down to the sea from tall northern ridges. Rain keeps the landscape lush.",
  islands:
    "Call this world The Mistbreak Isles. A wet archipelago of separated islands with open ocean covering most of the map. Low grassy shores surround weathered hills, with rivers on the largest islands."
};
const names: Record<string, string> = {
  archipelago: "Archipelago",
  highIsland: "High Island",
  peninsula: "Peninsula",
  pangea: "Pangea",
  taklamakan: "Taklamakan",
  continents: "Continents"
};
const landNames = [
  "Coast",
  "Hot desert",
  "Cold desert",
  "Savanna",
  "Grassland",
  "Seasonal forest",
  "Deciduous forest",
  "Tropical rainforest",
  "Temperate rainforest",
  "Taiga",
  "Tundra",
  "Ice",
  "Wetland"
];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $("stage");
const loading = $("loading");
const touch = matchMedia("(pointer: coarse)");
const narrow = matchMedia("(max-width: 760px)");
const compass = new Compass();
// Context actions may wrap when a site or a quest becomes available. Keep
// the touch pads above the actual controls, including after orientation changes.
new ResizeObserver(([entry]) => {
  const height = entry.borderBoxSize[0]?.blockSize ?? entry.target.getBoundingClientRect().height;
  stage.style.setProperty("--travel-height", `${Math.ceil(height)}px`);
}).observe(stage.querySelector(".travel > div")!);
const description = $<HTMLTextAreaElement>("description");
const landscape = $<HTMLSelectElement>("landscape");
const seed = $<HTMLInputElement>("seed");
const sizeSelect = $<HTMLSelectElement>("map-size");
for (const [size, { columns, rows }] of Object.entries(MAP_SIZES)) {
  sizeSelect.add(new Option(`${size === "large" ? "Large" : "Classic"} · ${columns} × ${rows} tiles`, size));
}
sizeSelect.value = mapSize;
const generate = $<HTMLFieldSetElement>("generation-actions");
const save = $<HTMLButtonElement>("save");
const miniCursor = $("mini-cursor");
const keys = new MovementKeys();
const playClock = new PlayClock();
const meter = new FrameMeter();
let canvas = $<HTMLCanvasElement>("world");
let explorer: Explorer | undefined;
let simulation: WorldSimulation | undefined;
let combat: Combat | undefined;
let shrineGuide: ShrineGuide | undefined;
let trailMap: TrailMap | undefined;
let questPanel: QuestPanel | undefined;
let director: WorldDirector | undefined;
const directorSwitch = $<HTMLInputElement>("director");
const journalButton = $("journal-toggle");
const graphics = $("graphics") as HTMLSelectElement;
graphics.value = defaultDetail();
const edgeControls = $("edge-controls");
const edges = $<HTMLSelectElement>("edge-smoothing");
const edgeKey = "waylore-edge-smoothing";
try {
  edges.value = edgeSmoothing(localStorage.getItem(edgeKey));
} catch {
  /* Keep the default if storage is unavailable. */
}
edges.onchange = () => {
  if (explorer) explorer.smoothing = edgeSmoothing(edges.value);
  meter.reset();
  try {
    localStorage.setItem(edgeKey, edges.value);
  } catch {
    /* Keep the session choice. */
  }
};
const motionMode = $<HTMLSelectElement>("motion-mode");
const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = systemMotion.matches;
function updateMotionPreference() {
  reducedMotion = motionMode.value === "reduced" || (motionMode.value === "system" && systemMotion.matches);
  document.body.toggleAttribute("data-reduced", reducedMotion);
  playClock.reset();
}
try {
  const stored = localStorage.getItem("waylore-motion");
  if (stored === "full" || stored === "reduced") motionMode.value = stored;
} catch {
  /* Follow the system preference. */
}
motionMode.onchange = () => {
  updateMotionPreference();
  try {
    localStorage.setItem("waylore-motion", motionMode.value);
  } catch {
    /* Keep the session choice. */
  }
};
systemMotion.addEventListener("change", updateMotionPreference);
updateMotionPreference();
graphics.onchange = () => {
  const setting = chooseDetail(graphics.value);
  explorer?.setDetail(setting);
  meter.reset();
};
const sound = new Soundscape();
const soundButton = $<HTMLButtonElement>("sound");
soundButton.onclick = async () => {
  const wasEnabled = sound.enabled;
  soundButton.disabled = true;
  try {
    const enabled = await sound.toggle();
    soundButton.setAttribute("aria-pressed", String(enabled));
    const unavailable = !enabled && !wasEnabled;
    soundButton.title = unavailable
      ? "Game sound unavailable. Click to retry."
      : enabled
        ? "Mute game sound"
        : "Turn on game sound";
    soundButton.setAttribute("aria-label", unavailable ? soundButton.title : "Game sound");
    soundButton.classList.toggle("unavailable", unavailable);
  } finally {
    soundButton.disabled = false;
    if (view === "explore") canvas.focus({ preventScroll: true });
  }
};
document.addEventListener("visibilitychange", () => {
  last = 0;
  if (document.hidden) {
    resetControls();
    sound.suspend();
  }
});
window.addEventListener("pagehide", event => {
  explorer?.expedition.save(true);
  if (event.persisted) sound.suspend();
  else sound.dispose();
});
const builder = document.querySelector<HTMLDetailsElement>(".builder-panel")!;
const designForm = $<HTMLFormElement>("design");
function resetControls() {
  questPanel?.quests.stopWalking();
  keys.clear();
  playClock.reset();
  explorer?.stop();
  combat?.encounters.cancelInput();
}

designForm.addEventListener("focusin", () => {
  resetControls();
  if (following) followRoad(false);
});

function toggleJournal(open: boolean) {
  document.body.toggleAttribute("data-journal", open);
  journalButton.setAttribute("aria-expanded", String(open));
  journalButton.textContent = open ? "Close journal" : "Journal";
  if (open) {
    resetControls();
    $("journal").scrollTop = 0;
    if (narrow.matches) $("journal").scrollIntoView();
  }
}
journalButton.onclick = () => toggleJournal(!document.body.hasAttribute("data-journal"));
$("builder-open").onclick = () => {
  toggleJournal(true);
  builder.open = true;
  description.focus();
  description.scrollIntoView({ block: "center" });
};
directorSwitch.onchange = () => director?.setEnabled(directorSwitch.checked, combat?.encounters.shards ?? 0);
const photos = new PhotoPanel(() => scenic(false));
function scenic(enabled: boolean) {
  if (enabled) {
    if (!explorer?.in3D || view !== "explore") return;
    toggleJournal(false);
    stopTour();
  } else if (document.body.hasAttribute("data-photo")) {
    photos.close();
    resetControls();
    drag = undefined;
  }
  document.body.toggleAttribute("data-scenic", enabled);
  canvas.focus({ preventScroll: true });
}
$("scenic").onclick = () => scenic(true);
$("restore-interface").onclick = () => scenic(false);
$("open-photo").onclick = () => {
  if (!explorer?.in3D || busy || !loading.hidden || view !== "explore" || saveConflict) return;
  followRoad(false);
  resetControls();
  scenic(true);
  photos.open(explorer);
};
function cameraControls() {
  const mode = explorer?.in3D ? "3d" : "2d";
  const hideSmoothing = mode !== "3d" || !explorer?.supportsSmoothing;
  if (stage.dataset.camera === mode && edgeControls.hidden === hideSmoothing) return;
  meter.reset();
  if (mode === "2d" && document.body.hasAttribute("data-scenic")) scenic(false);
  stage.dataset.camera = mode;
  edgeControls.hidden = hideSmoothing;
  $("open-photo").hidden = mode !== "3d";
  $("camera").textContent = mode === "3d" ? "2D" : "3D";
  canvas.setAttribute(
    "aria-label",
    mode === "3d"
      ? "3D landscape. WASD to move, drag to look, Q or R to turn, Space to attack, F to slam, Shift to dodge, X for fusion, P for powers, H for shrines, L for world quests, V to hide or show the interface, K for photo mode."
      : "Overhead map. Move with WASD or arrow keys. L for world quests."
  );
}
$("camera").onclick = () => {
  explorer?.setPerspective(!explorer.in3D);
  cameraControls();
  canvas.focus({ preventScroll: true });
};
function travel(fromHere = false, landing?: "wild" | "camp" | "keep" | "shore" | "grove" | "pass") {
  if (!explorer || busy || view !== "explore" || saveConflict) return;
  resetControls();
  followRoad(false);
  if (landing) {
    const trip = explorer.expedition;
    trip.start(
      landing === "keep"
        ? trip.field.keepApproach()
        : landing === "wild"
          ? trip.field.landing()
          : landing === "camp"
            ? questPanel?.quests.campApproach()
            : trip.field.viewpoint(landing)
    );
    explorer.resetView(
      landing === "keep"
        ? -0.15
        : landing === "grove"
          ? -0.166
          : landing === "shore"
            ? -0.1
            : landing === "pass"
              ? -0.05
              : 0
    );
  } else if (explorer.expedition.location) explorer.expedition.home();
  else explorer.expedition.start(fromHere ? explorer.position() : undefined);
  toggleJournal(false);
  combat?.encounters.travel(explorer.expedition);
  lastStart = -1;
  explorer.feedback = "";
  canvas.focus({ preventScroll: true });
}
$("frontier").onclick = () => travel();
$("roam").onclick = () => travel(true);
$("landing").onclick = () => travel(false, "wild");
$("keep-landing").onclick = () => travel(false, "keep");
$("shore-landing").onclick = () => travel(false, "shore");
$("grove-landing").onclick = () => travel(false, "grove");
$("pass-landing").onclick = () => travel(false, "pass");
function dangerAt(p: { x: number; z: number }) {
  return !!combat?.encounters.monsters.some(
    m => m.hp && (m.mode === "chase" || m.mode === "strike") && Math.hypot(m.x - p.x, m.z - p.z) < 10
  );
}
$("quest-walk").onclick = () => {
  const q = questPanel?.quests;
  if (!q?.trip.location || playPaused() || dangerAt(q.trip.location)) return;
  const start = !q.walking;
  resetControls();
  followRoad(false);
  if (start) {
    q.startWalking();
    explorer?.faceQuest();
  }
  canvas.focus({ preventScroll: true });
};
function openQuests() {
  if (!explorer || !questPanel || view !== "explore" || busy || !loading.hidden || saveConflict) return;
  resetControls();
  followRoad(false);
  if (document.body.hasAttribute("data-scenic")) scenic(false);
  toggleJournal(false);
  questPanel.open();
}
$("quest-open").onclick = $("journal-quests").onclick = openQuests;
questDialog.addEventListener("close", () => {
  resetControls();
  canvas.focus({ preventScroll: true });
});
function openTrailMap(read = false) {
  const trip = explorer?.expedition;
  if (!explorer || !trip?.location || !trailMap || view !== "explore" || busy || saveConflict) return;
  resetControls();
  followRoad(false);
  if (document.body.hasAttribute("data-scenic")) scenic(false);
  toggleJournal(false);
  trailMap.open(trip.location, explorer.mapHeading, read);
}
$("open-map").onclick = () => openTrailMap();
window.addEventListener("resize", () => trailMap?.resize());
$("read-stone").onclick = () => openTrailMap(true);
mapDialog.addEventListener("close", () => {
  questPanel?.summary();
  resetControls();
  canvas.focus({ preventScroll: true });
});
function rotate(side: number) {
  explorer?.rotate(side);
  canvas.focus({ preventScroll: true });
}
$("rotate-left").onclick = () => rotate(1);
$("rotate-right").onclick = () => rotate(-1);
fieldGuide.addEventListener("close", () => canvas.focus({ preventScroll: true }));
$("powers").onclick = () => {
  if (!explorer || !combat || busy || saveConflict || view !== "explore") return;
  resetControls();
  followRoad(false);
  combat.guide(explorer.combatPosition());
};
function combatMove(action: CombatAction) {
  if (!explorer || !combat || view !== "explore" || playPaused()) return;
  followRoad(false);
  questPanel?.quests.stopWalking();
  if (action === "fusion" && !combat.encounters.fusion) {
    resetControls();
    combat.guide(explorer.combatPosition(), true);
    return;
  }
  const { forwards, sideways } = keys.motion(explorer.bearing);
  const heading = forwards || sideways ? Math.atan2(sideways, -forwards) : explorer.heading;
  combat.press(explorer.combatPosition(), heading, action);
  canvas.focus({ preventScroll: true });
}
for (const action of ["attack", "slam", "fusion", "dodge"] as const) {
  const button = $(action === "attack" ? "cast" : action);
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    combatMove(action);
  });
  button.onclick = event => {
    if (!event.detail) combatMove(action);
  };
}

function trackShrine(shrine?: Shrine) {
  if (!shrineGuide) return;
  if (shrine) {
    selectedStop = undefined;
    destinationMenu.value = "";
    if (questEnabled) $("quest-toggle").click();
  }
  shrineGuide.track(shrine);
  lastStart = -1;
  followRoad(false);
  updateRoadGuide();
}

shrineDialog.addEventListener("close", () => canvas.focus({ preventScroll: true }));
$("shrines").onclick = () => {
  if (!explorer || !shrineGuide || busy || saveConflict || view !== "explore" || $("shrines").hidden) return;
  resetControls();
  followRoad(false);
  shrineGuide.open(explorer.position(), trackShrine, questEnabled);
};
$("claim-shrine").onclick = () => {
  if (!explorer || !combat || busy || saveConflict || view !== "explore") return;
  const player = explorer.position();
  const shrine = nearShrine(combat.encounters, player);
  if (!shrine) return;
  followRoad(false);
  if (combat.claim(shrine, player) && shrine === shrineGuide?.trail?.shrine) trackShrine();
  canvas.focus({ preventScroll: true });
};
$("disaster").onclick = () => {
  setView("god");
  explorer?.inspectDisaster();
};
function turnSettings(experiment = false): ReturnType<WorldDirector["turn"]> {
  const manual = experiment && view === "god" ? ($<HTMLSelectElement>("weather-mode").value as WeatherMode) : undefined;
  return director?.turn(manual) ?? [manual ?? "seasonal"];
}
function afterHour() {
  if (explorer && !explorer.expedition.location) combat?.exposure(explorer.position());
  director?.plan(combat?.encounters.shards ?? 0);
}
let session: SimulationSession | undefined;
let simulationBusy = false;
let saveConflict = false;
let pendingWalk: number[] = [];
let backgroundTurn = false;
let questEnabled = false;
const destinationMenu = $<HTMLSelectElement>("road-destination");
let stops: RoadStop[] = [];
let selectedStop: RoadStop | undefined;
let guide: RoadGuide | undefined;
let lastStart = -1;
let lastHour = -1;
let roadMessage = "";
let following = false;
let nextStep = 0;
const worldClock = new WorldClock();
const shop = $<HTMLDialogElement>("shop");
let map: NativeMap | undefined;
let frame: HTMLIFrameElement | undefined;
type View = "explore" | "god" | "atlas";
let view: View = "explore";
let busy = false;
let drag: { id: number; x: number; y: number } | undefined;

function status(message: string, error = false): void {
  const output = $("status");
  output.textContent = message;
  output.dataset.error = String(error);
}

async function request<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "The local generation service is unavailable.");
  return data as T;
}

function mapURL(design: Design): URL {
  const url = new URL("../", location.href);
  // Canonical map dimensions (default) keep the same recipe deterministic on phones and desktops.
  url.search = new URLSearchParams({
    seed: String(design.seed),
    width: "1440",
    height: "960",
    waylore: "1",
    options: "default",
    storyAtlas: "1",
    template: design.controls.template,
    relief: String(design.controls.relief),
    precipitation: String(design.controls.precipitation),
    equator: String(design.controls.equator),
    pole: String(design.controls.pole)
  }).toString();
  return url;
}

async function waitForMap(child: HTMLIFrameElement, expected: number): Promise<NativeMap> {
  const deadline = performance.now() + 55_000;
  while (performance.now() < deadline) {
    const state = child.contentDocument?.documentElement?.dataset.wayloreWorld;
    if (state === "error") throw Error("Azgaar could not generate this world. Try a different seed.");
    if (state === String(expected)) {
      const native = (child.contentWindow as (Window & { FMG?: NativeMap }) | null)?.FMG;
      if (native?.grid?.cells.h.length && native.pack.cells.biome.length) return native;
    }
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  throw Error("Azgaar took too long to load. Try generating again.");
}

function drawMinimap(terrain: Terrain): void {
  const minimap = $<HTMLCanvasElement>("mini-map");
  const context = minimap.getContext("2d");
  if (!context) return;
  for (let z = 0; z < minimap.height; z++) {
    for (let x = 0; x < minimap.width; x++) {
      const i =
        Math.floor(((z + 0.5) * ROWS) / minimap.height) * COLUMNS + Math.floor(((x + 0.5) * COLUMNS) / minimap.width);
      const plan = terrain.blueprint;
      context.fillStyle =
        plan && terrain.water[i] && !terrain.roads[i]
          ? sea(plan, regionAt(plan, i % COLUMNS, Math.floor(i / COLUMNS)))
          : terrain.water[i] === 1
            ? "#4b8198"
            : terrain.water[i] === 2 && !terrain.roads[i]
              ? riverColor
              : landColor(terrain, i);
      context.fillRect(x, z, 1, 1);
    }
  }
  for (const town of terrain.settlements) {
    context.fillStyle = town.capital ? "#fff0b5" : "#633c29";
    context.fillRect((town.x * minimap.width) / COLUMNS - 1, (town.z * minimap.height) / ROWS - 1, 2, 2);
  }
  $("mini").hidden = false;
}

function showDesign(design: Design): void {
  $("world-name").textContent = design.title;
  $("realm-name").textContent = design.title;
  const source =
    design.source === "model" ? "Local model" : design.source === "offline" ? "Offline story rules" : "Preset";
  const dir = design.direction ?? defaultDirection(design.seed);
  $("direction").textContent =
    `${source} · ${design.wildlands ? "Wildlands" : "Original terrain"} · ${design.direction ? dir.layout : "original"} streets · ${dir.dominant} · ${dir.threat} threat · ${dir.hazard} risk`;
  $("reason").textContent = design.blueprint ? `${visualSummary(design.blueprint)} · ${design.reason}` : design.reason;
  $("template").textContent = names[design.controls.template] ?? design.controls.template;
  $("relief").textContent = design.controls.relief.toFixed(2);
  $("precipitation").textContent = String(design.controls.precipitation);
  $("recipe").hidden = false;
}

function updateJourneyPanel(): void {
  const journey = simulation?.state.journey,
    plan = simulation?.map.journey;
  if (!journey || !plan) return;
  const goal = journeyGoal(plan, journey);
  const objectives = {
    pickup: `Enter the apothecary in ${plan.origin.name} to collect medicine.`,
    carrying: `Carry the medicine to the healer in ${plan.destination.name}.`,
    return: `Bring ${journey.late ? "the urgent resupply request" : "the river report"} back to ${plan.origin.name}.`,
    complete: "Round trip complete. The towns have received your delivery and report."
  };
  $("journey-objective").textContent = objectives[journey.phase];
  const item =
    journey.phase === "carrying"
      ? "Medicine parcel"
      : journey.phase === "return"
        ? journey.late
          ? "Resupply request"
          : "River report"
        : "Empty satchel";
  $("journey-inventory").textContent = `${item} · ${journey.gold} coins`;
  $("journey-deadline").textContent =
    journey.phase === "carrying"
      ? `${journey.late ? "Delivery overdue" : `Deliver by hour ${journey.deadline}`}. Walking advances the world clock.`
      : "Walking and resting advance time.";
  $("journey-message").textContent = journey.dialogue;
  $<HTMLButtonElement>("journey-route").disabled =
    simulationBusy || busy || saveConflict || journey.phase === "complete";
  $<HTMLButtonElement>("journey-rest").disabled = simulationBusy || busy || saveConflict;
  if (!shop.open) {
    $("shop-title").textContent = `${journey.phase === "carrying" ? "Healer" : "Apothecary"} — ${goal.name}`;
    $("shop-action").textContent =
      journey.phase === "pickup"
        ? "Collect medicine"
        : journey.phase === "carrying"
          ? "Hand over medicine"
          : journey.phase === "return"
            ? "Deliver message"
            : "Talk";
  }
}

function listDestinations(): void {
  const world = simulation;
  if (!world || !explorer) return;
  const { x, z } = explorer.position();
  const start = cellAt(x, z);
  const reachable = reachableStops(world.map, start, stops, i => world.blocked(i));
  const open = new Set(reachable.map(stop => stop.index));
  const nearby = document.createElement("optgroup");
  nearby.label = "Open roads · nearest first";
  const other = document.createElement("optgroup");
  other.label = "Other towns";
  function townOption(index: number) {
    const { name, tile } = stops[index];
    const duplicate = stops[index - 1]?.name === name || stops[index + 1]?.name === name;
    return new Option(duplicate ? `${name} (${tile % COLUMNS}, ${Math.floor(tile / COLUMNS)})` : name, String(index));
  }
  for (const { index } of reachable) {
    nearby.append(townOption(index));
  }
  stops.forEach((_, index) => {
    if (!open.has(index)) other.append(townOption(index));
  });
  destinationMenu.replaceChildren(new Option("No destination", ""));
  if (world.realm) {
    const sites = document.createElement("optgroup");
    sites.label = "Landmarks";
    for (const hall of [world.realm.castle, world.realm.vault]) sites.append(new Option(hall.name, hall.site));
    destinationMenu.append(sites);
  }
  if (nearby.childElementCount) destinationMenu.append(nearby);
  if (other.childElementCount) destinationMenu.append(other);
  if (world.realm && selectedStop === world.realm.castle) destinationMenu.value = "castle";
  else if (world.realm && selectedStop === world.realm.vault) destinationMenu.value = "vault";
  else destinationMenu.value = selectedStop ? String(stops.indexOf(selectedStop)) : "";
}

function describeRoad(report: RoadReport, world: WorldSimulation): string {
  const steps = report.path.length - 1;
  const distance = `${steps} ${steps === 1 ? "tile" : "tiles"}`;
  if (report.status === "arrived") return "You’ve arrived.";
  if (report.status === "off-road") return "Step onto a road to resume guidance.";
  if (report.status === "disconnected") return "No road connects this area to the town.";
  if (report.closure === undefined) return `Open now · ${distance}. Follow the gold line.`;
  const tile = report.closure;
  const crossing = world.map.water[tile] === 2 ? "bridge" : "road";
  const depth = Math.round(world.floodDepth(tile) * 100);
  const reason = world.dangerAt(tile)
    ? `Active ${world.state.disaster?.kind} at ×.`
    : `Flooded ${crossing} at × (${depth} cm).`;
  if (report.status === "closed") return `${reason} No open route. Check again after the danger passes.`;
  const extra = report.extraSteps ? `+${report.extraSteps} tiles` : "same length";
  return `${reason} Gold detour · ${distance} (${extra}).`;
}

function followRoad(enabled: boolean): void {
  following = enabled;
  $("follow").setAttribute("aria-pressed", String(enabled));
  $("follow").textContent = $<HTMLButtonElement>("follow").disabled
    ? "In combat"
    : enabled
      ? "Stop walking"
      : shrineGuide?.trail && !questEnabled && !selectedStop
        ? "Walk trail"
        : "Walk route";
}

$("follow").onclick = () => {
  if (view !== "explore") setView("explore");
  resetControls();
  followRoad(!following);
  canvas.focus({ preventScroll: true });
};

function updateRoadGuide(): void {
  if (explorer?.expedition.location) return;
  const world = simulation;
  if (!world || !explorer) return;
  const journey = world.state.journey,
    plan = world.map.journey;
  const goal = questEnabled
    ? journey && plan && journey.phase !== "complete"
      ? journeyGoal(plan, journey)
      : undefined
    : selectedStop;
  const trail = questEnabled || selectedStop ? undefined : shrineGuide?.trail;
  const { x, z } = explorer.position();
  const start = cellAt(x, z);
  const walking = $<HTMLButtonElement>("follow");
  const danger = !!trail && dangerAt({ x, z });
  if (walking.disabled !== danger) {
    walking.disabled = danger;
    followRoad(false);
  }
  if (trail) {
    if (explorer.trackedShrine === trail.shrine && start === lastStart && world.state.hour === lastHour) return;
    guide = undefined;
    explorer.trackedShrine = trail.shrine;
    lastStart = start;
    lastHour = world.state.hour;
    const path = trail.from(start, lastHour, i => world.blocked(i));
    nextStep = path.length > 1 ? path[1] - start : 0;
    if (!nextStep || !following) followRoad(false);
    $("follow").hidden = !nextStep;
    explorer.showRoute(path);
    roadMessage = !path.length
      ? "The trail is blocked. Try again after the danger passes."
      : nextStep
        ? `${path.length - 1} ${path.length === 2 ? "step" : "steps"} along the marked trail.`
        : "At the shrine";
    $("road-report").hidden = true;
    return;
  }
  if (explorer.trackedShrine) {
    explorer.trackedShrine = undefined;
    lastStart = -1;
    followRoad(false);
  }
  if (!goal && !guide && lastStart !== -1) return;
  if (goal === guide?.goal && start === lastStart && world.state.hour === lastHour) return;
  lastStart = start;
  lastHour = world.state.hour;
  if (guide?.goal !== goal) {
    followRoad(false);
    guide = goal ? new RoadGuide(world.map, goal) : undefined;
  }
  const report = guide?.from(start, lastHour, i => world.blocked(i));
  nextStep = report && report.path.length > 1 ? report.path[1] - start : 0;
  if (!nextStep) followRoad(false);
  $("follow").hidden = !nextStep || questEnabled;
  explorer.showRoute(report?.path ?? [], goal, report?.closure);
  roadMessage = report ? describeRoad(report, world) : "";
  const output = $("road-report");
  output.textContent = roadMessage;
  output.dataset.state = report?.status ?? "";
  output.hidden = !report;
}

function updateJourneyHud(): void {
  const trip = explorer?.expedition,
    p = trip?.location;
  const roaming = Boolean(p) && view === "explore";
  questPanel?.hud(busy || !loading.hidden || saveConflict, !!p && dangerAt(p));
  const input = touch.matches ? "touch" : "keyboard";
  if (stage.hasAttribute("data-roaming") !== roaming || stage.dataset.input !== input) {
    stage.toggleAttribute("data-roaming", roaming);
    stage.dataset.input = input;
    $("roam").textContent = (roaming ? "Return" : "Roam from here") + (touch.matches ? "" : roaming ? " · T" : " · G");
    $("frontier").textContent = (roaming ? "Return" : "Frontier") + (touch.matches ? "" : " · T");
    $("frontier").title = roaming ? "Return to the campaign" : "Travel to the endless frontier · T";
  }
  if (p && trip && roaming && explorer) {
    const water = trip.field.height(p.x, p.z) < 0;
    const quests = questPanel?.quests;
    const goal = quests?.entries[quests.tracking]?.current;
    const label = goal?.goal ?? (water ? "Swimming" : (trip.field.at(p.x, p.z).village ?? "Free exploration"));
    const { book } = trip;
    const arch = book.readable(p);
    const town = trip.field.signpost(p.x, p.z);
    const target = book.tracked;
    if ($("read-stone").hidden === !!arch) $("read-stone").hidden = !arch;
    if (!document.body.hasAttribute("data-scenic") && !mapDialog.open) {
      trailMap?.mini(p, explorer.mapHeading);
    }
    compass.point();
    let description = book.complete ? "Return to resume the story." : "Open the map to find old arches.";
    if (target) {
      if (distanceToSite(p, target) > REACH) {
        compass.point(target.x - p.x, target.z - p.z);
        description = `${book.title(target)} · ${bearing(p, target)}`;
      } else description = `Reached ${book.title(target)}`;
    } else if (town && town.name !== label) {
      compass.point(town.x - p.x, town.z - p.z);
      description = `${town.name + (town.keep ? " Keep" : "")} · ${bearing(p, town)}${touch.matches ? "" : " · T to return"}`;
    }
    if (goal && quests?.ready)
      description = touch.matches ? "Tap the gold action below." : "Press E to continue the quest.";
    else if (arch && !goal) description = "An inscription beneath the arch";
    if ($("objective-hud").textContent !== label) $("objective-hud").textContent = label;
    if ($("movement-feedback").textContent !== description) $("movement-feedback").textContent = description;
    return;
  }
  if (!$("read-stone").hidden) $("read-stone").hidden = true;
  const entrance = $<HTMLButtonElement>("enter-site");
  const site = currentSite();
  const playerPos = explorer?.position();
  const scene = combat?.encounters;
  const nearbyShrine = scene && playerPos && view === "explore" ? nearShrine(scene, playerPos) : undefined;
  const canClaim = Boolean(scene && nearbyShrine && shrineState(scene, nearbyShrine) === "ready");
  $("claim-shrine").hidden = !canClaim;
  entrance.hidden = canClaim || questEnabled || !site || view !== "explore";
  if (site && simulation) {
    const label = (site.site === "castle" ? "Castle" : "Dungeon") + (touch.matches ? "" : " · E");
    if (entrance.textContent !== label) entrance.textContent = label;
    entrance.disabled = simulation.blocked(site.tile) || simulationBusy || busy || saveConflict;
  }
  if (!questEnabled) {
    const shrine = nearbyShrine ?? explorer?.trackedShrine;
    const destination = shrine ?? selectedStop;
    if (destination && playerPos)
      compass.point(
        (destination.tile % COLUMNS) + 0.5 - playerPos.x,
        Math.floor(destination.tile / COLUMNS) + 0.5 - playerPos.z
      );
    else compass.point();
    const title =
      shrine && playerPos
        ? `${shrine.name} · ${bearingTo(shrine, playerPos)}`
        : selectedStop
          ? `To ${selectedStop.name}`
          : "Free exploration";
    const prompt =
      site && view === "explore" && (!selectedStop || selectedStop.tile === site.tile)
        ? simulation?.blocked(site.tile)
          ? "The entrance is flooded."
          : touch.matches
            ? `Tap ${site.site === "castle" ? "Castle" : "Dungeon"} to enter ${site.name}.`
            : `Press E to enter ${site.name}`
        : "";
    const guardian = scene && shrine ? warden(scene, shrine) : undefined;
    const challenge = canClaim
      ? touch.matches
        ? "Tap Claim blessing at the altar."
        : "Press E to claim your blessing."
      : guardian && guardian.hp > 0 && (nearbyShrine || guardian.mode !== "patrol")
        ? `Defeat the ${guardian.name}. Dodge when the arrow turns gold.`
        : "";
    const message =
      challenge ||
      explorer?.feedback ||
      (shrine && roadMessage) ||
      prompt ||
      roadMessage ||
      "Open the journal to find a road or landmark.";
    if ($("objective-hud").textContent !== title) $("objective-hud").textContent = title;
    if ($("movement-feedback").textContent !== message) $("movement-feedback").textContent = message;
    $("interact-map").hidden = true;
    return;
  }
  const journey = simulation?.state.journey,
    plan = simulation?.map.journey;
  if (!journey || !plan || !explorer) return;
  const goal = journeyGoal(plan, journey),
    player = explorer.position();
  const dx = (goal.tile % COLUMNS) + 0.5 - player.x,
    dz = Math.floor(goal.tile / COLUMNS) + 0.5 - player.z;
  compass.point(dx, dz);
  const distance = Math.hypot(dx, dz);
  const direction = [dz < -2 ? "north" : dz > 2 ? "south" : "", dx < -2 ? "west" : dx > 2 ? "east" : ""]
    .filter(Boolean)
    .join("-");
  const text =
    journey.phase === "complete" ? "Journey complete" : `${goal.name} · ${Math.ceil(distance)} tiles ${direction}`;
  if ($("objective-hud").textContent !== text) $("objective-hud").textContent = text;
  const prompt = simulation?.blocked(goal.tile)
    ? "The shop entrance is flooded."
    : distance <= JOURNEY_DEFAULTS.interactionRadius
      ? touch.matches
        ? "Tap Enter shop to talk."
        : "Press E or Enter shop to talk"
      : explorer.feedback || roadMessage || journey.dialogue;
  if ($("movement-feedback").textContent !== prompt) $("movement-feedback").textContent = prompt;
  $<HTMLButtonElement>("journey-interact").disabled =
    distance > JOURNEY_DEFAULTS.interactionRadius || simulationBusy || busy || saveConflict;
  $("interact-map").hidden = distance > JOURNEY_DEFAULTS.interactionRadius || view !== "explore";
  $<HTMLButtonElement>("interact-map").disabled = simulationBusy || busy || saveConflict;
}

async function flushWalking(): Promise<void> {
  if (!session || !simulation || !explorer || simulationBusy || !pendingWalk.length || busy || saveConflict) return;
  simulationBusy = true;
  backgroundTurn = true;
  generate.disabled = true;
  const tiles = pendingWalk.splice(0, JOURNEY_DEFAULTS.tilesPerHour - (simulation.state.journey?.remainder ?? 0));
  updateSimulationPanel();
  try {
    const changed = await session.walk(tiles, ...turnSettings());
    if (changed) afterHour();
    await session.persist();
    $("simulation-status").textContent = "Journey saved locally.";
    $("simulation-status").dataset.error = "false";
    if (changed) explorer.updateSimulation(simulation);
  } catch (error) {
    $("simulation-status").textContent = error instanceof Error ? error.message : "Travel could not be saved.";
    $("simulation-status").dataset.error = "true";
    saveConflict = $("simulation-status").textContent.includes("Another tab saved");
    pendingWalk = [];
    explorer.restorePlayer();
    resetControls();
  } finally {
    backgroundTurn = false;
    simulationBusy = false;
    generate.disabled = false;
    updateSimulationPanel();
  }
}

async function openShop(): Promise<void> {
  if (!questEnabled || explorer?.expedition.location) return;
  if (shop.open || view !== "explore" || !session || !simulation || !explorer || simulationBusy || busy || saveConflict)
    return;
  await settleWalking();
  const journey = simulation.state.journey,
    plan = simulation.map.journey;
  if (!journey || !plan) return;
  const goal = journeyGoal(plan, journey);
  const distance = Math.hypot(
    (goal.tile % COLUMNS) - (journey.tile % COLUMNS),
    Math.floor(goal.tile / COLUMNS) - Math.floor(journey.tile / COLUMNS)
  );
  if (distance > JOURNEY_DEFAULTS.interactionRadius || simulation.blocked(goal.tile)) {
    $("journey-message").textContent = simulation.blocked(goal.tile)
      ? "Floodwater blocks the shop entrance."
      : `Walk closer to the marked shop in ${goal.name}.`;
    return;
  }
  resetControls();
  updateJourneyPanel();
  $("shop-dialogue").textContent =
    journey.phase === "pickup"
      ? `“We need a courier to bring medicine to ${plan.destination.name}. Will you take the parcel?”`
      : journey.phase === "carrying"
        ? "“You have the medicine? Bring it to the counter.”"
        : journey.dialogue;
  explorer.paintInterior($<HTMLCanvasElement>("shop-scene"));
  $<HTMLButtonElement>("shop-action").disabled = false;
  shop.showModal();
}

async function settleWalking(): Promise<void> {
  while (pendingWalk.length && !simulationBusy && !saveConflict && !busy) await flushWalking();
}

function updateSimulationPanel(audit?: TurnAudit): void {
  sizeSelect.disabled = busy || simulationBusy;
  if (!simulation) return;
  const state = simulation.state;
  combat?.disaster();
  updateChapter(simulation, simulationBusy || busy || saveConflict);
  updateJourneyPanel();
  $("legacy-courier").hidden = !questEnabled || Boolean(state.journey);
  const closed = state.closed ? "Crossing flooded" : "Crossing open";
  $("simulation-summary").textContent =
    `Day ${Math.floor(state.hour / 24) + 1}, hour ${state.hour % 24}. ${simulation.map.crossing.length ? closed : "No verified crossing"}. ${state.floodedRoads} road tiles flooded.`;
  $<HTMLButtonElement>("visit-flood").disabled = !state.floodedRoads || simulationBusy || busy;
  const courier = state.courier;
  $("courier-status").textContent =
    courier.status === "traveling"
      ? `${courier.delayed ? "Sheltering" : "Traveling"} toward ${simulation.map.destination}. ${courier.progress} of ${courier.route.length} road steps completed.`
      : courier.status === "delivered"
        ? "Medicine reached the far bank."
        : "Choose when and how to cross the valley.";
  const journal = $("story-journal");
  journal.replaceChildren();
  for (const event of state.events.slice(-10)) {
    if (!questEnabled && !["closed", "reopened", "flood", "roads_reopened", "realm", "disaster"].includes(event.kind))
      continue;
    const row = document.createElement("li");
    row.textContent = `Hour ${event.hour} — ${event.text}`;
    row.title = event.reason;
    journal.append(row);
  }
  for (const id of [
    "advance-hour",
    "advance-six",
    "weather-mode",
    "courier-crossing",
    "courier-detour",
    "courier-wait"
  ]) {
    const element = $<HTMLButtonElement | HTMLSelectElement>(id);
    element.disabled = simulationBusy || saveConflict || busy;
    if (id.startsWith("courier-"))
      element.disabled ||= !simulation.map.crossing.length || courier.status === "delivered";
    if (id === "courier-crossing") element.disabled ||= state.closed;
  }
  const storm = document.querySelector<HTMLOptionElement>('#weather-mode option[value="storm"]');
  if (storm) storm.disabled = !simulation.stormCatchment.some(Boolean);
  if (audit)
    $("water-budget").textContent =
      `Water balance residual ${audit.residual.toExponential(2)}. Sediment balance residual ${audit.sedimentResidual.toExponential(2)}. Full quantities and hashes are in the audit export.`;
}

async function runSimulation(hours: number, choice?: TravelChoice, automatic = false): Promise<void> {
  if (!simulation || !session || !explorer || simulationBusy || saveConflict || busy) return;
  simulationBusy = true;
  backgroundTurn = automatic;
  generate.disabled = true;
  updateSimulationPanel();
  if (!automatic) resetControls();
  const output = $("simulation-status");
  output.dataset.error = "false";
  output.textContent = "Advancing weather and water…";
  let audit: TurnAudit | undefined;
  try {
    if (choice) {
      await session.choose(choice);
    }
    for (let turn = 0; turn < hours; turn++) {
      audit = await session.advance(...turnSettings(!automatic));
      afterHour();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    await session.persist();
    output.textContent = "Simulation and story saved on this computer.";
  } catch (error) {
    output.textContent = error instanceof Error ? error.message : "Simulation could not advance or save.";
    output.dataset.error = "true";
    saveConflict = output.textContent.includes("Another tab saved");
    if (audit && !saveConflict) {
      try {
        await session.persist();
      } catch (saveError) {
        output.textContent += ` ${saveError instanceof Error ? saveError.message : "Completed turns could not be saved."}`;
      }
    }
  } finally {
    try {
      explorer.updateSimulation(simulation);
    } catch (error) {
      output.textContent += ` ${error instanceof Error ? error.message : "The water overlay could not be drawn."}`;
      output.dataset.error = "true";
    } finally {
      backgroundTurn = false;
      simulationBusy = false;
      generate.disabled = false;
      updateSimulationPanel(audit);
    }
  }
}

function setView(next: View): void {
  if (document.body.hasAttribute("data-scenic")) scenic(false);
  stopTour();
  if (next !== "explore") {
    followRoad(false);
    sound.suspend();
  }
  if (view !== next) {
    explorer?.setGodMode(next === "god");
    $("drainage").setAttribute("aria-pressed", "false");
    drag = undefined;
  }
  view = next;
  document.body.dataset.mode = next;
  updateSimulationPanel();
  stage.dataset.view = next;
  if (next === "explore") cameraControls();
  if (explorer) stage.dataset.tilePixels = String(explorer.tileScale);
  canvas.inert = next === "atlas";
  canvas.setAttribute(
    "aria-label",
    next === "god"
      ? "God mode. Drag or use arrow keys to pan, and scroll to zoom."
      : "WASD to move, Space to attack, F to slam, Shift to dodge, X for fusion, P for powers, H for shrines and L for world quests."
  );
  if (frame) frame.inert = next !== "atlas";
  for (const name of ["explore", "god", "atlas"]) {
    $(name).setAttribute("aria-pressed", String(next === name));
  }
  $("drainage").hidden = next !== "god";
  $("fit-world").hidden = next === "atlas";
  $("reset").hidden = next === "atlas";
  $("drainage-readout").hidden = next !== "god";
  resetControls();
}

async function loadWorld(design: Design): Promise<void> {
  const perspective = !new URLSearchParams(location.search).has("flat");
  const assets = perspective && typeof WebGL2RenderingContext !== "undefined" ? loadVistaAssets() : undefined;
  const candidate = document.createElement("iframe");
  candidate.title = "Generated Azgaar map";
  candidate.inert = true;
  candidate.src = mapURL(design).href;
  stage.append(candidate);
  let committed = false;
  let warning = "";
  try {
    const native = await waitForMap(candidate, design.seed);
    const direction = design.direction ?? defaultDirection(design.seed);
    const terrain = sampleNativeWorld(native, true, design.direction, design.wildlands === true, design.blueprint);
    const hash = await nativeWorldHash(native);
    const audit = await terrainAudit(terrain, hash);
    const crossing = terrain.valley?.crossingPath ?? [];
    const end = crossing.at(-1);
    const destination =
      end === undefined
        ? undefined
        : [...terrain.settlements].sort(
            (a, b) =>
              Math.hypot(a.x - (end % COLUMNS), a.z - Math.floor(end / COLUMNS)) -
              Math.hypot(b.x - (end % COLUMNS), b.z - Math.floor(end / COLUMNS))
          )[0];
    const journey = planJourney(
      { columns: COLUMNS, rows: ROWS, roads: terrain.roads, water: terrain.water, ground: terrain.ground },
      terrain.settlements,
      crossing
    );
    const nextCanvas = canvas.cloneNode() as HTMLCanvasElement;
    let nextExplorer: Explorer | undefined;
    try {
      nextExplorer = new Explorer(nextCanvas, terrain);
    } catch (error) {
      warning = error instanceof Error ? error.message : "The explorer could not open this map.";
    }
    const spawn = journey
      ? { x: (journey.origin.tile % COLUMNS) + 0.5, z: Math.floor(journey.origin.tile / COLUMNS) + 0.5 }
      : nextExplorer?.position();
    const nextSimulation = new WorldSimulation({
      hazard: direction.hazard,
      buildings: terrain.buildings,
      spawn: spawn ? cellAt(spawn.x, spawn.z) : undefined,
      columns: COLUMNS,
      rows: ROWS,
      seed: terrain.seed,
      ground: terrain.ground,
      water: terrain.water,
      roads: terrain.roads,
      biomes: terrain.biomes,
      precipitation: terrain.precipitation,
      temperature: terrain.temperature,
      downstream: terrain.drainage.downstream,
      crossing,
      journey,
      destination: journey?.destination.name ?? destination?.name ?? "the next settlement"
    });
    const saveKey = await storyHash(
      audit.terrainHash,
      design.blueprint ? JSON.stringify([design.story, design.blueprint]) : design.direction ? design.story : undefined
    );
    const nextSession = new SimulationSession(nextSimulation, saveKey);
    try {
      if (!(await nextSession.restore())) {
        await nextSession.record({ hour: 0, action: "start" });
        await nextSession.persist();
      }
    } catch (error) {
      warning = error instanceof Error ? error.message : "Simulation storage is unavailable.";
    }
    nextExplorer?.updateSimulation(nextSimulation);
    nextExplorer?.restorePlayer();
    nextExplorer?.expedition.load(saveKey);
    const nextCombat = spawn ? new Combat(terrain, nextSimulation, saveKey, direction, spawn) : undefined;
    if (nextCombat) nextExplorer?.populate(nextCombat.encounters);
    shrineGuide = nextCombat ? new ShrineGuide(nextCombat.encounters, terrain, saveKey) : undefined;
    explorer?.dispose();
    director?.dispose();
    combat = nextCombat;
    director = new WorldDirector(
      nextSimulation,
      saveKey,
      design.title,
      design.story ?? "",
      direction,
      message => ($("director-report").textContent = message)
    );
    explorer = nextExplorer;
    if (explorer) explorer.smoothing = edgeSmoothing(edges.value);
    trailMap = explorer ? new TrailMap(explorer.expedition.book) : undefined;
    $("quest-open").hidden = $("journal-quests").hidden = !explorer;
    questPanel = explorer
      ? new QuestPanel(
          new WorldQuests(explorer.expedition, saveKey, design.title, design.lore, design.story),
          where => {
            if (where) travel(false, where === "resume" ? undefined : where);
            explorer?.faceQuest(where === "camp");
          }
        )
      : undefined;
    explorer?.showQuest(questEnabled);
    simulation = nextSimulation;
    selectedStop = guide = undefined;
    followRoad(false);
    lastStart = -1;
    stops = roadStops(simulation.map, terrain.settlements).sort((a, b) => a.name.localeCompare(b.name));
    $("road-planner").hidden = !explorer || !stops.length;
    listDestinations();
    updateRoadGuide();
    session?.dispose();
    session = nextSession;
    saveConflict = false;
    pendingWalk = [];
    canvas.replaceWith(nextCanvas);
    canvas = nextCanvas;
    frame?.remove();
    frame = candidate;
    frame.dataset.current = "";
    map = native;
    committed = true;
    stage.dataset.worldHash = hash;
    stage.dataset.terrainHash = audit.terrainHash;
    stage.dataset.grid = `${COLUMNS}×${ROWS}`;
    stage.dataset.tilePixels = String(DEFAULT_TILE_PIXELS);
    drawMinimap(terrain);
    if (explorer)
      setupAtlas(terrain, design.title, () => {
        setView("god");
        $("drainage").setAttribute("aria-pressed", "false");
        stage.scrollIntoView({ block: "nearest" });
      });
    showDesign(design);
    $("living-world").hidden = !explorer;
    $("player-journey").hidden = !simulation.state.journey;
    $<HTMLSelectElement>("weather-mode").value = "seasonal";
    updateSimulationPanel();
    const regions = $<HTMLSelectElement>("visit-biome");
    regions.replaceChildren(new Option("Choose a region", ""));
    for (const id of [...(explorer?.destinations.keys() ?? [])].sort((a, b) => a - b)) {
      regions.add(new Option(landNames[id] ?? "Countryside", String(id)));
    }
    regions.disabled = !explorer;
    $("visit-valley").hidden = !terrain.valley || !explorer;
    if (terrain.valley) $("visit-valley").textContent = `Visit ${terrain.valley.name} valley`;
    console.info("Waylore terrain generation", audit);
    try {
      sessionStorage.setItem("waylore-terrain-audit", JSON.stringify(audit));
    } catch {
      // Browser storage is optional.
    }
    $("motion").hidden = !explorer;
    $<HTMLButtonElement>("explore").disabled = !explorer;
    $<HTMLButtonElement>("god").disabled = !explorer;
    save.disabled = false;
    explorer?.setPerspective(perspective, assets);
    setView(explorer ? "explore" : "atlas");
    cameraControls();
    director.setEnabled(directorSwitch.checked, combat?.encounters.shards ?? 0);
    if (!explorer?.in3D) loading.hidden = true;
    builder.open = false;
    toggleJournal(false);
    stage.scrollIntoView({ block: "nearest" });
    worldClock.reset();
    if (design.run) {
      try {
        await request("/waylore/world-audit", { run: design.run, hash });
      } catch {
        warning ||= "World generated. The local audit receipt could not be saved.";
      }
    }
    status(
      warning ||
        (design.source === "offline"
          ? "Ollama was unavailable. Used offline story rules."
          : design.run
            ? "World generated by Azgaar."
            : "")
    );
    if (warning || design.source === "offline") $("simulation-status").textContent = warning || $("status").textContent;
  } finally {
    if (!committed) candidate.remove();
  }
}

function validDirection(direction: WorldDirection) {
  return Boolean(
    direction &&
      ["market", "hamlet", "citadel"].includes(direction.layout) &&
      ["normal", "low", "high"].includes(direction.threat) &&
      ["landslide", "wildfire"].includes(direction.hazard) &&
      DISCIPLINES.includes(direction.dominant)
  );
}

function savedWorld(): Design | undefined {
  try {
    const value: Design | null = JSON.parse(localStorage.getItem("waylore-last-world") || "null");
    const controls = value?.controls;
    if (
      value &&
      controls &&
      (value.blueprint === undefined || validBlueprint(value.blueprint)) &&
      Object.hasOwn(names, controls.template) &&
      (value.direction === undefined || validDirection(value.direction)) &&
      (value.story === undefined || typeof value.story === "string") &&
      (value.wildlands === undefined || typeof value.wildlands === "boolean") &&
      [controls.relief, controls.equator, controls.pole, controls.precipitation].every(Number.isFinite) &&
      Number.isInteger(value.seed) &&
      typeof value.title === "string" &&
      typeof value.reason === "string"
    )
      return value;
  } catch {
    // Browser storage is optional.
  }
}

function fromSeed(seed: number): Design {
  const regions = [
    ["The Gilded Fells", "highIsland", 0.7, 140, 19, -26],
    ["The Salt Marches", "peninsula", 0.41, 94, 27, -18],
    ["The Ashen Divide", "pangea", 0.64, 76, 31, -22],
    ["The Bell Coast", "continents", 0.52, 164, 23, -31]
  ] as const;
  const [title, template, relief, precipitation, equator, pole] = regions[seed % regions.length];
  return {
    title,
    seed,
    controls: { template, relief, precipitation, equator, pole },
    direction: defaultDirection(seed),
    reason: `Seed ${seed} selected the ${names[template]} preset.`
  };
}

let pending: Design | undefined;
function clearPending() {
  pending = undefined;
  $("use-offline").hidden = true;
  $("generate").textContent = "Generate with local AI";
}
designForm.addEventListener("input", clearPending);
designForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || simulationBusy) return;
  busy = true;
  generate.disabled = true;
  updateSimulationPanel();
  try {
    const seedOnly = event.submitter?.id === "seed-only";
    if (!seed.reportValidity()) return;
    const wildlands = landscape.value === "wild";
    const story = seedOnly ? undefined : description.value.trim();
    const offline =
      event.submitter?.id === "use-offline" && pending && pending.seed === seed.valueAsNumber && pending.story === story
        ? pending
        : undefined;
    clearPending();
    if (!seedOnly && !offline) status("The local model is designing the world…");
    const design = seedOnly
      ? fromSeed(seed.valueAsNumber)
      : (offline ??
        (await request<Design>("/waylore/world", {
          description: story,
          seed: seed.valueAsNumber
        })));
    if (!design.direction || !validDirection(design.direction))
      throw Error("The local generator returned invalid world settings.");
    if (!seedOnly && (!design.blueprint || !validBlueprint(design.blueprint)))
      throw Error("The world blueprint is incomplete. Please retry.");
    if (design.source === "offline" && !offline) {
      pending = { ...design, story };
      $("use-offline").hidden = false;
      $("generate").textContent = "Retry AI";
      status(
        "Local AI unavailable. Retry or use simpler offline rules. Your description and seed are unchanged.",
        true
      );
      $("use-offline").scrollIntoView({ block: "nearest" });
      return;
    }
    design.story = story;
    design.wildlands = wildlands;
    status("Azgaar is generating the world…");
    await loadWorld(design);
    try {
      localStorage.setItem("waylore-last-world", JSON.stringify(design));
      const url = new URL(location.href);
      if (url.searchParams.has("legacy")) {
        url.searchParams.delete("legacy");
        history.replaceState(history.state, "", url);
      }
    } catch {
      // The world can still be downloaded when storage is disabled.
    }
  } catch (error) {
    status(error instanceof Error ? error.message : "World generation failed.", true);
  } finally {
    busy = false;
    generate.disabled = false;
    updateSimulationPanel();
  }
});

document.querySelectorAll<HTMLButtonElement>("[data-example]").forEach(button => {
  button.onclick = () => {
    clearPending();
    description.value = examples[button.dataset.example!];
  };
});
$("roll").onclick = () => {
  clearPending();
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  seed.value = String(random % 1_000_000_000);
};
sizeSelect.onchange = async () => {
  if (busy || simulationBusy || sizeSelect.value === mapSize) {
    sizeSelect.value = mapSize;
    return;
  }
  const url = new URL(location.href);
  url.searchParams.set("size", sizeSelect.value);
  resetControls();
  followRoad(false);
  await settleWalking();
  location.replace(url.href);
};
$("explore").onclick = () => {
  if (explorer) {
    setView("explore");
    canvas.focus({ preventScroll: true });
  }
};
$("god").onclick = () => {
  if (explorer) setView("god");
};
$("atlas").onclick = () => {
  if (frame) setView("atlas");
};
$("zoom-out").onclick = () => {
  if (explorer) stage.dataset.tilePixels = String(explorer.zoom(-1));
};
$("zoom-in").onclick = () => {
  if (explorer) stage.dataset.tilePixels = String(explorer.zoom(1));
};
$("reset").onclick = () => setView("explore");
destinationMenu.onfocus = listDestinations;
destinationMenu.onchange = () => {
  const value = destinationMenu.value;
  if (shrineGuide?.trail) trackShrine();
  selectedStop =
    value === "castle" || value === "vault" ? simulation?.realm?.[value] : value ? stops[Number(value)] : undefined;
  if (view === "atlas") setView("god");
  updateRoadGuide();
};

function currentSite() {
  const sites = simulation?.realm,
    pos = explorer?.position();
  if (!sites || !pos) return;
  const tile = cellAt(pos.x, pos.z);
  if (nearby(sites.castle, tile, COLUMNS)) return sites.castle;
  if (nearby(sites.vault, tile, COLUMNS)) return sites.vault;
}

async function realmAction(action: RealmAction) {
  if (!simulation || !session || simulationBusy || busy || saveConflict) throw Error("World save unavailable.");
  simulationBusy = true;
  generate.disabled = true;
  resetControls();
  try {
    await session.act(action);
    director?.plan(combat?.encounters.shards ?? 0);
    guide = undefined;
    lastStart = -1;
    updateRoadGuide();
    explorer?.updateSimulation(simulation);
    $("simulation-status").textContent = simulation.state.events.at(-1)!.text;
    $("simulation-status").dataset.error = "false";
  } catch (error) {
    $("simulation-status").textContent = error instanceof Error ? error.message : "Could not save your choice.";
    $("simulation-status").dataset.error = "true";
    saveConflict = $("simulation-status").textContent.includes("Another tab saved");
    throw error;
  } finally {
    generate.disabled = false;
    simulationBusy = false;
    updateSimulationPanel();
  }
}

async function visitSite(site?: Site) {
  if (explorer?.expedition.location) return;
  if (!simulation?.realm || !site || busy || simulationBusy || questEnabled || saveConflict) return;
  resetControls();
  followRoad(false);
  await settleWalking();
  if (simulationBusy || saveConflict || hallDialog.open) return;
  const hall = simulation.realm[site];
  setView("explore");
  stage.scrollIntoView({ block: "nearest" });
  canvas.focus({ preventScroll: true });
  if (currentSite() === hall && !simulation.blocked(hall.tile)) {
    enterHall(hall, simulation, realmAction);
  } else {
    if (shrineGuide?.trail) trackShrine();
    selectedStop = hall;
    destinationMenu.value = site;
    updateRoadGuide();
  }
}

$("to-castle").onclick = () => void visitSite("castle");
$("to-vault").onclick = () => void visitSite("vault");
$("enter-site").onclick = () => void visitSite(currentSite()?.site);
$("pave").onclick = async () => {
  if (explorer?.expedition.location) return;
  if (!simulation?.state.realm || !simulation.state.journey || questEnabled || busy || simulationBusy || saveConflict)
    return;
  resetControls();
  await settleWalking();
  setView("explore");
  const lift = simulation.state.realm.paving.includes(simulation.state.journey.tile);
  await realmAction({ kind: lift ? "lift" : "pave" }).catch(() => {
    /* Reported in the simulation panel. */
  });
};
$("quest-toggle").onclick = () => {
  questEnabled = !questEnabled;
  document.body.dataset.quest = questEnabled ? "on" : "off";
  $("quest-toggle").setAttribute("aria-pressed", String(questEnabled));
  $("quest-toggle").textContent = `Courier quest · ${questEnabled ? "on" : "off"}`;
  explorer?.showQuest(questEnabled);
  updateRoadGuide();
  if (!questEnabled) shop.close();
  updateSimulationPanel();
};
$("world-speed").onchange = () => worldClock.reset();
$("journey-interact").onclick = () => void openShop();
$("interact-map").onclick = () => void openShop();
$("close-shop").onclick = () => shop.close();
shop.addEventListener("close", resetControls);
$("shop-action").onclick = async () => {
  if (!session || !simulation || simulationBusy || saveConflict) return;
  simulationBusy = true;
  generate.disabled = true;
  resetControls();
  $<HTMLButtonElement>("shop-action").disabled = true;
  try {
    $("shop-dialogue").textContent = await session.interact();
    await session.persist();
    updateRoadGuide();
  } catch (error) {
    $("shop-dialogue").textContent = error instanceof Error ? error.message : "The interaction could not be saved.";
    saveConflict = $("shop-dialogue").textContent.includes("Another tab saved");
  } finally {
    simulationBusy = false;
    generate.disabled = false;
    updateSimulationPanel();
  }
};
$("journey-rest").onclick = async () => {
  await settleWalking();
  await runSimulation(1);
};
$("journey-route").onclick = async () => {
  await settleWalking();
  if (!questEnabled || simulationBusy) return;
  updateRoadGuide();
  $("journey-message").textContent = roadMessage;
};
$("advance-hour").onclick = () => void runSimulation(1);
$("advance-six").onclick = () => void runSimulation(6);
$("visit-flood").onclick = () => {
  setView("god");
  explorer?.visitFlood();
  stage.scrollIntoView({ block: "nearest" });
};
$("courier-crossing").onclick = () => void runSimulation(0, "crossing");
$("courier-detour").onclick = () => void runSimulation(0, "detour");
$("courier-wait").onclick = () => void runSimulation(1, "wait");
$("export-simulation").onclick = () => {
  if (!session || simulationBusy) return;
  const url = URL.createObjectURL(session.export());
  const link = document.createElement("a");
  link.href = url;
  link.download = `waylore-${simulation?.map.seed}-weather-story.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
$("fit-world").onclick = () => {
  if (!explorer) return;
  setView("god");
  stage.dataset.tilePixels = String(explorer.fitWorld(canvas.clientWidth, canvas.clientHeight));
};
$("overview").onclick = () => $("fit-world").click();
$("drainage").onclick = () => {
  if (explorer && view === "god") $("drainage").setAttribute("aria-pressed", String(explorer.toggleDrainage()));
};
$<HTMLSelectElement>("visit-biome").onchange = event => {
  const select = event.currentTarget as HTMLSelectElement;
  if (!explorer || select.value === "") return;
  setView("god");
  explorer.visitBiome(Number(select.value));
  select.value = "";
  stage.scrollIntoView({ block: "nearest" });
};
$("visit-valley").onclick = () => {
  if (!explorer) return;
  setView("god");
  explorer.visitValley();
  stage.scrollIntoView({ block: "nearest" });
};
save.onclick = async () => {
  if (!map) return;
  const native = map;
  const mapOptions = map.options.map;
  const viewOnly = mapOptions.viewOnly;
  save.disabled = true;
  try {
    delete mapOptions.viewOnly;
    const contents = await native.Services.Save.prepareMapData();
    const object = URL.createObjectURL(new Blob([contents], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = object;
    link.download = `waylore-${native.options.map.seed}.map`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(object), 30_000);
  } catch (error) {
    status(error instanceof Error ? error.message : "Could not save the Azgaar map.", true);
  } finally {
    mapOptions.viewOnly = viewOnly;
    save.disabled = false;
  }
};

const movement: Record<string, string> = {
  w: "w",
  a: "a",
  s: "s",
  d: "d",
  arrowup: "w",
  arrowleft: "a",
  arrowdown: "s",
  arrowright: "d"
};
window.addEventListener("keydown", event => {
  if (explorer?.photo.active) {
    photos.key(event);
    return;
  }
  if (questDialog.open) {
    if (event.key.toLowerCase() === "l" && !event.repeat && !event.ctrlKey && !event.metaKey) questDialog.close();
    return;
  }
  if (mapDialog.open) {
    if (
      event.key.toLowerCase() === "m" &&
      !event.repeat &&
      !event.ctrlKey &&
      !event.metaKey &&
      !(event.target instanceof HTMLInputElement)
    )
      mapDialog.close();
    return;
  }
  if (shrineDialog.open) {
    if (event.key.toLowerCase() === "h" && !event.repeat) shrineDialog.close();
    return;
  }
  if (fieldGuide.open) {
    if (event.key.toLowerCase() === "p" && !event.repeat && !event.ctrlKey && !event.metaKey) fieldGuide.close();
    return;
  }
  if (hallDialog.open || branches.open || shop.open || censusDialog.open) return;
  if (event.target instanceof Node && designForm.contains(event.target)) return;
  if (
    view === "explore" &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !(event.target instanceof HTMLInputElement) &&
    !(event.target instanceof HTMLTextAreaElement) &&
    !(event.target instanceof HTMLSelectElement)
  ) {
    if (event.key.toLowerCase() === "k" && explorer?.in3D) {
      event.preventDefault();
      if (!event.repeat) $("open-photo").click();
      return;
    }
    if (event.key.toLowerCase() === "v" || (event.key === "Escape" && document.body.hasAttribute("data-scenic"))) {
      event.preventDefault();
      if (!event.repeat) scenic(!document.body.hasAttribute("data-scenic"));
      return;
    }
    if (event.key.toLowerCase() === "l") {
      event.preventDefault();
      if (!event.repeat) openQuests();
      return;
    }
    if (["t", "g"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      if (!event.repeat) travel(event.key.toLowerCase() === "g");
      return;
    }
    if (explorer?.expedition.location && ["m", "e"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      if (!event.repeat) {
        if (event.key.toLowerCase() === "m") openTrailMap();
        else if (questPanel?.quests.ready) openQuests();
        else if (explorer.expedition.book.readable(explorer.expedition.location)) openTrailMap(true);
      }
      return;
    }
    if (
      explorer?.expedition.location &&
      ["b", "h"].includes(event.key.toLowerCase()) &&
      !(event.key === " " && event.target instanceof HTMLButtonElement)
    )
      return;
    const action: Record<string, string> = {
      " ": "cast",
      f: "slam",
      x: "fusion",
      j: "choices",
      p: "powers",
      h: "shrines",
      shift: "dodge",
      q: "rotate-left",
      r: "rotate-right"
    };
    const id = action[event.key.toLowerCase()];
    if (id && !(event.key === " " && event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      if (!event.repeat) $(id).click();
      return;
    }
  }
  if (event.key === "Escape") stopTour();
  if (
    ["e", "b"].includes(event.key.toLowerCase()) &&
    !event.repeat &&
    view === "explore" &&
    !(event.target instanceof HTMLInputElement) &&
    !(event.target instanceof HTMLTextAreaElement) &&
    !(event.target instanceof HTMLSelectElement)
  ) {
    event.preventDefault();
    if (event.key.toLowerCase() === "b") {
      if (!$("pave").hidden && !questEnabled) $("pave").click();
    } else if (!$("claim-shrine").hidden) $("claim-shrine").click();
    else if (questEnabled) void openShop();
    else void visitSite(currentSite()?.site);
    return;
  }
  const key = movement[event.key.toLowerCase()];
  if (
    !key ||
    view === "atlas" ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement
  )
    return;
  event.preventDefault();
  stopTour();
  if (view === "explore" && event.target instanceof HTMLButtonElement) canvas.focus({ preventScroll: true });
  if (!event.repeat && !playPaused()) keys.press(event.code || event.key.toLowerCase(), key);
});
window.addEventListener("keyup", event => {
  keys.release(event.code || event.key.toLowerCase());
});
window.addEventListener("blur", resetControls);
stage.addEventListener("pointerdown", event => {
  if (
    event.target !== canvas ||
    (view !== "god" && !(view === "explore" && explorer?.in3D)) ||
    event.button !== 0 ||
    drag
  )
    return;
  stopTour();
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
stage.addEventListener("pointermove", event => {
  if (event.target !== canvas || !explorer) return;
  if (drag?.id === event.pointerId) {
    if (view === "god") explorer.pan(drag.x - event.clientX, drag.y - event.clientY);
    else if (view === "explore")
      explorer.look(
        (event.clientX - drag.x) / Math.min(1000, canvas.clientWidth),
        (event.clientY - drag.y) / canvas.clientHeight
      );
    drag.x = event.clientX;
    drag.y = event.clientY;
  }
  if (view !== "god") return;
  const rect = canvas.getBoundingClientRect();
  explorer.pointAt(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
});
stage.addEventListener("lostpointercapture", event => {
  if (drag?.id === event.pointerId) drag = undefined;
});
stage.addEventListener(
  "wheel",
  event => {
    if (event.target !== canvas || view === "atlas" || !explorer || !event.deltaY || event.ctrlKey) return;
    stopTour();
    event.preventDefault();
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const x = event.clientX - left,
      y = event.clientY - top;
    stage.dataset.tilePixels = String(explorer.zoomAt(event.deltaY > 0 ? -1 : 1, x, y, width, height));
    explorer.pointAt(x, y, width, height);
  },
  { passive: false }
);
document.querySelectorAll<HTMLButtonElement>("[data-key]").forEach(button => {
  const key = button.dataset.key!;
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0 || playPaused()) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    keys.press(event.pointerId, key);
  });
  button.addEventListener("pointermove", event => {
    if (!button.hasPointerCapture(event.pointerId) || playPaused()) return;
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>("[data-key]");
    if (over?.dataset.key) keys.slide(event.pointerId, over.dataset.key);
  });
  button.addEventListener("lostpointercapture", event => keys.release(event.pointerId));
  button.addEventListener("click", event => {
    if (!event.detail && !playPaused()) keys.press(key, key, true);
  });
});

function playPaused() {
  return (
    document.hidden ||
    !loading.hidden ||
    busy ||
    saveConflict ||
    (simulationBusy && (!backgroundTurn || pendingWalk.length >= JOURNEY_DEFAULTS.tilesPerHour)) ||
    shop.open ||
    hallDialog.open ||
    branches.open ||
    censusDialog.open ||
    fieldGuide.open ||
    mapDialog.open ||
    questDialog.open ||
    explorer?.photo.active ||
    shrineDialog.open ||
    (document.body.hasAttribute("data-journal") &&
      (narrow.matches || (builder.open && designForm.contains(document.activeElement))))
  );
}

let last = 0;
const perf = $("performance");
perf.hidden = !new URLSearchParams(location.search).has("performance");
function animate(time: number): void {
  // Give the browser a paint before the first WebGL draw compiles the scene.
  if (!loading.hidden && explorer?.in3D && view === "explore" && !loading.dataset.lighting) {
    loading.dataset.lighting = "true";
    loading.textContent = "Lighting the landscape…";
    requestAnimationFrame(animate);
    return;
  }
  const paused = playPaused();
  if (!perf.hidden) {
    if (paused || !last || view === "atlas" || !explorer) meter.reset();
    else {
      const sample = meter.sample(time - last);
      if (sample)
        perf.textContent = `${sample.fps} fps · p95 ${sample.p95} ms · longest ${sample.longest} ms · weather ${session?.weatherThread ?? "loading"} · ${explorer.renderStatus}`;
    }
  }
  const elapsed = last ? Math.max(0, Math.min(0.5, (time - last) / 1000)) : 0;
  last = time;
  if (
    worldClock.tick(
      elapsed,
      Number($<HTMLSelectElement>("world-speed").value),
      Boolean(simulation && !paused && !simulationBusy && !pendingWalk.length)
    )
  )
    void runSimulation(1, undefined, true);
  if (view !== "atlas" && explorer && canvas.clientWidth && canvas.clientHeight) {
    if (paused) {
      playClock.reset();
      explorer.stop();
      combat?.encounters.cancelInput();
    }
    if (censusDialog.open && following) followRoad(false);
    updateTour(explorer, elapsed);
    if (following && (keys.size || saveConflict || document.hidden || shop.open || hallDialog.open || branches.open))
      followRoad(false);
    if (following) updateRoadGuide();
    const player = explorer;
    const battle = view === "explore" ? combat : undefined;
    battle?.encounters.travel(player.expedition);
    const quests = questPanel?.quests;
    if (
      quests?.walking &&
      (keys.size || !battle || !player.expedition.location || dangerAt(player.expedition.location))
    )
      quests.stopWalking();
    const dt = playClock.advance(
      paused ? 0 : elapsed,
      step => {
        const trail = quests?.walking ? quests.stride(step) : undefined;
        const motion = trail ?? keys.motion(player.bearing);
        keys.advance(step);
        const forward = following ? -Math.trunc(nextStep / COLUMNS) : motion.forwards;
        const right = following ? nextStep % COLUMNS : motion.sideways;
        player.move(step, forward, right, following || !!trail);
        if (battle) {
          if (player.expedition.location) battle.encounters.travel(player.expedition);
          battle.tick(step, player.combatPosition());
        }
        if (following) {
          if (player.feedback) followRoad(false);
          else updateRoadGuide();
        }
        return battle?.encounters.impact;
      },
      reducedMotion
    );
    const location = player.combatPosition();
    const dodge = battle?.refresh(location, time) ?? false;
    if (sound.enabled && battle && simulation) {
      const weather = player.expedition.location ? undefined : simulation.weatherAt(cellAt(location.x, location.z));
      const trip = player.expedition;
      const bell =
        trip.location && trip.book.bell(trip.location, player.in3D ? (player.cameraBearing * Math.PI) / 2 : 0);
      sound.update(battle.encounters, weather, simulation.state.hour, paused, { dodge, step: player.footstep(), bell });
    }
    player.draw(dt, canvas.clientWidth, canvas.clientHeight, reducedMotion, paused ? 0 : elapsed);
    if (view === "explore") cameraControls();
    const walked = explorer.takeWalkedTiles();
    if (simulation?.state.journey) pendingWalk.push(...walked);
    if (
      simulation?.state.journey &&
      !paused &&
      !simulationBusy &&
      (pendingWalk.length + simulation.state.journey.remainder >= JOURNEY_DEFAULTS.tilesPerHour ||
        (pendingWalk.length && !following && !keys.size && !battle?.encounters.dodgeTime))
    )
      void flushWalking();
    const trip = view === "explore" ? explorer.expedition.location : undefined;
    const position = trip
      ? { ...trip, biome: explorer.expedition.field.at(trip.x, trip.z).biome }
      : explorer.position();
    updateRoadGuide();
    updateJourneyHud();
    const inspection = explorer.inspection();
    if (explorer.in3D) compass.draw(explorer.cameraBearing);
    const plan = explorer.expedition.field.terrain.blueprint;
    const biome = inspection
      ? "God mode"
      : plan && position.biome
        ? regionNames[regionAt(plan, position.x, position.z)]
        : (landNames[position.biome] ?? "Countryside");
    if ($("biome").textContent !== biome) $("biome").textContent = biome;
    const coord = `${Math.floor(inspection?.x ?? position.x)}, ${Math.floor(inspection?.z ?? position.z)}`;
    if ($("position").textContent !== coord) $("position").textContent = coord;
    if (inspection) {
      const readout = `Elevation ${inspection.height.toFixed(1)} · ${inspection.catchment} upstream tiles · surface ${(inspection.surface * 1000).toFixed(0)} mm · soil ${(inspection.soil * 1000).toFixed(0)} mm · groundwater ${(inspection.groundwater * 1000).toFixed(0)} mm · snow ${(inspection.snow * 1000).toFixed(0)} mm`;
      if ($("drainage-readout").textContent !== readout) $("drainage-readout").textContent = readout;
    }
    if (trip) {
      const height = explorer.expedition.field.height(trip.x, trip.z);
      const text = `Elevation ${Math.round(Math.max(0, height) * METRES_PER_TILE)} m · Chunk ${chunkOf(trip.x)}, ${chunkOf(trip.z)}`;
      if ($("local-weather").textContent !== text) $("local-weather").textContent = text;
    } else if (simulation) {
      const i = Math.floor(inspection?.z ?? position.z) * COLUMNS + Math.floor(inspection?.x ?? position.x);
      const weather = simulation.weatherAt(i);
      const forecast = [1, 2, 3]
        .map(hour => `${Math.round(simulation!.weatherAt(i, simulation!.state.hour + hour).chance * 100)}%`)
        .join(" / ");
      const text = `${weather.temperature.toFixed(0)}°C · rain ${(weather.rain * 1000).toFixed(1)} mm/h · next 3h rain chance ${forecast}`;
      if ($("local-weather").textContent !== text) $("local-weather").textContent = text;
    }
    miniCursor.style.left = `${((inspection?.cameraX ?? position.x) * 100) / COLUMNS}%`;
    miniCursor.style.top = `${((inspection?.cameraZ ?? position.z) * 100) / ROWS}%`;
  }
  if (!loading.hidden && explorer) {
    loading.hidden = true;
    last = 0;
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

const intro = $("intro");
let introClosed = false;
function closeIntro(): void {
  if (introClosed) return;
  introClosed = true;
  intro.dataset.exit = "true";
  setTimeout(() => intro.remove(), 900);
}
setTimeout(closeIntro, 2800);
intro.addEventListener("click", closeIntro);
window.addEventListener("keydown", closeIntro, { once: true });

busy = true;
generate.disabled = true;
const previous = new URLSearchParams(location.search).has("legacy") ? undefined : savedWorld();
if (previous && !previous.wildlands) landscape.value = "original";
if (previous?.story) description.value = previous.story;
seed.value = String(previous?.seed ?? starter.seed);
status("Loading the generated world…");
loadWorld(previous ?? starter)
  .catch(async error => {
    if (previous) {
      try {
        await loadWorld(starter);
        seed.value = String(starter.seed);
        return;
      } catch {
        // Surface the original failure below.
      }
    }
    status(error instanceof Error ? error.message : "Could not open Azgaar.", true);
    loading.textContent = $("status").textContent;
    toggleJournal(true);
  })
  .finally(() => {
    busy = false;
    generate.disabled = false;
    updateSimulationPanel();
  });
