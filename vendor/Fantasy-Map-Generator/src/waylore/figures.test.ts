import { type Mesh, Scene, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { CONTACT, type Monster, SWING_SECONDS } from "./encounters";
import { type Block, creature, type TravellerAction, traveller } from "./figures";
import { Knight } from "./knight";
import { METRE } from "./scale";

type Parts = Parameters<Block>[];
function actor(pose: Parameters<typeof traveller>[4] = {}, step = 0) {
  const parts: Parts = [];
  traveller((...args) => parts.push(args), step, "#245469", "#cb3c2e", pose);
  return parts;
}

function beast(pose: Partial<Monster> = {}, step = 0) {
  const monster: Monster = {
    x: 1,
    z: 2,
    id: 1,
    head: "mask",
    body: "shell",
    mouth: "fangs",
    hands: "gauntlets",
    name: "Watcher",
    hp: 40,
    maxHp: 40,
    powers: ["Machines"],
    windup: 0,
    swing: 0,
    mode: "patrol",
    hit: 0,
    recovery: 0,
    ward: 0,
    ...pose
  };
  const parts: Parts = [];
  creature((...args) => parts.push(args), monster, 0, { moving: step !== 0, step });
  return parts;
}

const hands = (parts: Parts) => parts.filter(p => p[6] === "#dfab77" && p[3] < 0.15);
const feet = (parts: Parts) => parts.filter(p => p[6] === "#513633");

it("keeps the traveller grounded at rest and alternates foot contact as the stride advances", () => {
  const resting = actor();
  expect(Math.max(...resting.map(p => p[1] + p[4] / 2))).toBeCloseTo(0.858);
  expect(resting).not.toEqual(actor({ time: 0.4 }));
  expect(feet(resting)).toEqual(feet(actor({ time: 0.4 })));
  const first = feet(actor({ moving: true })),
    second = feet(actor({ moving: true }, Math.PI));
  expect(first[0][1]).toBeLessThan(first[1][1]);
  expect(second[0][1]).toBeGreaterThan(second[1][1]);
  expect(first[0][1]).toBeCloseTo(second[1][1]);
  expect(actor({ moving: false }, Math.PI / 3)).toEqual(resting);
});

it("swaps the cloak's woven design without changing the moving cloth or recolouring it every frame", () => {
  const scene = new Scene();
  const knight = new Knight(scene);
  knight.pose(0, 0, 0, 0, 1, 2, 1, undefined, 0, 0, false);
  knight.setTidecloak(false);
  const cloth = (scene.getObjectByName("cloak") as Mesh).geometry;
  const position = cloth.getAttribute("position").array.slice();
  const pigment = cloth.getAttribute("color");
  const old = pigment.array.slice();
  knight.setTidecloak(true);
  expect(pigment.array).not.toEqual(old);
  expect(pigment.getZ(80)).toBeGreaterThan(pigment.getX(80));
  expect(cloth.getAttribute("position").array).toEqual(position);
  const changed = vi.spyOn(pigment, "setXYZ");
  knight.setTidecloak(true);
  expect(changed).not.toHaveBeenCalled();
  knight.setTidecloak(false);
  expect(pigment.array).toEqual(old);
  knight.dispose();
});

it("aligns the 3D blade with the sweep and ground wave, then returns to the resting pose", () => {
  const scene = new Scene();
  const knight = new Knight(scene);
  const tip = (action?: TravellerAction, progress = 0) => {
    knight.pose(0, 0, 0, 0, 0, 0, 0, action, progress, 0, false);
    const arm = scene.getObjectByName("sword-arm")!;
    return arm.localToWorld(new Vector3(0.07, -0.18, 1.105)).divideScalar(METRE);
  };
  const rest = tip();
  expect(tip("swipe", 0.2).x).toBeLessThan(-0.3);
  const contact = tip("swipe", CONTACT.slash);
  expect(Math.abs(contact.x)).toBeLessThan(0.14);
  expect(contact.z).toBeGreaterThan(1);
  expect(tip("swipe", 0.7).x).toBeGreaterThan(0.6);
  expect(tip("slam", 0.1).y).toBeGreaterThan(2);
  expect(tip("slam", 0.25).y).toBeLessThan(0.22);
  const attacks = ["swipe", "slam", "cast", "summon", "fusion", "dash"] as const;
  expect(new Set(attacks.map(action => tip(action, 0.5).y.toFixed(2))).size).toBe(attacks.length);
  for (const action of attacks) {
    for (let frame = 0; frame <= 24; frame++) expect(tip(action, frame / 24).y).toBeGreaterThan(0);
    expect(tip(action, 1).distanceTo(rest)).toBeCloseTo(0);
  }
  knight.dispose();
  expect(scene.children).toHaveLength(0);
});

it("brings both hands down as the ground wave starts and resets on recovery", () => {
  const raised = actor({ action: "slam", progress: 0.1 });
  const impact = actor({ action: "slam", progress: 0.25 });
  expect(hands(raised)).toHaveLength(2);
  expect(hands(impact)).toHaveLength(2);
  for (const hand of hands(raised)) expect(hand[1]).toBeGreaterThan(0.85);
  for (const hand of hands(impact)) {
    expect(hand[1]).toBeGreaterThan(0);
    expect(hand[1]).toBeLessThan(0.1);
  }
  expect(actor({ action: "slam", progress: 1 })).toEqual(actor());
});

it("sweeps from one side to the other and poses the two ranged powers differently", () => {
  const effects = (progress: number) =>
    actor({ action: "swipe", progress, color: "#00ffcc" }).filter(p => p[6] === "#00ffcc");
  expect(Math.min(...effects(0.27).map(p => p[0]))).toBeLessThan(-0.13);
  expect(Math.max(...effects(0.65).map(p => p[0]))).toBeGreaterThan(0.7);
  expect(hands(actor({ action: "summon", progress: 0.5 }))[0][0]).toBeLessThan(
    hands(actor({ action: "cast", progress: 0.5 }))[0][0]
  );
  expect(actor({ hit: 1 })).not.toEqual(actor());
});

it("gathers both powers at the chest, then opens both arms and settles", () => {
  const pose = (progress: number) => actor({ action: "fusion", color: "#69faff", secondColor: "#ffaa66", progress });
  const gather = hands(pose(0.23));
  const release = hands(pose(0.64));
  expect(Math.abs(gather[0][0] - gather[1][0])).toBeLessThan(0.22);
  expect(Math.abs(release[0][0] - release[1][0])).toBeGreaterThan(0.86);
  expect(pose(0.64).map(p => p[6])).toEqual(expect.arrayContaining(["#69faff", "#ffaa66"]));
  expect(pose(1)).toEqual(actor());
});

it("emits finite transforms for every animated part", () => {
  const actions: TravellerAction[] = ["cast", "summon", "slam", "swipe", "dash", "fusion"];
  for (const action of actions)
    for (let i = 0; i <= 12; i++) {
      const parts = actor({ action, progress: i / 12, time: i * 0.3, moving: 0.5 }, i);
      expect(
        parts.every(
          ([x, y, z, w, h, d, , pitch = 0, roll = 0]) =>
            [x, y, z, w, h, d, pitch, roll].every(Number.isFinite) && Math.min(w, h, d) > 0
        )
      ).toBe(true);
    }
});

it("animates the monster guard, forward strike, hurt and stun separately", () => {
  const gloves = (parts: Parts) => parts.filter(p => p[3] === 0.35);
  const relaxed = gloves(beast());
  const charging = gloves(beast({ windup: 0.1, mode: "strike" }));
  const attacking = gloves(beast({ swing: SWING_SECONDS / 2, mode: "chase" }));
  expect(charging[0][1]).toBeGreaterThan(relaxed[0][1] + 0.4);
  expect(attacking[0][2]).toBeGreaterThan(relaxed[0][2] + 0.3);
  expect(beast({ mode: "stunned", recovery: 0.7 }).filter(p => p[6] === "#ffdc78")).toHaveLength(3);
  expect(beast({ hit: 0.1 })).not.toEqual(beast());
  expect(beast({}, 0.7)).not.toEqual(beast({}, 0.7 + Math.PI));
});
