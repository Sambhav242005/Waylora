import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Blueprint, type Region, regions } from "./blueprint";
import { Expedition, Frontier } from "./frontier";
import type { Lore } from "./legends";
import { storyRequests } from "./quest-stories";
import { COLUMNS, ROWS, type Terrain } from "./terrain";
import { distance, REACH } from "./trail-book";
import { WorldQuests } from "./world-quests";

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value)
  });
});
afterEach(() => vi.unstubAllGlobals());

function make(key: string, primary?: Region, seed = 31821, lore?: Lore, secondary = primary) {
  const empty = new Uint8Array(COLUMNS * ROWS);
  const blueprint: Blueprint | undefined = primary
    ? {
        version: 1,
        land: primary === "lagoon" ? 0.3 : 0.58,
        rain: 135,
        relief: 0.55,
        primary,
        secondary: secondary ?? primary,
        axis: primary === secondary ? "uniform" : "north",
        trees: "regional",
        water: "regional",
        atmosphere: "regional",
        roofs: "regional",
        notes: []
      }
    : undefined;
  const trip = new Expedition(
    new Frontier(
      {
        seed,
        blueprint,
        settlements: [] as Terrain["settlements"],
        water: empty,
        biomes: empty,
        roads: empty,
        buildings: empty,
        ground: new Float32Array(empty.length).fill(24)
      } as Terrain,
      empty
    )
  );
  trip.load(key);
  return new WorldQuests(trip, key, "River hills", lore);
}

function walk(q: WorldQuests) {
  const { trip } = q;
  const p = trip.location!;
  const target = trip.book.tracked!;
  expect(target.kind).toBe("quest");
  expect(distance(p, target)).toBeGreaterThan(REACH);
  expect(trip.field.canEnter(target.x, target.z)).toBe(true);
  for (const step of trip.book.route(p, target)) trip.move(step.x - p.x, step.z - p.z);
  expect(q.ready, `unreachable ${target.name} from ${p.x},${p.z}`).toBe(true);
}

function play(q: WorldQuests, index: number, choice = 0) {
  if (q.tracking !== index) expect(q.track(index)).toBe(true);
  const beat = q.entries[index].current!;
  walk(q);
  expect(q.choose(index, beat, choice)).toBe("");
  expect(q.choose(index, beat, choice)).not.toBe("");
}

it("gives all nine environments and the fire/ice divide distinct conflicts and rewards", () => {
  const titles = new Set<string>();
  const hooks = new Set<string>();
  const rewards = new Set<string>();
  for (const region of [...Object.keys(regions), "split"]) {
    const q = region === "split" ? make("split", "winter", 31821, undefined, "basalt") : make(region, region as Region);
    titles.add(q.entries[0].title);
    hooks.add(q.entries[0].hook);
    expect(q.entries).toHaveLength(2);
    q.trip.start();
    play(q, 0);
    play(q, 0);
    play(q, 0);
    rewards.add(q.entries[0].ending!.keepsake);
    expect(q.entries).toHaveLength(3);
    play(q, 2);
    play(q, 2);
    expect(q.camp?.prop).toBe("camp");
    expect(q.trip.book.pins).toHaveLength(0);
    expect(q.trip.book.pages).toHaveLength(0);
  }
  for (const items of [titles, hooks, rewards]) expect(items.size).toBe(10);
});

it("recovers the cast, choices, trail, and camp across reloads without crossing worlds", () => {
  let q = make("aa", "woodland");
  const pin = q.trip.book.pin({ x: 3, z: 7 }, "Home");
  q.trip.start();
  play(q, 0);
  play(q, 0, 1);
  const objective = q.entries[0].current!.site;
  expect(objective.prop).toBe("stone");
  q = make("aa", "woodland", 31821, { ...q.lore, patron: "Different" });
  expect(q.lore.patron).not.toBe("Different");
  expect(q.tracking).toBe(0);
  expect(q.trip.book.tracked).toEqual(objective);
  expect(q.trip.book.pins).toEqual([pin]);
  play(q, 0);
  play(q, 2);
  play(q, 2, 1);
  const fresh = make("bb", "woodland");
  expect(fresh.entries).toHaveLength(2);
  expect(fresh.camp).toBeUndefined();
  const loaded = make("aa", "woodland");
  expect(loaded.camp).toEqual(q.camp);
  expect(loaded.entries[0].ending).toEqual(q.entries[0].ending);
  expect(loaded.track(0)).toBe(false);
  expect(loaded.tracking).toBe(-1);
});

