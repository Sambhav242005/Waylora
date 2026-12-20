import { ensureEl as el } from "@/utils/node-utils";
import { warnings } from "./effects";
import { type CombatAction, Encounters, MELEE_RANGE, POWER_INFO, windupSeconds } from "./encounters";
import { drawGlyph, openGuide } from "./field-guide";
import type { Shrine } from "./sanctuaries";
import { worldShrines } from "./shrine-hunt";
import type { WorldSimulation } from "./simulation";
import { COLUMNS, cellAt, type Terrain, type WorldDirection } from "./terrain";

interface Position {
  x: number;
  z: number;
}

const touch = matchMedia("(pointer: coarse)");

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
  private lastCharge = -1;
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
    const { powers, fusion } = this.encounters;
    text("loadout", powers.join(" + "));
    text("shrine-count", `${this.encounters.blessings.length}/${this.encounters.shrines.length}`);
    text("fusion-name", fusion?.name ?? "Pair powers");
    const button = el("fusion");
    drawGlyph(el<HTMLCanvasElement>("fusion-glyph"), fusion);
    button.title = fusion
      ? `${fusion.name} (X) · ${fusion.range ? `${fusion.range} tiles` : "Self"} · ${fusion.description}`
      : "Choose a second power to unlock a fusion art (X)";
    button.style.setProperty("--first", POWER_INFO[powers[0]].color);
    button.style.setProperty("--second", POWER_INFO[powers[1] ?? powers[0]].color);
    this.lastCharge = -1;
    this.chargeMeter();
  }

  private chargeMeter() {
    const { charge } = this.encounters;
    if (this.lastCharge === charge) return;
    this.lastCharge = charge;
    const paired = !!this.encounters.fusion;
    const button = el("fusion");
    button.style.setProperty("--charge", paired ? `${charge}%` : "0%");
    button.classList.toggle("charged", paired && charge === 100);
    const label = paired ? (charge === 100 ? "Ready" : `${charge}%`) : "Fusion";
    text("fusion-key", touch.matches ? label : `X · ${label}`);
  }

  guide(player: Position, arts = false) {
    openGuide(
      this.encounters,
      player,
      () => {
        this.equipped();
        this.persist();
      },
      arts
    );
  }

  press(player: Position, heading: number, action: CombatAction) {
    const scene = this.encounters;
    const accepted = scene.press(action, player, heading, this.blocked);
    if (action !== "dodge" && !scene.buffered && (accepted || action === "fusion"))
      this.until = performance.now() + 2350;
    this.showBuffer();
    this.persist();
  }

  private showBuffer() {
    const action = this.encounters.buffered;
    const bar = el("battle-actions");
    if (bar.dataset.queued !== action) {
      if (action) bar.dataset.queued = action;
      else delete bar.dataset.queued;
    }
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

  tick(dt: number, position: Position) {
    this.encounters.update(dt, position, this.blocked);
  }

  refresh(position: Position, time: number) {
    const scene = this.encounters;
    this.showBuffer();
    if (this.saved !== scene.revision || scene.message !== this.lastMessage) {
      this.until = time + 2350;
      this.lastMessage = scene.message;
      this.persist();
    }
    this.chargeMeter();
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
    const f = touch.matches ? "" : "F";
    text("slam-key", scene.slamCooldown ? `${f ? "F · " : ""}${Math.ceil(scene.slamCooldown)}s` : f);
    const dodge = Math.round(100 * scene.dodgeReadiness);
    if (dodge !== this.lastDodge) {
      el("dodge").style.setProperty("--ready", `${dodge}%`);
      this.lastDodge = dodge;
    }
    text(
      "dodge-key",
      scene.dodgeCooldown ? `${(Math.ceil(scene.dodgeCooldown * 10) / 10).toFixed(1)}s` : touch.matches ? "" : "Shift"
    );
    const target = scene.target(position, this.blocked);
    const distance = target ? Math.hypot(position.x - target.x, position.z - target.z) : Infinity;
    const atRange = scene.cast ? scene.cast.kind === "bolt" : distance > MELEE_RANGE && distance <= scene.range;
    text("attack-name", atRange ? "Cast" : "Sweep");
    const enemy = el("enemy");
    const threat = scene.threat;
    enemy.hidden = !target && !threat;
    if (threat) {
      const defense = scene.defense(threat);
      const warning = warnings[defense];
      if (enemy.dataset.defense !== defense) {
        enemy.dataset.defense = defense;
        enemy.style.setProperty("--cue", warning.color);
      }
      enemy.style.setProperty("--windup", `${Math.round((1 - threat.windup / windupSeconds(threat)) * 100)}%`);
      text("enemy", `${threat.name} · ${warning.text}`);
    } else if (enemy.dataset.defense) delete enemy.dataset.defense;
    if (target && !threat) {
      const r = Math.ceil(distance);
      const art = scene.charge === 100 ? scene.fusion : undefined;
      const detail =
        r > scene.range
          ? art && distance <= art.range
            ? `${r} tiles · ${art.name}${touch.matches ? "" : " (X)"}`
            : `${r} tiles · get closer`
          : `${scene.displayHP(target)} HP`;
      text("enemy", `${target.name} · ${target.powers.join(" + ")} · ${detail}`);
    }
    el("combat-result").hidden = !scene.message || time > this.until;
    text("combat-result", scene.message);
    return Boolean(threat && scene.defense(threat) === "dodge");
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
