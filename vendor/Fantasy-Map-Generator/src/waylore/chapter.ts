import { ensureEl as el } from "@/utils/node-utils";
import {
  endings,
  HALL_HEIGHT,
  HALL_WIDTH,
  type Hall,
  hallPath,
  nearby,
  type RealmAction,
  type RealmState,
  stone
} from "./realm";
import type { WorldSimulation } from "./simulation";

export const hallDialog = el<HTMLDialogElement>("hall");
export const branches = el<HTMLDialogElement>("branches");
const canvas = el<HTMLCanvasElement>("rooms");
const actions = el("hall-actions");
const info = el("hall-info");

function chapterGoal(state: RealmState, world: WorldSimulation) {
  if (state.seal === "sealed")
    return `Find the rain seal in ${world.realm!.vault.name}. Mine three stones for the towns or leave them buried.`;
  if (state.seal === "carried") return `Carry the seal to the throne in ${world.realm!.castle.name}.`;
  return endings[state.seal];
}

export function updateChapter(world: WorldSimulation, disabled: boolean) {
  const state = world.state.realm,
    sites = world.realm,
    player = world.state.journey;
  el("chapter").hidden = !sites;
  if (!state || !sites || !player) return;
  el("chapter-goal").textContent = chapterGoal(state, world);
  el("branch-progress").textContent = `${chapterGoal(state, world)} You have ${stone(state)} of 3 stones.`;
  for (const site of [sites.castle, sites.vault]) {
    const button = el<HTMLButtonElement>(`to-${site.site}`);
    const place = site.site === "castle" ? "castle" : "dungeon";
    const here = nearby(site, player.tile, world.map.columns);
    button.textContent = here ? (world.blocked(site.tile) ? "Flooded " : "Enter ") + place : `Find ${place}`;
    button.disabled = disabled || (here && world.blocked(site.tile));
    button.title = site.name;
  }
  const paved = state.paving.includes(player.tile);
  const build = el<HTMLButtonElement>("pave");
  build.hidden = !paved && !stone(state);
  build.textContent = paved ? "Reclaim block · B" : `Raise road · B · ${stone(state)}/3 stones`;
  build.disabled = disabled || !world.map.roads[player.tile];
  el("cart").textContent =
    `Trade cart ${state.waiting ? "waiting for water to recede" : `to ${state.direction === 1 ? world.map.journey!.destination.name : world.map.journey!.origin.name}`} · ${state.deliveries} deliveries`;
  for (const node of branches.querySelectorAll<HTMLElement>("[data-node]")) {
    const key = node.dataset.node;
    node.classList.toggle(
      "taken",
      key === "vault" || key === state.seal || (key === "carried" && ["crown", "causeway"].includes(state.seal))
    );
  }
}

el("choices").onclick = () => branches.showModal();
el("close-branches").onclick = () => branches.close();
el("leave-hall").onclick = () => hallDialog.close();

function drawHall(hall: Hall, state: RealmState, player: number) {
  const ctx = canvas.getContext("2d")!;
  const castle = hall.site === "castle",
    unit = canvas.width / HALL_WIDTH;
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const center = (cell: number) => [((cell % HALL_WIDTH) + 0.5) * unit, (Math.floor(cell / HALL_WIDTH) + 0.5) * unit];
  function glow(x: number, y: number, color: string, r: number) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "#00000000");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  rect(0, 0, canvas.width, canvas.height, castle ? "#19181d" : "#090f17");
  hall.floor.forEach((floor, i) => {
    const [cx, cy] = center(i),
      x = cx - unit / 2,
      y = cy - unit / 2;
    if (floor) {
      rect(
        x,
        y,
        unit - 1,
        unit - 1,
        castle ? ["#575048", "#62584a", "#62534d"][i % 3] : ["#2e4044", "#354649", "#313d44"][i % 3]
      );
      if (castle && i % HALL_WIDTH === 15) {
        rect(x, y, unit, unit, "#833339");
        for (const dx of [2, 17]) rect(x + dx, y, 1, unit, "#cc9257");
      }
      if (!hall.floor[i - HALL_WIDTH]) rect(x, y, unit, 5, "#0a101655");
    } else if (hall.floor[i + HALL_WIDTH]) {
      rect(x, y + 3, unit - 1, unit - 4, castle ? "#897763" : "#475460");
      rect(x, y + 3, unit - 1, 3, castle ? "#b5a687" : "#687987");
      rect(x, y + 10, unit, 2, "#18202b66");
      if (i % 5 === 1) {
        glow(cx, cy, "#ff9d3977", 45);
        rect(cx - 2, cy - 1, 4, 9, "#422821");
        rect(cx - 3, cy - 5, 6, 6, "#ff9438");
        rect(cx - 1, cy - 8, 3, 7, "#fff4a0");
      }
    }
  });
  const [gx, gy] = center(hall.entry);
  for (let n = 0; n < 4; n++) rect(gx - 8 + n, gy + 1 + n * 4, 16 - n * 2, 3, "#bdac88");
  for (const vein of hall.veins) {
    const [x, y] = center(vein);
    if (state.mined.includes(vein)) {
      rect(x - 6, y, 12, 4, "#15242a");
      continue;
    }
    glow(x, y, "#ffc24970", 32);
    rect(x - 9, y, 17, 7, "#90633e");
    rect(x - 5, y - 6, 9, 11, "#f4b757");
    rect(x + 3, y - 3, 5, 7, "#ffdd80");
    rect(x - 5, y - 6, 5, 4, "#fff4b7");
  }
  const [ax, ay] = center(hall.altar);
  rect(ax - 11, ay - 5, 22, 14, "#988673");
  rect(ax - 9, ay - 3, 18, 8, "#524456");
  if (castle) {
    rect(ax - 9, ay - 19, 18, 22, "#d6a25c");
    rect(ax - 6, ay - 16, 12, 17, "#94394a");
    glow(ax, ay, "#ffb23b55", 70);
    for (const dx of [-9, -1, 7]) rect(ax + dx, ay - 23, 3, 6, "#fee394");
  } else if (state.seal === "sealed") {
    glow(ax, ay, "#44e5ffb0", 65);
    for (let i = -9; i <= 9; i++)
      rect(ax - 6 + Math.abs(i) * 0.6, ay - 10 + i, 12 - Math.abs(i) * 1.2, 1, i < 0 ? "#bafbff" : "#31cfe9");
  }
  const [x, y] = center(player);
  glow(x, y, "#fff9b04a", 54);
  rect(x - 8, y + 5, 16, 5, "#1b2024");
  rect(x - 6, y - 6, 12, 13, "#cf5637");
  rect(x - 4, y - 13, 8, 8, "#ffcf89");
  rect(x - 7, y - 16, 14, 5, "#6b3521");
  rect(x - 5, y - 18, 10, 3, "#ab6540");
  rect(x + 3, y - 3, 4, 10, "#ffd693");
}

