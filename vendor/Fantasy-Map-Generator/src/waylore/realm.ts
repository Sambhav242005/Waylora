import type { JourneyPlan, RoadStop } from "./journey";

export type Site = "castle" | "vault";
export type Ending = "storm" | "crown" | "causeway";
export type RealmAction = { kind: "pave" | "lift" } | { kind: "mine" | "take" | Ending; cell: number };
export interface RealmState {
  mined: number[];
  paving: number[];
  seal: "sealed" | "carried" | Ending;
  cart: number;
  direction: 1 | -1;
  deliveries: number;
  waiting: boolean;
}

export const HALL_WIDTH = 31,
  HALL_HEIGHT = 19;
export const REALM_RULES = { clearance: 0.45, radius: 42, storm: 1.8, crown: 0.4, cartSpeed: 3 };

export interface Hall extends RoadStop {
  site: Site;
  floor: Uint8Array;
  entry: number;
  altar: number;
  veins: number[];
}

export function newRealm(): RealmState {
  return { mined: [], paving: [], seal: "sealed", cart: 0, direction: 1, deliveries: 0, waiting: false };
}

export function stone(state: RealmState): number {
  return state.mined.length - state.paving.length - (state.seal === "causeway" ? 3 : 0);
}

// Nine chambers. The keep has a central aisle and galleries, the vault a winding spanning tree.
function buildHall(site: Site, stop: RoadStop, seed: number): Hall {
  let key = (seed ^ Math.imul(stop.tile + 1, 7919)) >>> 0;
  const roll = (n: number) => {
    key = (Math.imul(key, 1664525) + 1013904223) >>> 0;
    return Math.floor((key / 4294967296) * n);
  };
  const castle = site === "castle";
  const floor = new Uint8Array(HALL_WIDTH * HALL_HEIGHT);
  const centers = Array.from({ length: 9 }, (_, i) => {
    const x = 5 + (i % 3) * 10 + (castle ? 0 : roll(3) - 1);
    const y = 3 + Math.floor(i / 3) * 6;
    const w = castle ? 3 : 1 + roll(3);
    const h = castle ? 2 : 1 + roll(2);
    for (let row = y - h; row <= y + h; row++) floor.fill(1, row * HALL_WIDTH + x - w, row * HALL_WIDTH + x + w + 1);
    return y * HALL_WIDTH + x;
  });
  function connect(a: number, b: number) {
    let cell = centers[a];
    const end = centers[b];
    while (cell % HALL_WIDTH !== end % HALL_WIDTH) {
      cell += Math.sign((end % HALL_WIDTH) - (cell % HALL_WIDTH));
      floor[cell] = 1;
    }
    while (cell !== end) {
      cell += HALL_WIDTH * Math.sign(end - cell);
      floor[cell] = 1;
    }
  }
  if (castle) {
    for (const i of [1, 4, 7]) {
      connect(i, i - 1);
      connect(i, i + 1);
      if (i > 1) connect(i, i - 3);
    }
    for (const i of [0, 2]) connect(i, i + 6);
    for (const i of [1, 4, 7]) {
      for (const dx of [-2, 2]) for (const dy of [-1, 1]) floor[centers[i] + dx + dy * HALL_WIDTH] = 0;
    }
  } else {
    const visited = new Set<number>();
    function dig(i: number) {
      visited.add(i);
      const options = [i - 3, i + 3, i % 3 ? i - 1 : -1, i % 3 < 2 ? i + 1 : -1];
      while (options.length) {
        const next = options.splice(roll(options.length), 1)[0];
        if (next < 0 || next >= 9 || visited.has(next)) continue;
        connect(i, next);
        dig(next);
      }
    }
    dig(7);
  }
  return {
    site,
    name: castle ? `${stop.name} Keep` : `${stop.name} Vault`,
    tile: stop.tile,
    floor,
    entry: centers[7],
    altar: centers[1],
    veins: castle ? [] : [centers[roll(2) * 2], centers[4], centers[6 + roll(2) * 2]]
  };
}

export function createRealm(plan: JourneyPlan, seed: number) {
  return { castle: buildHall("castle", plan.origin, seed), vault: buildHall("vault", plan.destination, seed) };
}

export type Realm = ReturnType<typeof createRealm>;

export function hallPath(hall: Hall, start: number, end: number): number[] {
  if (!hall.floor[end] || !hall.floor[start]) return [];
  const queue = [start],
    parent = new Int16Array(hall.floor.length).fill(-1);
  parent[start] = start;
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (current === end) {
      const path = [end];
      while (end !== start) {
        end = parent[end];
        path.push(end);
      }
      return path.reverse();
    }
    for (const next of [current - 1, current + 1, current - HALL_WIDTH, current + HALL_WIDTH]) {
      if (hall.floor[next] && parent[next] === -1) {
        parent[next] = current;
        queue.push(next);
      }
    }
  }
  return [];
}

