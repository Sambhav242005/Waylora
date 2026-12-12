import { ensureEl as el } from "@/utils/node-utils";
import { DISCIPLINES, Encounters, MELEE_RANGE, type Monster, POWER_INFO } from "./encounters";
import { portrait } from "./figures";
import type { Shrine } from "./sanctuaries";
import { worldShrines } from "./shrine-hunt";
import type { WorldSimulation } from "./simulation";
import { COLUMNS, cellAt, type Terrain, type WorldDirection } from "./terrain";

interface Position {
  x: number;
  z: number;
}
export const fieldGuide = el<HTMLDialogElement>("field-guide");
el("guide-close").onclick = () => fieldGuide.close();

function text(id: string, value: string) {
  const node = el(id);
  if (node.textContent !== value) node.textContent = value;
}

export class Combat {
  readonly encounters: Encounters;
  private readonly key: string;
  private saved = 0;
  private lastMessage = "";
  private until = 0;
  private lastReady = -1;
  private lastSlam = -1;
  private lastDodge = -1;
  private blocked = (i: number) => this.world.blocked(i);

  constructor(
    terrain: Terrain,
    private readonly world: WorldSimulation,
    hash: string,
    direction: WorldDirection,
    spawn: Position
  ) {
    this.key = `waylore-encounters-${hash}`;
    let saved: unknown;
    try {
      saved = JSON.parse(localStorage.getItem(this.key) ?? "null");
    } catch {
      /* Continue in memory. */
    }
    const landmarks = world.realm ? [world.realm.castle.tile, world.realm.vault.tile] : [];
    const shrines = worldShrines(terrain, spawn, direction, landmarks);
    this.encounters = new Encounters(terrain, spawn, { ...direction, shrines }, saved);
    el("shrines").hidden = !shrines.length;
    this.equipped();
  }