export function enterHall(hall: Hall, world: WorldSimulation, perform: (action: RealmAction) => Promise<void>) {
  let cell = hall.entry,
    working = false;
  const castle = hall.site === "castle";
  el("hall-title").textContent = hall.name;
  el("hall-story").textContent = castle
    ? "The keeper waits by the red throne. Bring the seal here to quiet the rains, or bring three stones too and raise the trade road."
    : "The old miners hid the rain seal beyond the galleries. Gold marks riverstone. Blue marks the seal.";
  function button(label: string, action: RealmAction, disabled = false) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "secondary";
    b.textContent = label;
    b.disabled = disabled;
    b.onclick = async () => {
      if (working) return;
      working = true;
      try {
        await perform(action);
        render();
      } catch (error) {
        info.textContent = error instanceof Error ? error.message : "Could not save your choice.";
      } finally {
        working = false;
      }
    };
    actions.append(b);
  }
  function render() {
    const state = world.state.realm!;
    drawHall(hall, state, cell);
    actions.replaceChildren();
    const pack = `${stone(state)}/3 stones`;
    info.textContent = `${pack} · Tap a floor tile to walk, or use WASD or arrows.`;
    if (hall.veins.includes(cell) && !state.mined.includes(cell)) {
      button("Mine riverstone", { kind: "mine", cell });
    }
    if (state.seal !== "sealed" && state.seal !== "carried") {
      info.textContent = endings[state.seal];
    } else if (cell === hall.altar) {
      if (castle && state.seal === "carried") {
        info.textContent = `${pack} · Final choice. The keeper will cut local rainfall by 60%. Three unused stones raise the trade road instead.`;
        button("Give seal to keeper", { kind: "crown", cell });
        button("Build causeway · 3 stones", { kind: "causeway", cell }, stone(state) !== 3);
      } else if (!castle && state.seal === "sealed") {
        info.textContent = `${pack} · Breaking the seal ends this chapter and increases local precipitation by 80%. Carry it to the castle for another choice.`;
        button("Carry seal", { kind: "take", cell });
        button("Break seal permanently", { kind: "storm", cell });
      } else info.textContent = chapterGoal(state, world);
    } else if (hall.veins.includes(cell) && state.mined.includes(cell)) {
      info.textContent = `${pack} · This vein is empty. Use B on a road to place or reclaim a block.`;
    }
  }
  let trail: number[] = [];
  const timer = window.setInterval(() => {
    if (!trail.length || working) return;
    cell = trail.shift()!;
    render();
  }, 55);
  canvas.onclick = event => {
    if (working) return;
    const target =
      Math.floor((event.offsetY * HALL_HEIGHT) / canvas.clientHeight) * HALL_WIDTH +
      Math.floor((event.offsetX * HALL_WIDTH) / canvas.clientWidth);
    // The crown and floating seal extend into the tile above the pedestal.
    trail = hallPath(hall, cell, target === hall.altar - HALL_WIDTH ? hall.altar : target).slice(1);
  };
  const moves: Record<string, number> = {
    w: -HALL_WIDTH,
    arrowup: -HALL_WIDTH,
    s: HALL_WIDTH,
    arrowdown: HALL_WIDTH,
    a: -1,
    arrowleft: -1,
    d: 1,
    arrowright: 1
  };
  hallDialog.onkeydown = event => {
    const shift = moves[event.key.toLowerCase()];
    if (!shift || working) return;
    event.preventDefault();
    trail = [];
    if (hall.floor[cell + shift]) {
      cell += shift;
      render();
    }
  };
  hallDialog.onclose = () => {
    window.clearInterval(timer);
    actions.replaceChildren();
    canvas.onclick = hallDialog.onkeydown = hallDialog.onclose = null;
  };
  render();
  hallDialog.showModal();
  canvas.focus();
}
