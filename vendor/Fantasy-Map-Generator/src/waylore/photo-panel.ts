import { ensureEl as el, htmlEl } from "@/utils/node-utils";
import type { Explorer } from "./explorer";
import { fieldOfView } from "./photo";

const panel = el("photo-panel");
const save = el<HTMLButtonElement>("photo-save");
const status = el("photo-status");
const lens = el<HTMLInputElement>("photo-lens");

export class PhotoPanel {
  private player?: Explorer;

  constructor(exit: () => void) {
    el("photo-close").onclick = exit;
    el("photo-minus").onclick = () => this.player?.photo.zoom(-1);
    el("photo-plus").onclick = () => this.player?.photo.zoom(1);
    el("photo-reset").onclick = () => {
      this.player?.photo.reset();
      this.updateLens();
    };
    lens.oninput = () => {
      this.player?.photo.setLens(lens.valueAsNumber);
      this.updateLens();
    };
    el("photo-knight").onclick = () => {
      this.player?.photo.toggleKnight();
      el("photo-knight").setAttribute("aria-pressed", String(this.player?.photo.knight));
    };
    el("photo-grid").onclick = () => {
      const enabled = panel.toggleAttribute("data-grid");
      el("photo-grid").setAttribute("aria-pressed", String(enabled));
    };
    save.onclick = () => void this.download();
  }

  private updateLens() {
    if (!this.player) return;
    lens.valueAsNumber = this.player.photo.fov;
    const angle = `${lens.value}°`;
    lens.setAttribute("aria-valuetext", angle);
    el("lens-angle").textContent = angle;
  }

  open(player: Explorer) {
    this.player = player;
    player.photo.open(fieldOfView(innerWidth, innerHeight));
    this.updateLens();
    document.body.setAttribute("data-photo", "");
    panel.hidden = false;
    panel.removeAttribute("data-grid");
    el("photo-grid").setAttribute("aria-pressed", "false");
    el("photo-knight").setAttribute("aria-pressed", "true");
    save.disabled = false;
    status.textContent = matchMedia("(pointer: coarse)").matches
      ? "Paused · Drag to frame"
      : "Paused · Drag or use the arrow keys to frame";
  }

  close() {
    this.player?.photo.close();
    this.player = undefined;
    document.body.removeAttribute("data-photo");
    panel.hidden = true;
  }

  key(event: KeyboardEvent) {
    if (!this.player || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const photo = this.player.photo;
    if (key === "k" || key === "escape" || key === "v") {
      if (!event.repeat) el("photo-close").click();
    } else if (event.target === lens && key.startsWith("arrow")) return;
    else if (key === "arrowleft" || key === "q") photo.look(-1 / 96, 0);
    else if (key === "arrowright" || key === "r") photo.look(1 / 96, 0);
    else if (key === "arrowup") photo.look(0, 0.02);
    else if (key === "arrowdown") photo.look(0, -0.02);
    else if (key === "+" || key === "=") photo.zoom(1);
    else if (key === "-") photo.zoom(-1);
    else if (key === "enter" && !(event.target instanceof HTMLButtonElement)) {
      if (!event.repeat) save.click();
    } else return;
    event.preventDefault();
  }

  private async download() {
    const player = this.player;
    if (!player || save.disabled) return;
    save.disabled = true;
    status.textContent = "Preparing PNG…";
    const picture = await player.photo.capture();
    if (this.player !== player) return;
    save.disabled = false;
    if (!picture) {
      status.textContent = "Couldn’t create the PNG. Try again.";
      return;
    }
    const { x, z } = player.combatPosition();
    const url = URL.createObjectURL(picture);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
    const link = htmlEl("a", { href: url, download: `Waylore_x${Math.floor(x)}_z${Math.floor(z)}_${stamp}.png` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    status.textContent = "PNG ready · Game paused";
  }
}