it("a different decision changes the route, outcome, keepsake and follow-up site", () => {
  function path(index: number) {
    storage.clear();
    const q = make("decision");
    q.trip.start();
    play(q, 0);
    play(q, 0, index);
    const target = q.entries[0].current!.site;
    play(q, 0);
    const { text, keepsake } = q.entries[0].ending!;
    return [target, text, keepsake, q.entries[2].start.site];
  }
  const one = path(0);
  for (const [i, other] of path(1).entries()) expect(other).not.toEqual(one[i]);
});

it.each(["rescue", "signal", "counterfeit"] as const)("solves the %s mystery only with the recorded clue", mystery => {
  const lore: Lore = {
    patron: "Ina",
    guild: "Tide Keepers",
    relic: "Ivory Comb",
    proverb: "A promise travels with the tide.",
    mystery
  };
  let q = make("case", "woodland", 1, lore);
  expect(q.localLore).toBe(true);
  q.trip.start();
  play(q, 1);
  q = make("case", "woodland", 1);
  expect(q.lore).toEqual(lore);
  walk(q);
  const beat = q.entries[1].current!;
  expect(beat.options).toHaveLength(3);
  expect(new Set(beat.options.map(o => o.label)).size).toBe(3);
  const before = storage.get(q.key);
  for (const [choice, option] of beat.options.entries()) {
    if (typeof option.result !== "string") continue;
    expect(q.choose(1, beat, choice)).toBe(option.result);
    expect(storage.get(q.key)).toBe(before);
  }
  const clue = q.entries[1].visits[0].scene;
  const answer = beat.options.findIndex(o => typeof o.result !== "string");
  const words = beat.options[answer].label.toLowerCase().split(" · ");
  if (mystery === "signal") expect(clue).toContain(words.reverse().join(" · "));
  else for (const word of words) expect(clue).toContain(word);
  expect(q.choose(1, beat, answer)).toBe("");
  play(q, 1);
  expect(q.entries[1].ending?.keepsake).toBeTruthy();
  expect(q.entries[0].visits).toHaveLength(0);
});

it("does not grant progress remotely, while another marker is tracked or on stale input", () => {
  const q = make("remote");
  q.track(0);
  const beat = q.entries[0].current!;
  expect(q.choose(0, beat, 0)).not.toBe("");
  q.trip.start();
  expect(q.choose(0, beat, 0)).not.toBe("");
  walk(q);
  q.trip.book.track(q.trip.book.pin(beat.site, "Map pin"));
  expect(q.choose(0, beat, 0)).not.toBe("");
  expect(q.entries[0].visits).toHaveLength(0);
  const loaded = make("remote");
  expect(loaded.trip.book.tracked?.kind).toBe("pin");
  expect(loaded.tracking).toBe(-1);
  expect(loaded.track(0)).toBe(true);
  expect(loaded.choose(0, beat, 0)).not.toBe("");
});

it("keeps the first tab’s decision if a second tab has stale progress", () => {
  const a = make("tabs"),
    b = make("tabs");
  for (const q of [a, b]) {
    q.trip.start();
    q.track(0);
    walk(q);
  }
  expect(a.choose(0, a.entries[0].current!, 0)).toBe("");
  expect(b.choose(0, b.entries[0].current!, 0)).toBe("");
  walk(a);
  walk(b);
  expect(a.choose(0, a.entries[0].current!, 1)).toBe("");
  expect(b.choose(0, b.entries[0].current!, 0)).not.toBe("");
  expect(b.conflict).toBe(true);
  expect(make("tabs").entries[0].current?.site.prop).toBe("stone");
});

