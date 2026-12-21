import type { Expedition, Place } from "./frontier";
import { type Lore, validLore } from "./legends";
import { finale } from "./quest-finale";
import { questSites, storySeed } from "./quest-sites";
import {
  aftermath,
  type Beat,
  type Ending,
  legendFor,
  mainQuest,
  mysteryQuest,
  type Quest,
  setting,
  storyRequests
} from "./quest-stories";
import { distance, type QuestSite, REACH } from "./trail-book";

interface Visit {
  goal: string;
  scene: string;
  decision: string;
}

export interface Entry extends Quest {
  visits: Visit[];
  current?: Beat;
  ending?: Ending;
}

// Replay only the valid prefix of each path. No location, reward, or completion
// flag from browser storage can become an objective or overwrite an ending.
function replay(quest: Quest, path: number[]): Entry {
  const entry: Entry = { ...quest, visits: [], current: quest.start };
  for (const index of path) {
    const beat: Beat | undefined = entry.current;
    if (!beat || !Number.isInteger(index)) break;
    const option = beat.options[index];
    if (!option || typeof option.result === "string") break;
    const { goal, scene } = beat;
    entry.visits.push({ goal, scene, decision: option.label });
    if ("site" in option.result) entry.current = option.result;
    else {
      entry.current = undefined;
      entry.ending = option.result;
    }
  }
  path.length = entry.visits.length;
  return entry;
}

export class WorldQuests {
  readonly landing: Place;
  readonly lore: Lore;
  readonly localLore: boolean;
  readonly entries: Entry[];
  readonly key: string;
  private readonly paths: number[][];
  private readonly points: Place[];
  private readonly world: ReturnType<typeof setting>;
  private lastSave: string | null = null;
  private walk?: { target: QuestSite; path: readonly Place[]; next: number; elapsed: number };
  temporary = false;
  conflict = false;

  constructor(
    readonly trip: Expedition,
    saveKey: string,
    readonly title: string,
    generated?: Lore,
    description = ""
  ) {
    const { field, book } = trip;
    this.key = `waylore-quests-v1-${saveKey}`;
    let saved: { lore: Lore; localLore: boolean; paths: number[][] } | undefined;
    try {
      this.lastSave = localStorage.getItem(this.key) ?? null;
      saved = JSON.parse(this.lastSave ?? "null");
    } catch {
      this.temporary = true;
    }
    const seed = storySeed(saveKey);
    this.landing = field.landing();
    this.points = questSites(field, this.landing, seed);
    const requested = storyRequests(description);
    this.world = setting(field, this.landing, seed, requested.region);
    // A regenerated map can come back while Ollama is offline. Keep its original cast.
    const valid = saved && validLore(saved.lore) ? saved : undefined;
    this.localLore = valid ? valid.localLore === true : !!generated && validLore(generated);
    const cast = generated && validLore(generated) ? generated : this.world.lore;
    this.lore = valid ? valid.lore : { ...cast, ...requested.character, mystery: requested.mystery ?? cast.mystery };
    if (this.lore.patron.toLowerCase() === this.world.witness.toLowerCase())
      this.world.witness = this.world.witness === "Lin" ? "Tess" : "Lin";
    this.paths = [0, 1, 2, 3].map(i => (valid && Array.isArray(valid.paths?.[i]) ? valid.paths[i].slice(0, 3) : []));
    const story = legendFor(this.world, this.lore);
    this.entries = [
      replay(mainQuest(this.world, story, this.points), this.paths[0]),
      replay(mysteryQuest(this.world, this.lore, this.points), this.paths[1])
    ];
    book.camp = undefined;
    this.unlock();
    const objectives = this.entries.flatMap(e => (e.current ? [e.current.site] : []));
    if (this.camp && !objectives.includes(this.camp)) objectives.push(this.camp);
    book.restoreQuest(objectives);
  }

