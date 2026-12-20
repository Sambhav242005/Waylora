import { ensureEl as el } from "@/utils/node-utils";
import { BLESSINGS, type Encounters, POWER_INFO } from "./encounters";
import type { Shrine } from "./sanctuaries";
import { shrineIcon } from "./shrine-art";
import { bearingTo, distanceTo, ShrineTrail, shrineState, warden } from "./shrine-hunt";
import type { Terrain } from "./terrain";

export const shrineDialog = el<HTMLDialogElement>("shrine-guide");
el("shrine-close").onclick = () => shrineDialog.close();

export class ShrineGuide {
  trail?: ShrineTrail;
  private readonly key: string;

  constructor(
    private readonly scene: Encounters,
    private readonly terrain: Terrain,
    hash: string
  ) {
    this.key = `waylore-trail-${hash}`;
    try {
      const power = localStorage.getItem(this.key);
      const shrine = scene.shrines.find(s => s.power === power && !scene.blessings.includes(s.power));
      if (shrine) this.trail = new ShrineTrail(shrine, terrain);
    } catch {
      // Tracking also works in memory.
    }
  }

  track(shrine?: Shrine) {
    this.trail = shrine ? new ShrineTrail(shrine, this.terrain) : undefined;
    try {
      if (shrine) localStorage.setItem(this.key, shrine.power);
      else localStorage.removeItem(this.key);
    } catch {
      // The trail can be selected again on reload.
    }
  }

  open(player: { x: number; z: number }, select: (shrine?: Shrine) => void, courier: boolean) {
    const { scene } = this;
    const list = el("shrine-list");
    list.replaceChildren();
    const count = scene.blessings.length;
    const complete = count === scene.shrines.length;
    el("blessing-count").textContent = `${count} of ${scene.shrines.length} blessings claimed`;
    el("shrine-hint").textContent = complete
      ? "Every shrine in this land bears your mark."
      : `Track a shrine, defeat its Warden, then claim the blessing beside the altar.${courier ? " Tracking pauses courier guidance." : ""}`;
    const shrines = [...scene.shrines].sort((a, b) => distanceTo(a, player) - distanceTo(b, player));
    for (const shrine of shrines) {
      const state = shrineState(scene, shrine);
      const active = this.trail?.shrine === shrine;
      const guardian = warden(scene, shrine);
      const entry = document.createElement("article");
      entry.style.setProperty("--hue", POWER_INFO[shrine.power].color);
      entry.dataset.state = state;
      entry.classList.toggle("tracked", active);
      const icon = document.createElement("canvas");
      icon.width = icon.height = 68;
      const ctx = icon.getContext("2d");
      if (ctx) shrineIcon(ctx, 34, 34, 68, shrine.power, state, active);
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = shrine.name;
      const info = document.createElement("small");
      info.textContent =
        state === "claimed"
          ? "Blessing active"
          : `${bearingTo(shrine, player)} · ${state === "ready" ? "Ready to claim" : `${guardian?.name} · ${guardian?.hp} HP`}`;
      details.append(name, `${shrine.power} · ${BLESSINGS[shrine.power]}`, info);
      entry.append(icon, details);
      if (state === "claimed") {
        const mark = document.createElement("b");
        mark.textContent = "Claimed";
        entry.append(mark);
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.setAttribute("aria-pressed", String(active));
        button.textContent = active ? "Untrack" : "Track";
        button.setAttribute("aria-label", `${button.textContent} ${shrine.name}`);
        button.onclick = () => {
          select(active ? undefined : shrine);
          shrineDialog.close();
        };
        entry.append(button);
      }
      list.append(entry);
    }
    shrineDialog.showModal();
  }
}