it("rejects malformed lore, coordinates and impossible saved answers", () => {
  const q = make("damaged");
  const invalid = { ...q.lore, patron: "<img onerror>" };
  storage.set(q.key, JSON.stringify({ lore: invalid, paths: [[0, 0, 0]] }));
  expect(make("damaged", undefined, 31821, invalid).entries[0].visits).toHaveLength(0);
  storage.set(q.key, JSON.stringify({ lore: q.lore, paths: [[0, 7, 0], null, [0, 0]] }));
  storage.set(
    "waylore-trail-v1-damaged",
    JSON.stringify({ tracked: { kind: "quest", id: "quest/1", x: 1e20, z: 1e20 } })
  );
  const reloaded = make("damaged");
  expect(reloaded.entries).toHaveLength(2);
  expect(reloaded.entries[0].visits).toHaveLength(1);
  expect(reloaded.trip.book.tracked?.x).toBeLessThan(2000);
  expect(reloaded.camp).toBeUndefined();
});

it("can finish without browser storage, even on a world with no settlements", () => {
  vi.stubGlobal("localStorage", undefined);
  const q = make("offline");
  expect(q.temporary).toBe(true);
  q.trip.start();
  for (let i = 0; i < 3; i++) play(q, 0);
  expect(q.entries[0].ending).toBeDefined();
});

it("uses more than the regional name to vary a new world's story", () => {
  const results = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const q = make(String(i), "basalt", i);
    results.add(JSON.stringify([q.lore, q.entries[0].title, q.entries[1].title]));
    q.trip.start();
    for (let step = 0; step < 3; step++) play(q, 0, step === 1 ? i % 2 : 0);
  }
  expect(results.size).toBe(12);
});

it("walks the marked detours at both movement speeds, stops in reach, and never chooses for the player", () => {
  for (const speed of [1.63, 7.78]) {
    for (let n = 0; n < 18; n++) {
      const key = `walk-${speed}-${n}`;
      const q = make(key, (Object.keys(regions) as Region[])[n % 9], n * 497);
      q.trip.start();
      for (const chapter of [0, 2, 1, 3]) {
        expect(q.track(chapter)).toBe(true);
        while (q.entries[chapter].current) {
          const beat = q.entries[chapter].current!;
          q.startWalking();
          for (let i = 0; i < 4000 && q.walking; i++) {
            const next = q.stride(1 / 60);
            if (next) q.trip.move((next.sideways * speed) / 60, (-next.forwards * speed) / 60);
          }
          expect(q.ready, `${key} · ${beat.goal}`).toBe(true);
          expect(q.walking).toBe(false);
          expect(q.entries[chapter].current).toBe(beat);
          const valid = beat.options.map((o, i) => (typeof o.result === "string" ? -1 : i)).filter(i => i >= 0);
          expect(q.choose(chapter, beat, valid[n % valid.length])).toBe("");
        }
      }
      expect(q.camp).toBeDefined();
      expect(q.trip.field.canEnter(q.campApproach()!.x, q.campApproach()!.z)).toBe(true);
    }
  }
});

it("cancels a walk on retargeting, leaving the frontier, or a blocked path", () => {
  const q = make("walk-stop");
  q.trip.start();
  q.track(0);
  q.startWalking();
  expect(q.stride(0.02)).toBeDefined();
  q.track(1);
  expect(q.stride(0.02)).toBeUndefined();
  expect(q.walking).toBe(false);
  q.startWalking();
  expect(q.stride(4)).toBeUndefined();
  expect(q.walking).toBe(false);
  q.startWalking();
  q.trip.home();
  expect(q.stride(0.02)).toBeUndefined();
  expect(q.walking).toBe(false);
});