  private equipped() {
    const { powers, range } = this.encounters;
    text("loadout", powers.join(" + "));
    text("shrine-count", `${this.encounters.blessings.length}/${this.encounters.shrines.length}`);
    text(
      "power-summary",
      `${powers.join(" + ")} · Sweep ${MELEE_RANGE} tiles · Cast ${range} tiles · Slam ${this.encounters.slamRadius} tiles. Every three shards add damage, up to +8.`
    );
    for (const button of el("power-list").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(powers.some(p => p === button.dataset.power)));
    }
  }

  guide(player: Position) {
    const scene = this.encounters;
    const list = el("power-list");
    list.replaceChildren();
    for (const power of DISCIPLINES) {
      const info = POWER_INFO[power];
      const button = document.createElement("button");
      button.dataset.power = power;
      button.style.setProperty("--hue", info.color);
      const label = document.createElement("strong");
      label.textContent = power;
      const extra = document.createElement("span");
      extra.textContent = info.effect;
      const beats = document.createElement("small");
      beats.textContent = `Strong against ${info.beats} · ${info.range} tiles`;
      extra.append(beats);
      button.append(label, extra);
      button.onclick = () => {
        const active = scene.powers;
        if (active.includes(power) && active.length === 1) return;
        scene.equip(active.includes(power) ? active.filter(p => p !== power) : [...active.slice(-1), power]);
        this.equipped();
        this.persist();
      };
      list.append(button);
    }
    this.equipped();
    const creatures = el("creature-list");
    creatures.replaceChildren();
    const distance = (m: Monster) => Math.hypot(player.x - m.x, player.z - m.z);
    const nearest = scene.monsters
      .filter(m => m.hp && distance(m) <= 36)
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, 4);
    for (const m of nearest) {
      const article = document.createElement("article");
      const name = document.createElement("strong");
      name.textContent = `${m.name} · ${m.powers.join(" + ")}`;
      const parts = document.createElement("span");
      const location = document.createElement("small");
      const direction = [
        m.z < player.z - 1 ? "north" : m.z > player.z + 1 ? "south" : "",
        m.x < player.x - 1 ? "west" : m.x > player.x + 1 ? "east" : ""
      ]
        .filter(Boolean)
        .join("-");
      location.textContent = `${m.hp}/${m.maxHp} HP · ${Math.ceil(distance(m))} tiles ${direction} · ${m.mode}`;
      parts.append(name, `${m.head} · ${m.mouth} · ${m.hands} · ${m.body}`, location);
      article.append(portrait(m), parts);
      creatures.append(article);
    }
    if (!nearest.length) creatures.textContent = "No creatures nearby. Follow a road out into the wilds.";
    fieldGuide.showModal();
  }

  attack(player: Position, heading: number, slam: boolean) {
    if (slam) this.encounters.slam(player, this.blocked);
    else this.encounters.attack(player, this.blocked, heading);
    this.until = performance.now() + 2350;
    this.persist();
  }

  claim(shrine: Shrine, player: Position) {
    const claimed = this.encounters.claim(shrine, player, this.blocked);
    this.until = performance.now() + 3600;
    if (claimed) {
      this.equipped();
      this.persist();
    }
    return claimed;
  }

  private persist() {
    if (this.saved === this.encounters.revision) return;
    this.saved = this.encounters.revision;
    try {
      localStorage.setItem(this.key, JSON.stringify(this.encounters.snapshot()));
    } catch {
      this.encounters.message = "Combat progress could not be saved locally.";
    }
  }

  exposure(player: Position) {
    const danger = this.world.dangerAt(cellAt(player.x, player.z));
    if (danger) this.encounters.hurt(danger, this.world.state.disaster?.kind === "wildfire" ? "Wildfire" : "Landslide");
    this.persist();
  }

  update(dt: number, position: Position, time: number) {
    const scene = this.encounters;
    scene.update(dt, position, this.blocked);
    if (this.saved !== scene.revision || scene.message !== this.lastMessage) {
      this.until = time + 2350;
      this.lastMessage = scene.message;
      this.persist();
    }
    text("health", `${scene.hp} HP`);
    const bar = el<HTMLMeterElement>("vitality");
    if (bar.value !== scene.hp) bar.value = scene.hp;
    text("shards", `${scene.shards} ${scene.shards === 1 ? "shard" : "shards"}`);
    const ready = Math.round(100 * scene.readiness);
    if (ready !== this.lastReady) {
      el("cast").style.setProperty("--ready", `${ready}%`);
      this.lastReady = ready;
    }
    const slam = Math.round(100 * scene.slamReadiness);
    if (slam !== this.lastSlam) {
      el("slam").style.setProperty("--ready", `${slam}%`);
      this.lastSlam = slam;
    }
    text("slam-key", scene.slamCooldown ? `F · ${Math.ceil(scene.slamCooldown)}s` : "F");
    const dodge = Math.round(100 * scene.dodgeReadiness);
    if (dodge !== this.lastDodge) {
      el("dodge").style.setProperty("--ready", `${dodge}%`);
      this.lastDodge = dodge;
    }
    text("dodge-key", scene.dodgeCooldown ? `${scene.dodgeCooldown.toFixed(1)}s` : "Shift");
    const target = scene.target(position, this.blocked);
    const distance = target ? Math.hypot(position.x - target.x, position.z - target.z) : Infinity;
    const atRange = scene.cast ? scene.cast.kind === "bolt" : distance > MELEE_RANGE && distance <= scene.range;
    text("attack-name", atRange ? "Cast" : "Sweep");
    el("enemy").hidden = !target;
    if (target) {
      const r = Math.ceil(distance);
      const detail = target.windup ? "Dodge!" : r > scene.range ? `${r} tiles · get closer` : `${target.hp} HP`;
      text("enemy", `${target.name} · ${target.powers.join(" + ")} · ${detail}`);
    }
    el("combat-result").hidden = !scene.message || time > this.until;
    text("combat-result", scene.message);
  }

  disaster() {
    const event = this.world.state.disaster;
    const button = el("disaster");
    button.hidden = !event;
    if (!event) return;
    const { kind, phase, starts, ends, origin } = event;
    const left = (phase === "warning" ? starts : ends) - this.world.state.hour;
    const info = phase === "warning" ? `in ${left}h` : phase === "active" ? `${left}h left` : "aftermath";
    button.dataset.phase = phase;
    button.title = `Inspect at ${origin % COLUMNS}, ${Math.floor(origin / COLUMNS)}`;
    text("disaster", `${kind === "wildfire" ? "Wildfire" : "Landslide"} · ${info} · Inspect`);
  }
}
