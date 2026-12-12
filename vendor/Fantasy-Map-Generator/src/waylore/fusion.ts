import type { Discipline, Monster } from "./encounters";

export type FusionKind =
  | "eclipse"
  | "arc"
  | "bloom"
  | "comet"
  | "bastion"
  | "spring"
  | "choir"
  | "forge"
  | "swarm"
  | "grove";

export interface Fusion {
  kind: FusionKind;
  name: string;
  description: string;
  powers: [Discipline, Discipline];
  range: number;
}

interface Point {
  x: number;
  z: number;
}

export interface FusionBurst extends Point {
  art: Fusion;
  targets: Point[];
  time: number;
  duration: number;
}

export const FUSIONS: readonly Fusion[] = [
  {
    kind: "eclipse",
    name: "Eclipse",
    description: "Break the nearest foe’s ward, strike and gain a 4s ward.",
    powers: ["Magic", "Aura"],
    range: 10
  },
  {
    kind: "arc",
    name: "Storm Arc",
    description: "Chain lightning to four foes. Each jump reaches 4 tiles.",
    powers: ["Magic", "Machines"],
    range: 10
  },
  {
    kind: "bloom",
    name: "Venom Bloom",
    description: "Drain up to four foes within 3 tiles of your target.",
    powers: ["Magic", "Alchemy"],
    range: 9
  },
  {
    kind: "comet",
    name: "Starfall",
    description: "Call down a comet to strike one foe and stun it for 1.6s.",
    powers: ["Magic", "Summoning"],
    range: 11
  },
  {
    kind: "bastion",
    name: "Iron Bastion",
    description: "Gain an 8s ward and refresh attack, slam and dodge.",
    powers: ["Aura", "Machines"],
    range: 0
  },
  {
    kind: "spring",
    name: "Wellspring",
    description: "Restore 35 HP and gain a 4s ward.",
    powers: ["Aura", "Alchemy"],
    range: 0
  },
  {
    kind: "choir",
    name: "Spirit Choir",
    description: "Strike and stun up to six foes for 3s. Gain a 3s ward.",
    powers: ["Aura", "Summoning"],
    range: 6
  },
  {
    kind: "forge",
    name: "Crucible",
    description: "Drain one foe. Deal double damage if it has half HP or less.",
    powers: ["Machines", "Alchemy"],
    range: 7
  },
  {
    kind: "swarm",
    name: "Brass Swarm",
    description: "Three drones divide their strikes among up to three foes.",
    powers: ["Machines", "Summoning"],
    range: 8
  },
  {
    kind: "grove",
    name: "Thorn Grove",
    description: "Drain up to three nearby foes and bind them for 2s.",
    powers: ["Alchemy", "Summoning"],
    range: 5
  }
];

export function fusionFor(powers: readonly Discipline[]): Fusion | undefined {
  if (powers.length !== 2 || powers[0] === powers[1]) return;
  return FUSIONS.find(art => art.powers.includes(powers[0]) && art.powers.includes(powers[1]));
}

interface Strike {
  foe: Monster;
  damage: number;
  stun?: number;
  breakWard?: boolean;
}

interface Impact {
  strikes: Strike[];
  ward?: number;
  heal?: number;
  refresh?: boolean;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

// Select every target before any hits mutate health or remove a link in a chain.
export function fusionImpact(
  art: Fusion,
  player: Point,
  monsters: readonly Monster[],
  visible: (from: Point, to: Point) => boolean
): Impact | undefined {
  if (art.kind === "bastion") return { strikes: [], ward: 8, refresh: true };
  if (art.kind === "spring") return { strikes: [], ward: 4, heal: 35 };

  const foes = monsters
    .filter(foe => foe.hp > 0 && distance(foe, player) <= art.range && visible(player, foe))
    .reverse() // Match the last visible target chosen by Encounters.target on ties.
    .sort((a, b) => distance(a, player) - distance(b, player));
  const first = foes[0];
  if (!first) return;
  switch (art.kind) {
    case "eclipse":
      return { strikes: [{ foe: first, damage: 48, breakWard: true }], ward: 4 };
    case "arc": {
      const strikes: Strike[] = [{ foe: first, damage: 42 }];
      let from = first;
      while (strikes.length < 4) {
        const next = foes
          .filter(foe => !strikes.some(s => s.foe === foe) && distance(from, foe) <= 4 && visible(from, foe))
          .sort((a, b) => distance(from, a) - distance(from, b))[0];
        if (!next) break;
        strikes.push({ foe: next, damage: 42 - 6 * strikes.length });
        from = next;
      }
      return { strikes };
    }
    case "bloom":
      return {
        strikes: foes
          .filter(foe => distance(first, foe) <= 3 && visible(first, foe))
          .slice(0, 4)
          .map(foe => ({ foe, damage: foe === first ? 40 : 24 }))
      };
    case "comet":
      return { strikes: [{ foe: first, damage: 58, stun: 1.6 }] };
    case "choir":
      return { strikes: foes.slice(0, 6).map(foe => ({ foe, damage: 20, stun: 3 })), ward: 3 };
    case "forge":
      return { strikes: [{ foe: first, damage: first.hp * 2 <= first.maxHp ? 80 : 40 }] };
    case "swarm": {
      const targets = foes.slice(0, 3);
      return { strikes: targets.map((foe, i) => ({ foe, damage: 22 * Math.ceil((3 - i) / targets.length) })) };
    }
    case "grove":
      return { strikes: foes.slice(0, 3).map(foe => ({ foe, damage: 30, stun: 2 })) };
  }
}