it("offers more than one full story for each region and repeats the route for a matching identity", () => {
  for (const region of Object.keys(regions) as Region[]) {
    const stories = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const q = make(`variety-${i}`, region, i);
      stories.add(q.entries[0].hook);
    }
    expect(stories.size).toBeGreaterThan(1);
  }
  expect(make("repeat", "dunes", 2).entries).toEqual(make("repeat", "dunes", 2).entries);
});

it("connects all 38 decisions to a specific request from the people affected", () => {
  const appeals = new Set<string>();
  const routes = new Set<string>();
  for (const tag of [...Object.keys(regions), "split"]) {
    const plots = new Set<string>();
    for (let seed = 0; seed < 24 && plots.size < (tag === "split" ? 1 : 2); seed++) {
      const fresh = () =>
        tag === "split"
          ? make("divide", "winter", seed, undefined, "basalt")
          : make(`plot-${seed}`, tag as Region, seed);
      storage.clear();
      const q = fresh();
      const story = q.entries[0];
      // The name can change too. Group by the authored action pair instead.
      const fork = story.start.options[0].result;
      if (typeof fork === "string" || !("site" in fork)) throw Error("missing decision");
      const choices = fork.options.map(o => o.label).join("/");
      if (plots.has(choices)) continue;
      plots.add(choices);
      for (const choice of [0, 1]) {
        storage.clear();
        const book = fresh();
        book.trip.start();
        play(book, 0);
        play(book, 0, choice);
        play(book, 0);
        const request = book.entries[0].ending!.appeal!;
        expect(request).toBeTruthy();
        expect(book.entries[2].hook).toContain(request);
        appeals.add(request);
        routes.add(book.entries[2].start.goal);
      }
    }
  }
  expect(appeals.size).toBe(38);
  expect(routes.size).toBe(2);
});

it("honours explicit story themes without modifying the generated terrain or overwriting an accepted tale", () => {
  const initial = make("wrong", "winter");
  const prompt = "A boatwright in misty wetlands with mossy islands. An apprentice has been accused of forgery.";
  const q = new WorldQuests(
    initial.trip,
    "quay",
    "Willow Quay",
    { ...initial.lore, patron: "Pia", mystery: "rescue" },
    prompt
  );
  expect(q.lore.mystery).toBe("counterfeit");
  expect(q.entries[0].hook).toMatch(/bridge|marsh/);
  expect(q.entries[1].title).toContain(q.lore.relic);
  expect(q.trip.field.terrain.blueprint?.primary).toBe("winter");
  q.track(1);
  const restored = new WorldQuests(initial.trip, "quay", "Willow Quay", initial.lore, prompt);
  expect(restored.lore).toEqual(q.lore);
  expect(storyRequests("No rescue missions, please").mystery).toBeUndefined();
  expect(storyRequests("A frozen north and a volcanic south").region).toBeUndefined();
  expect(storyRequests("Decode a cipher").mystery).toBe("signal");
  expect(storyRequests("A lost traveller").mystery).toBe("rescue");
  expect(storyRequests("Forgery and rescue").mystery).toBeUndefined();
});

const riverLore: Lore = {
  patron: "Pia",
  guild: "Bronze Herons",
  relic: "River Seal",
  proverb: "Every river hides a road.",
  mystery: "counterfeit",
  bargain: { danger: "floods at the ferry", price: "the songs of the boatmen" }
};

function finish(q: WorldQuests, index: number, choice = 0) {
  while (q.entries[index].current) {
    const options = q.entries[index].current!.options;
    const answers = options.flatMap((o, i) => (typeof o.result === "string" ? [] : [i]));
    play(q, index, answers[choice % answers.length]);
  }
}

