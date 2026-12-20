import { ensureEl as el } from "@/utils/node-utils";
import { FORMS } from "./bestiary";
import { hideBestiary, showBestiary } from "./catalog";
import {
  affinity,
  DISCIPLINES,
  type Discipline,
  type Encounters,
  MELEE_RANGE,
  type Monster,
  POWER_INFO
} from "./encounters";
import { FUSIONS, type Fusion } from "./fusion";
import { fusionIcon } from "./fusion-art";

export const fieldGuide = el<HTMLDialogElement>("field-guide");
el("guide-close").onclick = () => fieldGuide.close();
fieldGuide.addEventListener("close", hideBestiary);

export function drawGlyph(canvas: HTMLCanvasElement, art?: Fusion) {
  canvas.hidden = !art;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (art) fusionIcon(ctx, art, canvas.width);
}

function section(id: string) {
  for (const button of fieldGuide.querySelectorAll<HTMLButtonElement>(".guide-views button")) {
    const pane = button.getAttribute("aria-controls")!;
    el(pane).hidden = pane !== id;
    button.setAttribute("aria-pressed", String(pane === id));
  }
  if (id === "creatures") showBestiary(el("bestiary"));
  else hideBestiary();
  fieldGuide.scrollTop = 0;
}

for (const button of fieldGuide.querySelectorAll<HTMLButtonElement>(".guide-views button")) {
  button.onclick = () => section(button.getAttribute("aria-controls")!);
}

function rangeOf(art: Fusion) {
  return art.range ? `${art.range} tiles` : "Self";
}

function showLoadout(scene: Encounters) {
  const { powers, range, fusion, charge } = scene;
  drawGlyph(el<HTMLCanvasElement>("art-glyph"), fusion);
  el("art-name").textContent = fusion ? `${fusion.name} · ${powers.join(" + ")}` : powers[0];
  el("art-description").textContent = fusion
    ? `${rangeOf(fusion)} · ${fusion.description}`
    : "Equip a second power to unlock a fusion art.";
  el("art-charge").textContent = fusion && charge === 100 ? "X · Ready" : `${charge}%`;
  el("power-summary").textContent =
    `Sweep ${MELEE_RANGE} tiles · Cast ${range} tiles · Slam ${scene.slamRadius} tiles · Shard bonus +${Math.min(8, Math.floor(scene.shards / 3))}/8`;
  for (const button of el("power-list").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(powers.some(power => power === button.dataset.power)));
  }
  for (const button of el("fusion-list").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(fusion?.kind === button.dataset.kind));
  }
}

type Equip = (powers: Discipline[]) => void;

function disciplines(scene: Encounters, equip: Equip) {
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
      equip(active.includes(power) ? active.filter(p => p !== power) : [...active.slice(-1), power]);
    };
    list.append(button);
  }
}

function combinations(equip: Equip, foe?: Monster) {
  const list = el("fusion-list");
  list.replaceChildren();
  el("matchup").hidden = !foe;
  if (foe) el("matchup").textContent = `Attack strength against ${foe.name} · ${foe.powers.join(" + ")}`;
  for (const art of FUSIONS) {
    const button = document.createElement("button");
    button.dataset.kind = art.kind;
    button.style.setProperty("--hue", POWER_INFO[art.powers[0]].color);
    const icon = document.createElement("canvas");
    icon.width = icon.height = 68;
    icon.setAttribute("aria-hidden", "true");
    drawGlyph(icon, art);
    const title = document.createElement("strong");
    title.textContent = art.name;
    const detail = document.createElement("span");
    detail.textContent = art.description;
    const pair = document.createElement("small");
    pair.textContent = `${art.powers.join(" + ")} · ${rangeOf(art)}`;
    const heading = document.createElement("span");
    heading.append(title, pair);
    button.append(icon, heading, detail);
    if (foe && art.range) {
      const match = affinity(art.powers, foe.powers);
      if (match !== 1) {
        const tag = document.createElement("b");
        tag.className = match > 1 ? "strong-hit" : "resisted";
        tag.textContent = match > 1 ? "Strong" : "Resisted";
        title.append(" ", tag);
      }
    }
    button.onclick = () => equip(art.powers);
    list.append(button);
  }
}

export function openGuide(scene: Encounters, player: { x: number; z: number }, changed: () => void, arts: boolean) {
  const equip: Equip = powers => {
    scene.equip(powers);
    showLoadout(scene);
    changed();
  };
  const creatures = el("creature-list");
  creatures.replaceChildren();
  const distance = (m: Monster) => Math.hypot(player.x - m.x, player.z - m.z);
  const nearest = scene.monsters
    .filter(m => m.hp && distance(m) <= 36)
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, 5);
  const compare = (m: Monster) => {
    combinations(equip, m);
    showLoadout(scene);
    section("combinations");
    fieldGuide.querySelector<HTMLButtonElement>('[aria-controls="combinations"]')?.focus();
  };
  for (const m of nearest) {
    const button = document.createElement("button");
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
    parts.append(name, FORMS[m.species ?? "hound"].lore, location);
    const link = document.createElement("b");
    link.textContent = "Compare ›";
    const thumbnail = document.createElement("canvas");
    thumbnail.dataset.species = m.species ?? "hound";
    thumbnail.setAttribute("aria-hidden", "true");
    button.append(thumbnail, parts, link);
    button.onclick = () => compare(m);
    creatures.append(button);
  }
  if (!nearest.length) creatures.textContent = "No creatures nearby. Follow a road out into the wilds.";
  disciplines(scene, equip);
  combinations(equip, nearest[0]);
  showLoadout(scene);
  section(arts ? "combinations" : "disciplines");
  fieldGuide.showModal();
}