  private unlock() {
    const ending = this.entries[0].ending;
    if (!ending) {
      this.paths[2] = [];
      this.paths[3] = [];
      return;
    }
    const first = this.paths[0][1] === 0;
    if (!this.entries[2])
      this.entries.push(replay(aftermath(this.world, this.lore, this.points, ending, first), this.paths[2]));
    if (!this.entries[2].ending) {
      this.paths[3] = [];
      return;
    }
    this.trip.book.camp ??= {
      ...this.points[first ? 2 : 3],
      kind: "quest",
      id: "quest/camp",
      name: this.entries[2].title,
      prop: "camp",
      watch: first
    };
    const camp = this.trip.book.camp;
    const mystery = this.entries[1].ending;
    if (!mystery) {
      this.paths[3] = [];
      return;
    }
    if (!this.entries[3]) {
      const credited = this.paths[2][1] === 0;
      const chapter = finale(this.world, this.lore, this.points, camp, ending, mystery, credited);
      this.entries.push(replay(chapter, this.paths[3]));
    }
    camp.fate = this.entries[3].ending?.fate;
  }

  private persist() {
    const value = JSON.stringify({ lore: this.lore, localLore: this.localLore, paths: this.paths });
    try {
      const previous = localStorage.getItem(this.key) ?? null;
      if (previous !== this.lastSave && previous !== value) {
        this.conflict = true;
        return false;
      }
      localStorage.setItem(this.key, value);
      this.lastSave = value;
      this.temporary = false;
    } catch {
      this.temporary = true;
    }
    return true;
  }

  get tracking() {
    const target = this.trip.book.tracked;
    return target?.kind === "quest" ? this.entries.findIndex(e => e.current?.site === target) : -1;
  }

  get ready() {
    const { location, book } = this.trip;
    return !!location && this.tracking >= 0 && !!book.tracked && distance(location, book.tracked) <= REACH;
  }

  get walking() {
    return !!this.walk;
  }

  stopWalking() {
    this.walk = undefined;
  }

  startWalking() {
    const { location, book } = this.trip;
    const target = book.tracked;
    if (!location || target?.kind !== "quest" || this.tracking < 0 || this.ready) return;
    this.walk = { target, path: book.route(location, target), next: 0, elapsed: 0 };
  }

  // Keep the current segment until the walker reaches the tile centre. Replanning
  // at each tile boundary would cut corners through trees and house walls.
  stride(dt: number) {
    const { location: p, book } = this.trip;
    const w = this.walk;
    if (!w || !p || w.target !== book.tracked || this.ready) return this.stopWalking();
    let point = w.path[w.next];
    if (point && distance(p, point) < 0.15) {
      w.next++;
      w.elapsed = 0;
      point = w.path[w.next];
      if (!point) {
        w.path = book.route(p, w.target);
        w.next = 0;
        point = w.path[0];
      }
    }
    w.elapsed += dt;
    if (!point || w.elapsed > 3) return this.stopWalking();
    const range = distance(p, point);
    return { forwards: (p.z - point.z) / range, sideways: (point.x - p.x) / range };
  }

  track(index: number) {
    const beat = this.entries[index]?.current;
    if (!beat || this.conflict || !this.persist()) return false;
    this.trip.book.track(beat.site);
    return true;
  }

  choose(index: number, beat: Beat, choice: number) {
    const entry = this.entries[index];
    if (this.conflict || index !== this.tracking || beat !== entry?.current || !this.ready || !Number.isInteger(choice))
      return "Follow the trail and move closer to the marker.";
    const next = beat.options[choice]?.result;
    if (!next || typeof next === "string") return next || "Choose an available action.";
    const path = this.paths[index];
    path.push(choice);
    if (!this.persist()) {
      path.pop();
      return "Quest progress changed in another tab. Reload to continue.";
    }
    this.entries[index] = replay(entry, path);
    this.unlock();
    this.trip.book.track(this.entries[index].current?.site);
    this.trip.save(true);
    return "";
  }

  campApproach() {
    const { camp } = this;
    if (!camp) return;
    const path = this.trip.book.route(this.landing, camp);
    return path.at(-3) ?? camp;
  }

  get camp(): QuestSite | undefined {
    return this.trip.book.camp;
  }
}