export function nearby(hall: Hall, tile: number, columns: number): boolean {
  return (
    Math.hypot(
      (hall.tile % columns) - (tile % columns),
      Math.floor(hall.tile / columns) - Math.floor(tile / columns)
    ) <= 2
  );
}

export function validRealm(state: RealmState, realm: Realm, plan: JourneyPlan, roads: Uint8Array): boolean {
  return (
    ["sealed", "carried", "crown", "causeway", "storm"].includes(state.seal) &&
    Array.isArray(state.mined) &&
    state.mined.length <= 3 &&
    new Set(state.mined).size === state.mined.length &&
    state.mined.every(i => realm.vault.veins.includes(i)) &&
    Array.isArray(state.paving) &&
    state.paving.length <= 3 &&
    new Set(state.paving).size === state.paving.length &&
    state.paving.every(i => Number.isInteger(i) && roads[i]) &&
    stone(state) >= 0 &&
    Number.isSafeInteger(state.deliveries) &&
    state.deliveries >= 0 &&
    typeof state.waiting === "boolean" &&
    (state.direction === 1 || state.direction === -1) &&
    Number.isInteger(state.cart) &&
    state.cart >= 0 &&
    state.cart + state.direction >= 0 &&
    state.cart + state.direction < plan.path.length &&
    state.cart < plan.path.length
  );
}

export function actInRealm(
  state: RealmState,
  action: RealmAction,
  realm: Realm,
  tile: number,
  columns: number
): string {
  const { kind } = action;
  if (kind === "pave") {
    if (stone(state) < 1 || state.paving.includes(tile)) throw Error("You need a stone and an unraised road.");
    state.paving.push(tile);
    return "You laid a stone block. The road here can take 45 cm more water.";
  }
  if (kind === "lift") {
    if (!state.paving.includes(tile)) throw Error("There is no stone to reclaim here.");
    state.paving.splice(state.paving.indexOf(tile), 1);
    return "You lifted a road block and recovered one stone.";
  }
  const hall = kind === "crown" || kind === "causeway" ? realm.castle : realm.vault;
  if (!("cell" in action) || !nearby(hall, tile, columns)) throw Error("Walk to the entrance first.");
  if (kind === "mine") {
    if (!hall.veins.includes(action.cell) || state.mined.includes(action.cell)) throw Error("No stone remains here.");
    state.mined.push(action.cell);
    return "You mined one block of riverstone.";
  }
  if (action.cell !== hall.altar) throw Error("Stand at the seal or the throne.");
  if (state.seal !== (hall.site === "vault" ? "sealed" : "carried")) throw Error("The seal is no longer here.");
  if (kind === "causeway" && stone(state) !== 3) throw Error("Bring three unused stones to the castle.");
  state.seal = kind === "take" ? "carried" : kind;
  if (kind === "take") return "You took the rain seal. The keeper awaits your decision at the castle.";
  return endings[kind];
}

export const endings: Record<Ending, string> = {
  storm: "The broken sky · You shattered the seal. Seasonal storms now drop 80% more water near the vault.",
  crown: "The dry crown · The keeper holds the seal. Seasonal precipitation near the castle fell by 60%.",
  causeway: "The common road · The towns raised the entire trade road by 45 cm. The rain runs free."
};

export type StoryNode = "vault" | "carried" | Ending;

export function storyPath(state: RealmState) {
  const path: StoryNode[] = ["vault"];
  if (state.seal === "storm") path.push("storm");
  else if (state.seal !== "sealed") {
    path.push("carried");
    if (state.seal !== "carried") path.push(state.seal);
  }
  return path;
}

export function branchStatus(state: RealmState, node: StoryNode) {
  const path = storyPath(state);
  const finished = state.seal !== "sealed" && state.seal !== "carried";
  if (node === path.at(-1)) return finished ? "Your ending" : "Current";
  if (path.includes(node)) return "Taken";
  if (finished || (node === "storm" && state.seal === "carried")) return "Closed";
  if (node === "causeway" && stone(state) < 3) return "Needs 3 stones";
  if (state.seal === "sealed" && (node === "causeway" || node === "crown")) return "At the throne";
  return "Open";
}

export function moveCart(state: RealmState, path: number[], blocked: (tile: number) => boolean) {
  for (let step = 0; step < REALM_RULES.cartSpeed; step++) {
    const next = state.cart + state.direction;
    state.waiting = blocked(path[next]);
    if (state.waiting) return;
    state.cart = next;
    if (next === 0 || next === path.length - 1) {
      state.direction = next === 0 ? 1 : -1;
      state.deliveries++;
      return;
    }
  }
}
