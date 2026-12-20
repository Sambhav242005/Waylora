import { createEl, ensureEl as el, htmlEl } from "@/utils/node-utils";
import type { Place } from "./frontier";
import { bearing, distance, MAX_PINS, PAGES, REACH, type Site, type TrailBook } from "./trail-book";
import { symbols, TrailChart } from "./trail-chart";

export const mapDialog = el<HTMLDialogElement>("trail-map");
const chart = el<HTMLCanvasElement>("atlas-chart");
const nameBox = el<HTMLInputElement>("pin-name");
const tabs = ["near", "saved", "story"] as const;
type Tab = (typeof tabs)[number];
const coords = (p: Place) => `${Math.floor(p.x)}, ${Math.floor(p.z)}`;
const count = (book: TrailBook) => `${book.pages.length}/${PAGES.length}`;

function icon(kind: Site["kind"]) {
  const svg = createEl("svg", "", {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.6",
    "stroke-linejoin": "round",
    "aria-hidden": "true"
  });
  svg.append(createEl("path", "", { d: symbols[kind] }));
  return svg;
}

export class TrailMap {
  readonly chart: TrailChart;
  private p: Place = { x: 0, z: 0 };
  private rotation = 0;
  private near: Site[] = [];
  private selected?: Site;
  private draft?: Place;
  private tab: Tab = "near";
  private page = 0;