it("converges after all three prerequisites in any order and uses what the player actually earned", () => {
  for (const order of [
    [0, 2, 1],
    [0, 1, 2],
    [1, 0, 2]
  ]) {
    const q = make(order.join(""), "marsh", 421, riverLore);
    q.trip.start();
    for (const i of order) {
      expect(q.track(3)).toBe(false);
      finish(q, i);
    }
    expect(q.entries).toHaveLength(4);
    const finale = q.entries[3];
    for (const i of [0, 1]) expect(finale.hook).toContain(q.entries[i].ending!.keepsake.toLowerCase());
    expect(finale.start.scene).toContain("Pia");
    expect(finale.start.scene).toContain("floods at the ferry");
    expect(finale.start.scene).toContain("the songs of the boatmen");
    expect(finale.title).toContain("River Seal");
  }
});

it("remembers the chosen adviser, camp, price and both possible final outcomes through reloads", () => {
  const advisers = new Set<string>();
  const results = new Set<string>();
  for (const counsel of [0, 1]) {
    for (const vote of [0, 1]) {
      storage.clear();
      const key = "council";
      let q = make(key, "marsh", 228, riverLore);
      q.trip.start();
      for (const i of [1, 0, 2]) finish(q, i, 1);
      expect(q.entries[3].start.scene).toContain("keeper");
      play(q, 3, counsel);
      const adviser = q.entries[3].current!.site.name;
      advisers.add(adviser);
      q = make(key, "marsh", 228);
      expect(q.entries[3].current?.site.name).toBe(adviser);
      play(q, 3);
      expect(q.entries[3].current?.site).toBe(q.camp);
      q = make(key, "marsh", 228, { ...riverLore, bargain: undefined });
      expect(q.tracking).toBe(3);
      expect(q.trip.book.tracked).toBe(q.camp);
      expect(q.entries[3].current?.scene).toContain(adviser);
      expect(q.camp?.fate).toBeUndefined();
      play(q, 3, vote);
      const recovered = make(key, "marsh", 228);
      expect(recovered.camp?.fate).toBe(vote ? "bell" : "ward");
      expect(recovered.entries[3].ending).toEqual(q.entries[3].ending);
      expect(recovered.entries[3].ending!.text).toContain("the songs of the boatmen");
      expect(recovered.entries[3].ending!.text).toContain(adviser);
      expect(recovered.track(3)).toBe(false);
      results.add(recovered.entries[3].ending!.keepsake);
    }
  }
  expect(advisers.size).toBe(2);
  expect(results.size).toBe(2);
});

it("upgrades three-entry saves, ignores broken text and rejects finale progress before the camp opens", () => {
  const q = make("old", "marsh", 71, riverLore);
  q.trip.start();
  for (const i of [0, 1, 2]) finish(q, i);
  const raw = JSON.parse(storage.get(q.key)!);
  raw.paths.pop();
  delete raw.lore.bargain;
  storage.set(q.key, JSON.stringify(raw));
  const upgraded = make("old", "marsh", 71);
  expect(upgraded.entries[3].visits).toHaveLength(0);
  expect(upgraded.camp).toEqual(q.camp);
  expect(upgraded.entries.slice(0, 3)).toEqual(q.entries.slice(0, 3));
  raw.lore.bargain = { danger: "<b>bad</b>", price: 7 };
  raw.paths[2] = [];
  raw.paths.push([1, 0, 1]);
  storage.set(q.key, JSON.stringify(raw));
  const damaged = make("old", "marsh", 71);
  expect(damaged.camp).toBeUndefined();
  expect(damaged.entries).toHaveLength(3);
  finish(damaged, 2);
  expect(damaged.entries[3].start).toEqual(upgraded.entries[3].start);
  expect(damaged.entries[3].visits).toHaveLength(0);
  expect(damaged.camp?.fate).toBeUndefined();
});

