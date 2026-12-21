import type { Frontier, Place } from "./frontier";
import { METRES_PER_TILE } from "./scale";
import { TrailPath } from "./trail-path";

type Landmark = Place & { id: string; name: string };
export type QuestSite = Landmark & {
  kind: "quest";
  prop: "witness" | "chest" | "beacon" | "stone" | "camp";
  watch?: boolean;
  fate?: "ward" | "bell";
};
export type Site = (Landmark & { kind: "arch" | "village" | "keep" | "pin" }) | QuestSite;
export const CHART_WIDTH = 96;
export const CHART_HEIGHT = 72;
export const REACH = 2.25;
export const MAX_PINS = 12;
const MAX_TOWNS = 48;

export const PAGES = [
  {
    title: "Last ferry",
    text: "From the west bank I rang the ferry bell twice. Across the water a little hand raised a lantern. My daughter knew the signal."
  },
  {
    title: "High water",
    text: "The river took the ferry rope that night. By dawn the old road lay under brown water. Only the tops of the stone arches showed."
  },
  {
    title: "An answer",
    text: "I climbed the first arch and struck the bell with a boat hook. A shepherd on the next arch answered with his cooking pot."
  },
  {
    title: "The crossing",
    text: "All down the drowned road, iron answered iron. I steered by sound until a small bronze bell came ringing through the rain."
  },
  {
    title: "The tidecloak",
    text: "My daughter wrapped me in her blue cloak. Along its hem she had sewn five gold arches. She tapped the last one. ‘That’s where I stood.’"
  }
] as const;

function valid(p: Place) {
  return p && [p.x, p.z].every(n => Number.isFinite(n) && Math.abs(n) < 2 ** 48);
}

function pinName(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 28);
}

export function distance(a: Place, b: Place) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function bearing(from: Place, to: Place) {
  const dx = to.x - from.x,
    dz = to.z - from.z;
  const metres = Math.round(Math.hypot(dx, dz) * METRES_PER_TILE);
  if (!metres) return "Here";
  const direction = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
    (Math.round((4 * Math.atan2(dx, -dz)) / Math.PI) + 8) % 8
  ];
  return `${metres} m ${direction}`;
}

function site(p: Place, kind: Exclude<Site["kind"], "quest">, name: string): Site {
  const x = Math.floor(p.x),
    z = Math.floor(p.z);
  return { x: x + 0.5, z: z + 0.5, kind, id: `${kind}/${x}/${z}`, name };
}

function village(town: Place & { keep: boolean; name: string }) {
  return site(town, town.keep ? "keep" : "village", town.name + (town.keep ? " Keep" : ""));
}

export class TrailBook {
  readonly pages: Site[] = [];
  readonly towns: Site[] = [];
  readonly pins: Site[] = [];
  readonly steps: Place[] = [];
  private readonly closeArches: Site[] = [];
  private readonly directions = new TrailPath();
  tracked?: Site;
  camp?: QuestSite;
  private pendingQuest?: string;
  wearing = false;
  temporary = false;
  private key = "";

  constructor(readonly field: Frontier) {}

  get complete() {
    return this.pages.length === PAGES.length;
  }

  // Rebuild generated names and ids from the terrain. Never give credit
  // for two records of the same arch or accept a pin as a story page.
  private restore(value: Site) {
    if (!valid(value)) return;
    if (value.kind === "pin" && typeof value.name === "string" && pinName(value.name))
      return site(value, "pin", pinName(value.name));
    if (value.kind === "arch" && this.field.at(value.x, value.z).ruin) return site(value, "arch", "Old arch");
    if (value.kind === "village" || value.kind === "keep") {
      const town = this.field.villageAt(value.x, value.z);
      if (town && distance(value, town) < 1) return village(town);
    }
  }

  load(saveKey: string) {
    this.key = `waylore-trail-v1-${saveKey}`;
    this.steps.length = this.closeArches.length = 0;
    this.towns.length = this.pages.length = this.pins.length = 0;
    this.tracked = this.camp = this.pendingQuest = undefined;
    this.temporary = this.wearing = false;
    try {
      const data = JSON.parse(localStorage.getItem(this.key) ?? "null");
      if (!data) return;
      const recover = (items: Site[], list: Site[], kinds: Site["kind"][], limit: number) => {
        if (!Array.isArray(items)) return;
        for (const item of items.slice(0, limit)) {
          if (!kinds.includes(item?.kind)) continue;
          const entry = this.restore(item);
          if (entry && !list.some(s => s.id === entry.id)) list.push(entry);
        }
      };
      recover(data.pages, this.pages, ["arch"], PAGES.length);
      recover(data.towns, this.towns, ["keep", "village"], MAX_TOWNS);
      recover(data.pins, this.pins, ["pin"], MAX_PINS);
      if (data.tracked?.kind === "quest") this.pendingQuest = data.tracked.id;
      const target = this.restore(data.tracked);
      this.tracked = target?.kind === "pin" ? this.pins.find(p => p.id === target.id) : target;
      this.wearing = this.complete && data.wearing === true;
    } catch {
      this.temporary = true;
    }
  }

  private save() {
    if (!this.key) return;
    const { pages, towns, pins, tracked, wearing } = this;
    try {
      localStorage.setItem(this.key, JSON.stringify({ pages, towns, pins, tracked, wearing }));
      this.temporary = false;
    } catch {
      this.temporary = true;
    }
  }

