import type { WayloreControls } from "@/services/waylore-generation";
import { DEFAULT_TILE_PIXELS, Explorer } from "./explorer";
import { JOURNEY_DEFAULTS, journeyGoal, planJourney, roadPath } from "./journey";
import { type TravelChoice, type TurnAudit, type WeatherMode, WorldSimulation } from "./simulation";
import { SimulationSession } from "./simulation-session";
import {
  COLUMNS,
  landColor,
  type NativeMap,
  nativeWorldHash,
  ROWS,
  riverColor,
  sampleNativeWorld,
  type Terrain,
  terrainAudit
} from "./terrain";
import { WorldClock } from "./weather";

interface Design {
  title: string;
  seed: number;
  controls: WayloreControls;
  reason: string;
  run?: string;
}

const starter: Design = {
  title: "The Alder Reach",
  seed: 31821,
  controls: { template: "highIsland", relief: 0.5, precipitation: 120, equator: 18, pole: -28 },
  reason: "The dominant mountain region calls for high relief."
};
const examples: Record<string, string> = {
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
const description = $<HTMLTextAreaElement>("description");
const seed = $<HTMLInputElement>("seed");
const generate = $<HTMLButtonElement>("generate");
const save = $<HTMLButtonElement>("save");
const miniCursor = $("mini-cursor");
const keys = new Set<string>();
let canvas = $<HTMLCanvasElement>("world");
let explorer: Explorer | undefined;
let simulation: WorldSimulation | undefined;
let session: SimulationSession | undefined;
let simulationBusy = false;
let saveConflict = false;
let pendingWalk: number[] = [];
let questEnabled = false;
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
      context.fillStyle =
        terrain.water[i] === 1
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
  $("reason").textContent = design.reason;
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

function updateJourneyHud(): void {
  if (!questEnabled) {
    $("objective-hud").textContent = "Free exploration";
    $("movement-feedback").textContent =
      explorer?.feedback || "Explore on foot or open Whole world to pan across the map";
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
  const distance = Math.hypot(dx, dz);
  const direction = [dz < -2 ? "north" : dz > 2 ? "south" : "", dx < -2 ? "west" : dx > 2 ? "east" : ""]
    .filter(Boolean)
    .join("-");
  const text =
    journey.phase === "complete" ? "Journey complete" : `${goal.name} · ${Math.ceil(distance)} tiles ${direction}`;
  if ($("objective-hud").textContent !== text) $("objective-hud").textContent = text;
  const prompt =
    distance <= JOURNEY_DEFAULTS.interactionRadius
      ? "Press E or Enter shop to talk"
      : explorer.feedback || "Follow the gold road guide to your destination";
  if ($("movement-feedback").textContent !== prompt) $("movement-feedback").textContent = prompt;
  $<HTMLButtonElement>("journey-interact").disabled =
    distance > JOURNEY_DEFAULTS.interactionRadius || simulationBusy || busy || saveConflict;
  $("interact-map").hidden = distance > JOURNEY_DEFAULTS.interactionRadius || view !== "explore";
  $<HTMLButtonElement>("interact-map").disabled = simulationBusy || busy || saveConflict;
}

async function flushWalking(): Promise<void> {
  if (!session || !simulation || !explorer || simulationBusy || !pendingWalk.length || busy || saveConflict) return;
  simulationBusy = true;
  generate.disabled = true;
  const tiles = pendingWalk.splice(
    0,
    Math.min(4, JOURNEY_DEFAULTS.tilesPerHour - (simulation.state.journey?.remainder ?? 0))
  );
  updateSimulationPanel();
  try {
    const changed = await session.walk(
      tiles,
      view === "god" ? ($<HTMLSelectElement>("weather-mode").value as WeatherMode) : "seasonal"
    );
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
    keys.clear();
  } finally {
    simulationBusy = false;
    generate.disabled = false;
    updateSimulationPanel();
  }
}

async function openShop(): Promise<void> {
  if (!questEnabled) return;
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
  keys.clear();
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
  if (!simulation) return;
  const state = simulation.state;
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
    if (!questEnabled && !["closed", "reopened", "flood", "roads_reopened"].includes(event.kind)) continue;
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

async function runSimulation(hours: number, choice?: TravelChoice): Promise<void> {
  if (!simulation || !session || !explorer || simulationBusy || saveConflict || busy) return;
  simulationBusy = true;
  generate.disabled = true;
  updateSimulationPanel();
  keys.clear();
  const output = $("simulation-status");
  output.dataset.error = "false";
  output.textContent = "Advancing weather and water…";
  let audit: TurnAudit | undefined;
  try {
    if (choice) {
      await session.choose(choice);
    }
    const mode = view === "god" ? ($<HTMLSelectElement>("weather-mode").value as WeatherMode) : "seasonal";
    for (let turn = 0; turn < hours; turn++) {
      audit = await session.advance(mode);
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
      simulationBusy = false;
      generate.disabled = false;
      updateSimulationPanel(audit);
    }
  }
}

function setView(next: View): void {
  if (view !== next) {
    explorer?.setGodMode(next === "god");
    $("drainage").setAttribute("aria-pressed", "false");
    drag = undefined;
  }
  view = next;
  document.body.dataset.mode = next;
  updateSimulationPanel();
  stage.dataset.view = next;
  if (explorer) stage.dataset.tilePixels = String(explorer.tileScale);
  canvas.inert = next === "atlas";
  canvas.setAttribute(
    "aria-label",
    next === "god"
      ? "God mode. Drag or use arrow keys to pan, and scroll to zoom."
      : "Top-down terrain. Move with W A S D or arrow keys."
  );
  if (frame) frame.inert = next !== "atlas";
  for (const name of ["explore", "god", "atlas"]) {
    $(name).setAttribute("aria-pressed", String(next === name));
  }
  $("drainage").hidden = next !== "god";
  $("fit-world").hidden = next === "atlas";
  $("reset").hidden = next === "atlas";
  $("drainage-readout").hidden = next !== "god";
  keys.clear();
}

async function loadWorld(design: Design): Promise<void> {
  const candidate = document.createElement("iframe");
  candidate.title = "Generated Azgaar map";
  candidate.inert = true;
  candidate.src = mapURL(design).href;
  stage.append(candidate);
  let committed = false;
  let warning = "";
  try {
    const native = await waitForMap(candidate, design.seed);
    const terrain = sampleNativeWorld(native);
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
    const nextSimulation = new WorldSimulation({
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
    const nextSession = new SimulationSession(nextSimulation, audit.terrainHash);
    try {
      if (!(await nextSession.restore())) {
        await nextSession.record({ hour: 0, action: "start" });
        await nextSession.persist();
      }
    } catch (error) {
      warning = error instanceof Error ? error.message : "Simulation storage is unavailable.";
    }
    const nextCanvas = canvas.cloneNode() as HTMLCanvasElement;
    let nextExplorer: Explorer | undefined;
    try {
      nextExplorer = new Explorer(nextCanvas, terrain);
      nextExplorer.updateSimulation(nextSimulation);
      nextExplorer.restorePlayer();
      if (nextSimulation.state.journey && journey)
        nextExplorer.showRoute(
          roadPath(
            nextSimulation.map,
            nextSimulation.state.journey.tile,
            journeyGoal(journey, nextSimulation.state.journey).tile,
            i => nextSimulation.blocked(i)
          )
        );
    } catch (error) {
      console.warn("Block terrain unavailable:", error);
      warning = error instanceof Error ? error.message : "The 2D explorer could not open this map.";
    }
    explorer = nextExplorer;
    explorer?.showQuest(questEnabled);
    simulation = nextSimulation;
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
    showDesign(design);
    $("living-world").hidden = !explorer;
    $("player-journey").hidden = !simulation.state.journey;
    $<HTMLSelectElement>("weather-mode").value = simulation.state.weather;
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
    setView(explorer ? "god" : "atlas");
    if (explorer) stage.dataset.tilePixels = String(explorer.fitWorld(canvas.clientWidth, canvas.clientHeight));
    document.querySelector<HTMLElement>(".workbench")!.scrollTop = 0;
    worldClock.reset();
    if (design.run) {
      try {
        await request("/waylore/world-audit", { run: design.run, hash });
      } catch {
        warning ||= "World generated. The local audit receipt could not be saved.";
      }
    }
    status(warning || (design.run ? "World generated by Azgaar." : ""));
  } finally {
    if (!committed) candidate.remove();
  }
}

function savedWorld(): Design | undefined {
  try {
    const value: Design | null = JSON.parse(localStorage.getItem("waylore-last-world") || "null");
    const controls = value?.controls;
    if (
      value &&
      controls &&
      names[controls.template] &&
      Number.isInteger(value.seed) &&
      typeof value.title === "string" &&
      typeof value.reason === "string"
    )
      return value;
  } catch {
    // Browser storage is optional.
  }
}

$<HTMLFormElement>("design").addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || simulationBusy) return;
  busy = true;
  generate.disabled = true;
  updateSimulationPanel();
  status("The local model is designing the world…");
  try {
    const design = await request<Design>("/waylore/world", {
      description: description.value.trim(),
      seed: seed.valueAsNumber
    });
    status("Azgaar is generating the world…");
    await loadWorld(design);
    try {
      localStorage.setItem("waylore-last-world", JSON.stringify(design));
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
  button.onclick = () => (description.value = examples[button.dataset.example!]);
});
$("roll").onclick = () => {
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  seed.value = String(random % 1_000_000_000);
};
$("explore").onclick = () => {
  if (explorer) setView("explore");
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
$("quest-toggle").onclick = () => {
  questEnabled = !questEnabled;
  document.body.dataset.quest = questEnabled ? "on" : "off";
  $("quest-toggle").setAttribute("aria-pressed", String(questEnabled));
  $("quest-toggle").textContent = `Optional side quest · ${questEnabled ? "on" : "off"}`;
  explorer?.showQuest(questEnabled);
  if (!questEnabled) shop.close();
  updateSimulationPanel();
};
$("world-speed").onchange = () => worldClock.reset();
$("journey-interact").onclick = () => void openShop();
$("interact-map").onclick = () => void openShop();
$("close-shop").onclick = () => shop.close();
shop.addEventListener("close", () => keys.clear());
$("shop-action").onclick = async () => {
  if (!session || !simulation || simulationBusy || saveConflict) return;
  simulationBusy = true;
  generate.disabled = true;
  keys.clear();
  $<HTMLButtonElement>("shop-action").disabled = true;
  try {
    $("shop-dialogue").textContent = await session.interact();
    await session.persist();
    const journey = simulation.state.journey,
      plan = simulation.map.journey;
    if (journey && plan)
      explorer?.showRoute(
        roadPath(simulation.map, journey.tile, journeyGoal(plan, journey).tile, i => simulation!.blocked(i))
      );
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
  const journey = simulation?.state.journey,
    plan = simulation?.map.journey;
  if (!journey || !plan || !simulation || simulationBusy) return;
  const path = roadPath(simulation.map, journey.tile, journeyGoal(plan, journey).tile, i => simulation!.blocked(i));
  explorer?.showRoute(path);
  $("journey-message").textContent = path.length
    ? `Gold dots follow a currently safe road for ${path.length - 1} tiles. Check again if the river rises.`
    : "No safe connected road is available. Watch the water or rest until conditions improve.";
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
  explorer.visitBiome(Number(select.value));
  select.value = "";
  stage.scrollIntoView({ block: "nearest" });
};
$("visit-valley").onclick = () => {
  if (!explorer) return;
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
  if (
    event.key.toLowerCase() === "e" &&
    !event.repeat &&
    view === "explore" &&
    !(event.target instanceof HTMLInputElement) &&
    !(event.target instanceof HTMLTextAreaElement) &&
    !(event.target instanceof HTMLSelectElement)
  ) {
    event.preventDefault();
    void openShop();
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
  keys.add(key);
});
window.addEventListener("keyup", event => {
  keys.delete(movement[event.key.toLowerCase()]);
});
window.addEventListener("blur", () => keys.clear());
stage.addEventListener("pointerdown", event => {
  if (event.target !== canvas || view !== "god" || event.button !== 0 || drag) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
stage.addEventListener("pointermove", event => {
  if (event.target !== canvas || view !== "god" || !explorer) return;
  if (drag?.id === event.pointerId) {
    explorer.pan(drag.x - event.clientX, drag.y - event.clientY);
    drag.x = event.clientX;
    drag.y = event.clientY;
  }
  const rect = canvas.getBoundingClientRect();
  explorer.pointAt(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
});
stage.addEventListener("lostpointercapture", event => {
  if (drag?.id === event.pointerId) drag = undefined;
});
stage.addEventListener(
  "wheel",
  event => {
    if (event.target !== canvas || view !== "god" || !explorer || !event.deltaY) return;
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
    button.setPointerCapture(event.pointerId);
    keys.add(key);
  });
  button.addEventListener("lostpointercapture", () => keys.delete(key));
  button.addEventListener("click", event => {
    if (event.detail) return;
    keys.add(key);
    setTimeout(() => keys.delete(key), 200);
  });
});

let last = 0;
function animate(time: number): void {
  const elapsed = Math.max(0, Math.min(0.5, (time - last) / 1000));
  const dt = Math.min(0.05, elapsed);
  last = time;
  if (
    worldClock.tick(
      elapsed,
      Number($<HTMLSelectElement>("world-speed").value),
      Boolean(
        simulation && !document.hidden && !busy && !simulationBusy && !saveConflict && !shop.open && !pendingWalk.length
      )
    )
  )
    void runSimulation(1);
  if (view !== "atlas" && explorer && canvas.clientWidth && canvas.clientHeight) {
    const paused = simulationBusy || shop.open || busy;
    const forwards = paused ? 0 : Number(keys.has("w")) - Number(keys.has("s"));
    const sideways = paused ? 0 : Number(keys.has("d")) - Number(keys.has("a"));
    explorer.draw(dt, forwards, sideways, canvas.clientWidth, canvas.clientHeight);
    pendingWalk.push(...explorer.takeWalkedTiles());
    if (
      simulation?.state.journey &&
      !paused &&
      (pendingWalk.length >= 4 || (pendingWalk.length && !forwards && !sideways))
    )
      void flushWalking();
    const position = explorer.position();
    updateJourneyHud();
    const inspection = explorer.inspection();
    const biome = inspection ? "God mode" : (landNames[position.biome] ?? "Countryside");
    if ($("biome").textContent !== biome) $("biome").textContent = biome;
    const coord = `${Math.floor(inspection?.x ?? position.x)}, ${Math.floor(inspection?.z ?? position.z)}`;
    if ($("position").textContent !== coord) $("position").textContent = coord;
    if (inspection) {
      const readout = `Elevation ${inspection.height.toFixed(1)} · ${inspection.catchment} upstream tiles · surface ${(inspection.surface * 1000).toFixed(0)} mm · soil ${(inspection.soil * 1000).toFixed(0)} mm · groundwater ${(inspection.groundwater * 1000).toFixed(0)} mm · snow ${(inspection.snow * 1000).toFixed(0)} mm`;
      if ($("drainage-readout").textContent !== readout) $("drainage-readout").textContent = readout;
    }
    if (simulation) {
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
const previous = savedWorld();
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
  })
  .finally(() => {
    busy = false;
    generate.disabled = false;
    updateSimulationPanel();
  });
