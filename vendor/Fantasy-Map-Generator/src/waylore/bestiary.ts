import type { Discipline, Monster } from "./encounters";
import { CHUNK, chunkKey, chunkOf, type Expedition, type Place, scatter } from "./frontier";
import { inside } from "./terrain";

// Six silhouettes. Affinity and a second discipline change combat abilities
// independently of the anatomy. Crowned shrine guardians use the same rigs.
export const FORMS = {
  hound: {
    name: "Ash Hound",
    head: "horns",
    mouth: "fangs",
    hands: "claws",
    body: "hide",
    maxHp: 48,
    lore: "Dips its shoulders before a running bite."
  },
  hart: {
    name: "Rime Hart",
    head: "antlers",
    mouth: "fangs",
    hands: "talons",
    body: "mist",
    maxHp: 54,
    lore: "Senses movement from farther away. Watch the antlers drop."
  },
  tusker: {
    name: "Iron Tusker",
    head: "mask",
    mouth: "fangs",
    hands: "gauntlets",
    body: "shell",
    maxHp: 70,
    lore: "A plated boar. Sidestep its tusks as the warning turns gold."
  },
  drake: {
    name: "Mire Drake",
    head: "mask",
    mouth: "maw",
    hands: "claws",
    body: "hide",
    maxHp: 62,
    lore: "Its long jaws can reach beyond a hound’s bite."
  },
  wing: {
    name: "Gravewing",
    head: "antlers",
    mouth: "beak",
    hands: "talons",
    body: "mist",
    maxHp: 48,
    lore: "A hooked beak and a short windup. Dodge early."
  },
  maul: {
    name: "Hollow Maul",
    head: "horns",
    mouth: "maw",
    hands: "gauntlets",
    body: "shell",
    maxHp: 70,
    lore: "A heavy, horned brute. Keep clear of its forearms."
  }
} as const;
export type Species = keyof typeof FORMS;
export const SPECIES = Object.keys(FORMS) as Species[];
export const NATIVE: Record<Discipline, Species> = {
  Magic: "hart",
  Aura: "maul",
  Machines: "tusker",
  Alchemy: "drake",
  Summoning: "hound"
};
export const habitat = (biome: number): Discipline =>
  biome <= 2 ? "Machines" : biome <= 4 ? "Aura" : biome <= 8 ? "Summoning" : biome < 12 ? "Magic" : "Alchemy";

export function wildBeast(id: number, at: Place, powers: Discipline[], species: Species): Monster {
  const { name, head, mouth, hands, body, maxHp: base } = FORMS[species];
  const maxHp = base + 12 * (powers.length - 1);
  return {
    id,
    x: at.x,
    z: at.z,
    species,
    name,
    head,
    mouth,
    hands,
    body,
    maxHp,
    hp: maxHp,
    powers,
    mode: "patrol",
    windup: 0,
    swing: 0,
    hit: 0,
    recovery: 0,
    ward: 0
  };
}

// Dens belong to signed chunks. A patrol can cross an edge without cloning
// its monster. Persist only changed dens, keyed by their full coordinates.
export class FrontierHunt {
  private readonly live = new Map<string, Monster[]>();
  monsters: Monster[] = [];
  private last = "";
  constructor(readonly trip: Expedition) {}
  private key(den: Place) {
    return `${this.trip.storageKey}-den-${chunkKey(den.x, den.z)}`;
  }
  record(m: Monster) {
    if (!m.den) return;
    try {
      localStorage.setItem(this.key(m.den), String(m.hp));
    } catch {
      /* Playable without storage. */
    }
  }
  private populate(cx: number, cz: number) {
    const field = this.trip.field;
    const seed = field.terrain.seed;
    const monsters: Monster[] = [];
    // At most nine dens per 128-square chunk, with open space between them.
    for (let i = 0; i < 9; i++) {
      const roll = (salt: number) => scatter(cx, cz, seed + 520 + i * 37 + salt);
      for (let attempt = 0; attempt < 7; attempt++) {
        const x = cx * CHUNK + Math.floor((((i % 3) + 0.18 + 0.64 * roll(2 * attempt)) * CHUNK) / 3);
        const z = cz * CHUNK + Math.floor(((Math.floor(i / 3) + 0.18 + 0.64 * roll(2 * attempt + 1)) * CHUNK) / 3);
        if (inside(x, z)) continue;
        const tile = field.at(x, z);
        if (tile.height < 0.38 || tile.road || tile.village || tile.tree || tile.ruin) continue;
        if (
          Math.abs(tile.height - field.at(x + 1, z).height) > 0.62 ||
          Math.abs(tile.height - field.at(x, z - 1).height) > 0.62
        )
          continue;
        const primary = habitat(tile.biome);
        const powers: Discipline[] = [primary];
        const other: Discipline = roll(16) < 0.5 ? "Alchemy" : "Magic";
        if (roll(17) < 0.24 && other !== primary) powers.push(other);
        const species = roll(18) < 0.32 ? NATIVE[primary] : SPECIES[Math.floor(roll(19) * SPECIES.length)];
        const den = { x: x + 0.5, z: z + 0.5 };
        const creature = wildBeast(Math.floor(roll(20) * 2147483647), den, powers, species);
        creature.den = den;
        try {
          const hp = localStorage.getItem(this.key(den));
          if (hp !== null && /^\d+$/.test(hp) && Number(hp) <= creature.maxHp) creature.hp = Number(hp);
        } catch {
          /* First visit. */
        }
        monsters.push(creature);
        break;
      }
    }
    return monsters;
  }
  update(p: Place) {
    const a = chunkOf(p.x),
      b = chunkOf(p.z),
      id = chunkKey(a, b);
    if (this.last === id) return;
    this.last = id;
    const keep = new Set<string>();
    for (let z = b - 1; z <= b + 1; z++)
      for (let x = a - 1; x <= a + 1; x++) {
        const key = chunkKey(x, z);
        keep.add(key);
        if (!this.live.has(key)) this.live.set(key, this.populate(x, z));
      }
    for (const key of this.live.keys()) if (!keep.has(key)) this.live.delete(key);
    this.monsters = Array.from(this.live.values()).flat();
  }
}