  visit(p: Place, arriving = false) {
    if (arriving) this.steps.length = 0;
    const last = this.steps.at(-1);
    const a = Math.floor(p.x),
      b = Math.floor(p.z);
    if (last && Math.floor(last.x) === a && Math.floor(last.z) === b) return;
    this.steps.push({ x: p.x, z: p.z });
    if (this.steps.length > 144) this.steps.shift();
    this.closeArches.length = 0;
    const radius = Math.ceil(REACH);
    for (let x = a - radius; x <= a + radius; x++)
      for (let z = b - radius; z <= b + radius; z++)
        if (this.field.at(x, z).ruin) this.closeArches.push(site({ x, z }, "arch", "Old arch"));
    if (!this.field.at(p.x, p.z).village) return;
    const town = this.field.villageAt(p.x, p.z);
    if (!town) return;
    const entry = village(town);
    const index = this.towns.findIndex(t => t.id === entry.id);
    if (index === 0) return;
    if (index >= 0) this.towns.splice(index, 1);
    this.towns.unshift(entry);
    if (this.towns.length > MAX_TOWNS) this.towns.pop();
    this.save();
  }

  pageOf(arch: Site) {
    return this.pages.findIndex(p => p.id === arch.id);
  }

  title(s: Site) {
    return PAGES[this.pageOf(s)]?.title ?? s.name;
  }

  readable(p: Place) {
    if (this.complete) return;
    let nearest: Site | undefined;
    for (const arch of this.closeArches) {
      if (distance(p, arch) > REACH || this.pageOf(arch) >= 0) continue;
      if (arch.id === this.tracked?.id) return arch;
      if (!nearest || distance(p, arch) < distance(p, nearest)) nearest = arch;
    }
    return nearest;
  }

  bell(p: Place, camera: number) {
    if (this.complete) return;
    const target = this.tracked;
    const arch = this.readable(p) ?? (target?.kind === "arch" && this.pageOf(target) < 0 ? target : undefined);
    if (!arch) return;
    const range = distance(p, arch);
    if (range > 10) return;
    const right = (arch.x - p.x) * Math.cos(camera) - (arch.z - p.z) * Math.sin(camera);
    return { id: arch.id, pan: (right * 0.82) / Math.max(range, 1.5) };
  }

  // Only restore an objective by matching the current quest. Never trust saved coordinates.
  restoreQuest(sites: QuestSite[]) {
    if (this.pendingQuest) this.tracked = sites.find(s => s.id === this.pendingQuest);
    this.pendingQuest = undefined;
  }

  track(next?: Site) {
    this.tracked = next;
    this.save();
  }

  route(from: Place, target: Place) {
    return this.directions.plan(this.field, from, target);
  }

  pin(p: Place, name: string) {
    if (!valid(p) || !pinName(name)) return;
    const point = site(p, "pin", pinName(name));
    const index = this.pins.findIndex(s => s.id === point.id);
    if (index >= 0) this.pins.splice(index, 1);
    else if (this.pins.length >= MAX_PINS) return;
    this.pins.unshift(point);
    if (this.tracked?.id === point.id) this.tracked = point;
    this.save();
    return point;
  }

  remove(pin: Site) {
    const index = this.pins.findIndex(s => s.id === pin.id);
    if (index < 0) return;
    this.pins.splice(index, 1);
    if (this.tracked?.id === pin.id) this.tracked = undefined;
    this.save();
  }

  toggleCloak() {
    if (!this.complete) return false;
    this.wearing = !this.wearing;
    this.save();
    return this.wearing;
  }

  nearby(p: Place) {
    const sites = new Map<string, Site>();
    for (const s of [this.tracked, this.camp]) {
      if (s?.kind === "quest" && Math.abs(s.x - p.x) < CHART_WIDTH / 2 && Math.abs(s.z - p.z) < CHART_HEIGHT / 2)
        sites.set(s.id, s);
    }
    const left = Math.floor(p.x) - CHART_WIDTH / 2,
      top = Math.floor(p.z) - CHART_HEIGHT / 2;
    for (let x = left; x < left + CHART_WIDTH; x++) {
      for (let z = top; z < top + CHART_HEIGHT; z++) {
        const cell = this.field.at(x, z);
        if (cell.ruin) {
          const arch = site({ x, z }, "arch", "Old arch");
          sites.set(arch.id, arch);
        } else if (cell.village && cell.road) {
          const town = this.field.villageAt(x, z);
          if (town && town.x === x + 0.5 && town.z === z + 0.5) {
            const entry = village(town);
            sites.set(entry.id, entry);
          }
        }
      }
    }
    if (!this.complete && ![...sites.values()].some(s => s.kind === "arch" && this.pageOf(s) < 0)) {
      const ruin = this.field.nearestRuin(p, this.pages);
      if (ruin) {
        const arch = site(ruin, "arch", "Old arch");
        sites.set(arch.id, arch);
      }
    }
    const post = this.field.signpost(p.x, p.z);
    if (post) {
      const entry = village(post);
      sites.set(entry.id, entry);
    }
    return [...sites.values()].sort((a, b) => distance(p, a) - distance(p, b));
  }

  read(p: Place, arch: Site) {
    if (arch.kind !== "arch" || !valid(p)) return;
    const actual = this.restore(arch);
    if (!actual || distance(p, actual) > REACH) return;
    const index = this.pages.findIndex(s => s.id === actual.id);
    if (index >= 0) return index;
    if (this.complete) return;
    this.pages.push(actual);
    if (this.tracked?.id === actual.id) this.tracked = undefined;
    this.save();
    return this.pages.length - 1;
  }
}
