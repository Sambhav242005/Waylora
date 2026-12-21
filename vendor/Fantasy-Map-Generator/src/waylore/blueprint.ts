import { COLUMNS, ROWS } from "./terrain";

// Regional materials and growth habits. The model can override individual traits.
function style(
  biome: number,
  ground: string,
  sea: string,
  mist: string,
  leaf: string,
  wall: string,
  roof: string,
  pitch: number,
  density: number,
  relief: number,
  heat: number
) {
  return { biome, ground, sea, mist, leaf, wall, roof, pitch, density, relief, heat };
}
export const regions = {
  winter: style(9, "#dce7f1", "#23547d", "#adc6df", "#779e97", "#adbac9", "#e8f6ff", 0.65, 0.43, 1.24, -12),
  dunes: style(1, "#e4b677", "#167984", "#efc079", "#a9a156", "#ffca81", "#c28653", 0.025, 0.025, 0.56, 31),
  lagoon: style(6, "#80a355", "#13abb5", "#91d4d6", "#50a548", "#ecc78c", "#d29e55", 0.45, 0.52, 0.72, 27),
  basalt: style(10, "#534549", "#793327", "#bb7560", "#9e552f", "#645459", "#873d2c", 0.29, 0.045, 1.32, 24),
  haunted: style(6, "#595949", "#243f39", "#799384", "#6f6552", "#797872", "#453e50", 0.56, 0.54, 0.88, 8),
  crystal: style(9, "#907fac", "#653697", "#b39dd4", "#76e5ef", "#ccbcfc", "#6841bd", 0.68, 0.41, 1.11, 11),
  pasture: style(4, "#91a762", "#326581", "#d8ceb2", "#719248", "#f7dcb1", "#ba593c", 0.38, 0.18, 0.61, 17),
  woodland: style(6, "#587543", "#23565b", "#aac3aa", "#498351", "#cead86", "#736454", 0.43, 0.61, 0.94, 14),
  marsh: style(12, "#718566", "#416958", "#97ada4", "#617748", "#ad997b", "#807042", 0.33, 0.28, 0.48, 19)
};
export type Region = keyof typeof regions;
const waters = {
  regional: "",
  violet: "#8432ce",
  turquoise: "#14c9bb",
  blue: "#195baf",
  red: "#d63812",
  green: "#249869"
};
const pitches = { regional: 0, flat: 0.025, steep: 0.62, spire: 0.79, thatched: 0.47 };
const growth = { regional: 0, dense: 0.68, sparse: 0.055, bare: 0.26, none: 0 };
export interface Blueprint {
  version: 1;
  land: number;
  relief: number;
  rain: number;
  primary: Region;
  secondary: Region;
  axis: "uniform" | "north" | "south" | "east" | "west" | "patches";
  roofs: keyof typeof pitches;
  water: keyof typeof waters;
  trees: keyof typeof growth;
  atmosphere: "regional" | "mist" | "clear" | "dust" | "twilight";
  notes: string[];
}
export function validBlueprint(b: Blueprint) {
  return (
    b?.version === 1 &&
    [b.land, b.relief, b.rain].every(Number.isFinite) &&
    b.land >= 0.3 &&
    b.land <= 0.8 &&
    b.relief >= 0.1 &&
    b.relief <= 0.9 &&
    b.rain >= 20 &&
    b.rain <= 220 &&
    [b.primary, b.secondary].every(k => typeof k === "string" && Object.hasOwn(regions, k)) &&
    ["uniform", "north", "south", "east", "west", "patches"].includes(b.axis) &&
    typeof b.roofs === "string" &&
    Object.hasOwn(pitches, b.roofs) &&
    typeof b.water === "string" &&
    Object.hasOwn(waters, b.water) &&
    typeof b.trees === "string" &&
    Object.hasOwn(growth, b.trees) &&
    ["regional", "mist", "clear", "dust", "twilight"].includes(b.atmosphere) &&
    Array.isArray(b.notes) &&
    b.notes.length <= 8 &&
    b.notes.every(n => typeof n === "string" && n.length <= 240)
  );
}
export function pitch(b: Blueprint, r: Region) {
  return pitches[b.roofs] || regions[r].pitch;
}
export function sea(b: Blueprint, r: Region) {
  return waters[b.water] || regions[r].sea;
}
export function density(b: Blueprint, r: Region) {
  return b.trees === "regional" ? regions[r].density : growth[b.trees];
}
export function treeKind(r: Region) {
  return r === "winter" || r === "crystal" ? 2 : r === "lagoon" || r === "dunes" ? 5 : 1;
}

// Positive values point into the primary region. Use absolute coordinates even after camera rebasing.
export function regionWeight(b: Blueprint, x: number, z: number) {
  if (b.axis === "uniform") return 1;
  const dx = x - COLUMNS / 2,
    dz = z - ROWS / 2;
  const d =
    b.axis === "patches"
      ? 95 * (Math.sin(dx / 61) + Math.cos(dz / 73) + 0.45 * Math.sin((dx + dz) / 31))
      : b.axis === "north"
        ? -dz
        : b.axis === "south"
          ? dz
          : b.axis === "east"
            ? dx
            : -dx;
  const t = Math.min(1, Math.max(0, 0.5 + (d + 12 * Math.sin(dx / 39 + dz / 51)) / 60));
  return t * t * (3 - 2 * t);
}
export function regionAt(b: Blueprint, x: number, z: number) {
  return regionWeight(b, x, z) >= 0.5 ? b.primary : b.secondary;
}
export const regionNames = {
  winter: "Snow country",
  dunes: "Sand dunes",
  lagoon: "Tropical coast",
  basalt: "Volcanic rock",
  haunted: "Cursed woods",
  crystal: "Crystal fields",
  pasture: "Farmland",
  woodland: "Woodland",
  marsh: "Wetlands"
};
export function visualSummary(b: Blueprint) {
  const names = regionNames;
  const place = b.axis === "patches" ? "mixed" : b.axis;
  return [
    names[b.primary] + (b.axis === "uniform" ? "" : ` (${place}) · ${names[b.secondary]}`),
    ...b.notes.map(n => `Adaptation · ${n}`)
  ].join(" — ");
}