  constructor(private readonly book: TrailBook) {
    this.chart = new TrailChart(book);
    el("map-close").onclick = () => mapDialog.close();
    for (const tab of tabs) el(`atlas-${tab}`).onclick = () => this.show(tab);
    el("track-point").onclick = () => this.choose();
    el("clear-track").onclick = () => {
      book.track();
      this.update();
    };
    el("pin-here").onclick = () => this.startPin(this.p, true);
    el("rename-pin").onclick = () => {
      if (this.selected?.kind === "pin") this.startPin(this.selected, true);
    };
    el("remove-pin").onclick = () => {
      if (this.selected?.kind !== "pin") return;
      book.remove(this.selected);
      this.show("saved");
    };
    el("cancel-pin").onclick = () => this.show(this.tab);
    el("new-pin").onsubmit = e => {
      e.preventDefault();
      if (!this.draft) return;
      const pin = book.pin(this.draft, nameBox.value);
      if (!pin) {
        el("trail-notice").textContent = !nameBox.value.trim()
          ? "Give this pin a name."
          : `All ${MAX_PINS} pins are in use. Remove a saved pin first.`;
        return;
      }
      this.show("saved", pin);
      el("track-point").focus({ preventScroll: true });
    };
    chart.onclick = e => {
      const point = this.chart.pick(chart, e);
      if ("kind" in point) this.show(point.kind === "pin" ? "saved" : "near", point);
      else this.startPin(point, true);
    };
    chart.onkeydown = e => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.startPin(this.draft ?? this.p, true);
        return;
      }
      const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
      const dz = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
      if (!dx && !dz) return;
      e.preventDefault();
      const p = this.draft ?? this.p;
      this.startPin({ x: p.x + dx, z: p.z + dz }, false);
    };
    el("next-arch").onclick = () => {
      const next = this.unread();
      if (next) this.follow(next);
    };
    el("wear-cloak").onclick = () => {
      book.toggleCloak();
      this.update();
    };
  }

  mini(p: Place, rotation: number) {
    const text = count(this.book);
    if (el("pages-found").textContent !== text) el("pages-found").textContent = text;
    this.chart.draw(el<HTMLCanvasElement>("trail-mini"), p, rotation, this.book.tracked, true);
  }

  open(p: Place, rotation: number, read = false) {
    this.p = { x: p.x, z: p.z };
    this.rotation = rotation;
    const arch = read && this.book.readable(p);
    const page = arch ? this.book.read(p, arch) : undefined;
    this.page = page ?? Math.max(0, this.book.pages.length - 1);
    this.survey();
    el("atlas-location").textContent = `${this.book.field.at(p.x, p.z).village ?? "Wilderness"} · ${coords(p)}`;
    const target = this.book.tracked;
    mapDialog.showModal();
    mapDialog.scrollTop = 0;
    this.show(
      page !== undefined ? "story" : target && !this.near.some(s => s.id === target.id) ? "saved" : "near",
      target
    );
  }

  resize() {
    if (mapDialog.open) this.paint();
  }

  private survey() {
    this.near = this.book.nearby(this.p);
    this.chart.locate(this.p, this.near);
    el("pages-found").textContent = count(this.book);
  }

  private unread() {
    if (this.book.complete) return;
    return this.near.find(s => s.kind === "arch" && this.book.pageOf(s) < 0);
  }

  private saved() {
    const { pins, towns, pages, tracked } = this.book;
    const saved = [...pins, ...towns, ...pages];
    if (tracked && !saved.some(s => s.id === tracked.id)) saved.unshift(tracked);
    return saved;
  }

  private startPin(p: Place, focus: boolean) {
    this.draft = "kind" in p && p.kind === "pin" ? p : this.chart.snap(p);
    if (this.tab === "story") this.tab = "near";
    this.selected = undefined;
    const previous = this.book.pins.find(s => distance(s, this.draft!) < 0.1);
    nameBox.value = previous?.name ?? "";
    el("pin-coords").textContent = coords(this.draft);
    el("save-pin").textContent = previous ? "Rename" : "Save pin";
    this.update();
    if (focus) {
      nameBox.focus();
      nameBox.select();
    }
  }

  private show(tab: Tab, selection?: Site) {
    this.draft = undefined;
    this.tab = tab;
    this.selected =
      selection ?? (tab === "near" ? (this.unread() ?? this.near[0]) : tab === "saved" ? this.saved()[0] : undefined);
    this.update();
    el("atlas-sites").scrollTop = 0;
    if (this.selected) {
      const list = el("atlas-sites");
      const row = list.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (row) list.scrollTop = row.offsetTop - list.offsetTop;
    }
  }

  private follow(destination?: Site) {
    this.book.track(destination);
    mapDialog.close();
  }

  private choose() {
    const s = this.selected;
    if (!s) return;
    if (s.kind === "arch") {
      const page = this.book.pageOf(s);
      if (page >= 0 && distance(this.p, s) <= REACH) {
        this.page = page;
        this.show("story");
        return;
      }
      if (page < 0 && distance(this.p, s) <= REACH && !this.book.complete) {
        this.page = this.book.read(this.p, s) ?? 0;
        this.survey();
        this.show("story");
        return;
      }
    }
    this.follow(s.id === this.book.tracked?.id ? undefined : s);
  }

  private update() {
    for (const tab of tabs) el(`atlas-${tab}`).setAttribute("aria-pressed", String(this.tab === tab));
    el("story-count").textContent = count(this.book);
    const story = this.tab === "story";
    el("trail-tale").hidden = !story;
    el("atlas-sites").hidden = story;
    el("atlas-detail").hidden = story || !!this.draft || !this.selected;
    el("new-pin").hidden = !this.draft;
    el("clear-track").hidden = !this.book.tracked;
    el("trail-notice").textContent = this.book.temporary ? "Changes are only available in this session." : "";
    if (story) this.story();
    else {
      const places = this.tab === "near" ? this.near : this.saved();
      const list = el("atlas-sites");
      list.replaceChildren(...places.map(s => this.row(s)));
      if (!places.length)
        list.append(
          htmlEl("p", {
            textContent:
              this.tab === "near"
                ? "No landmarks in sight. Look beyond the campaign coast."
                : "Place a pin, visit a village or read a stone to record it here."
          })
        );
      this.details();
    }
    this.paint();
  }

  private row(s: Site) {
    const button = htmlEl("button", { type: "button" });
    button.dataset.kind = s.kind;
    button.dataset.x = String(s.x);
    button.dataset.z = String(s.z);
    button.setAttribute("aria-pressed", String(s.id === this.selected?.id));
    const label = htmlEl("span", { textContent: this.book.title(s) });
    if (this.book.tracked?.id === s.id) label.append(htmlEl("small", { textContent: "Tracking" }));
    button.append(icon(s.kind), label, htmlEl("b", { textContent: bearing(this.p, s) }));
    button.onclick = () => {
      this.selected = s;
      this.draft = undefined;
      el("new-pin").hidden = true;
      el("atlas-detail").hidden = false;
      for (const item of el("atlas-sites").querySelectorAll("button"))
        item.setAttribute("aria-pressed", String(item === button));
      this.details();
      this.paint();
    };
    return button;
  }

  private paint() {
    const point = this.tab === "story" ? this.book.pages[this.page] : (this.draft ?? this.selected);
    this.chart.draw(chart, this.p, this.rotation, point);
  }

  private details() {
    const s = this.selected;
    if (!s) return;
    const reading = s.kind === "arch" && (this.book.pageOf(s) >= 0 || !this.book.complete);
    const hint = reading && this.book.pageOf(s) < 0 ? "Walk to the arch to read its stone." : coords(s);
    el("bell-invite").hidden = !reading || this.book.pageOf(s) >= 0;
    el("point-title").textContent = this.book.title(s);
    el("point-detail").textContent = `${bearing(this.p, s)} · ${hint}`;
    el("track-point").textContent =
      reading && distance(this.p, s) <= REACH
        ? "Read stone"
        : this.book.tracked?.id === s.id
          ? "Stop tracking"
          : "Track";
    el("remove-pin").hidden = s.kind !== "pin";
    el("rename-pin").hidden = s.kind !== "pin";
  }

  private story() {
    const { book } = this;
    const entries = book.pages;
    el("chapters").replaceChildren(
      ...PAGES.map((story, i) => {
        const button = htmlEl("button", {
          type: "button",
          textContent: ["I", "II", "III", "IV", "V"][i],
          disabled: !entries[i]
        });
        button.setAttribute("aria-label", entries[i] ? story.title : `Unread chapter ${i + 1}`);
        button.setAttribute("aria-pressed", String(i === this.page && !!entries[i]));
        button.onclick = () => {
          this.page = i;
          this.update();
          el("chapters").querySelectorAll("button")[i].focus();
        };
        return button;
      })
    );
    const page = entries[this.page] && PAGES[this.page];
    el("page-title").textContent = page?.title ?? "Five stones";
    el("page-text").textContent =
      page?.text ??
      "Look under the old arches for a ferryman’s account of the flood. Read five different stones to earn the blue tidecloak.";
    const next = el<HTMLButtonElement>("next-arch");
    next.hidden = book.complete;
    const unread = this.unread();
    next.disabled = !unread;
    next.textContent = unread ? "Track next arch" : "Try Journal → Wild landing for more arches";
    const cloak = el("wear-cloak");
    cloak.hidden = !book.complete;
    cloak.textContent = book.wearing ? "Return to red cloak" : "Wear the tidecloak";
  }
}