it("preserves a clearly named person without treating a place, object or ambiguous cast as the lead", () => {
  expect(storyRequests("A city named Moss and a river called Gray").character).toBeUndefined();
  expect(storyRequests("A bell named Hope.").character).toBeUndefined();
  expect(storyRequests("A guide named Ren and a healer called Ena.").character).toBeUndefined();
  expect(storyRequests("A doctor with a guide named <img>.").character).toBeUndefined();
  expect(storyRequests("A surveyor called Éva O’Neill.").character?.patron).toBe("Éva O’Neill");
  expect(storyRequests("A boatwright named Pia and the Bronze Herons.").character?.patron).toBe("Pia");
  expect(storyRequests("No snow. A bellmaker named tor solves a cipher.")).toMatchObject({
    character: { patron: "Tor", trade: "music" },
    mystery: "signal"
  });
  expect(storyRequests("No guard named Arlo. A city called Bells.").character).toBeUndefined();
  const source = make("unchanged", "dunes", 12, riverLore);
  source.track(0);
  const saved = new WorldQuests(source.trip, "unchanged", "Dunes", riverLore, "A bellmaker named Tor.");
  expect(saved.lore.patron).toBe("Pia");
  expect(saved.entries[0]).toEqual(source.entries[0]);
});

it("turns six trades into different decisions on identical terrain, even when the model suggests another name", () => {
  const decisions = new Set<string>();
  const endings = new Set<string>();
  const roles = ["cartographer", "bellmaker", "healer", "blacksmith", "guardian", "shipwright"];
  for (const role of roles) {
    const description = `Desert oases. A ${role} named Neve guards the Amber Compass.`;
    for (const choice of [0, 1]) {
      storage.clear();
      const source = make("source", "dunes", 628471);
      const q = new WorldQuests(source.trip, "twins", "Same terrain", riverLore, description);
      expect(q.lore.patron).toBe("Neve");
      expect(q.entries[0].hook).toContain("Neve");
      q.trip.start();
      play(q, 0);
      decisions.add(q.entries[0].current!.options.map(o => o.label).join("/"));
      play(q, 0, choice);
      play(q, 0);
      const ending = q.entries[0].ending!;
      endings.add(ending.text);
      expect(q.entries[2].hook).toContain(ending.appeal);
      const restored = new WorldQuests(source.trip, "twins", "Same terrain");
      expect(restored.entries[0]).toEqual(q.entries[0]);
    }
  }
  expect(decisions.size).toBe(roles.length);
  expect(endings.size).toBe(roles.length * 2);
});

it("lets travellers solve a forged chart and a musician’s rescue from the words on screen", () => {
  const goals = new Set<string>();
  for (const music of [false, true]) {
    for (let n = 0; n < 12; n++) {
      const key = `puzzle-${n}-${music}`;
      const q = new WorldQuests(
        make(key, "dunes", n).trip,
        key,
        "Same dunes",
        riverLore,
        music ? "A bellmaker named Tor. Rescue a lost apprentice." : "A mapmaker named Neve suspects forgery."
      );
      q.trip.start();
      play(q, 1);
      const clue = q.entries[1].visits[0].scene.toLowerCase();
      const puzzle = q.entries[1].current!;
      goals.add(puzzle.goal);
      const first = puzzle.scene.match(/puts the (\w+) closest/)?.[1];
      const second = clue.match(/the (\w+) stands/)?.[1];
      const missing = ["low", "middle", "high"].find(note => !puzzle.scene.includes(`the ${note} note`));
      const answers = puzzle.options.filter(o =>
        music ? o.label === `Follow the ${missing} note` : o.label.startsWith(`${first} · ${second} · `)
      );
      expect(answers).toHaveLength(1);
      expect(typeof answers[0].result).toBe("object");
      expect(puzzle.options.filter(o => typeof o.result === "string")).toHaveLength(2);
      play(q, 1, puzzle.options.indexOf(answers[0]));
      play(q, 1);
      expect(q.entries[1].ending?.keepsake).toContain(music ? "chime" : "seal");
      finish(q, 0);
      finish(q, 2);
      const hook = q.entries[3].hook;
      if (music) {
        expect(hook).toContain("and Tor’s three-tone chime");
        expect(hook).not.toContain("the tor’s");
      } else {
        expect(hook).toContain(`the surveyor’s seal of ${q.entries[1].ending!.keepsake.split(" of ")[1]}`);
      }
    }
  }
  expect(goals.size).toBe(2);
});
