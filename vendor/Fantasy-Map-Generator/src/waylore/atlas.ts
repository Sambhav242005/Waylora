import { ensureEl as el } from "@/utils/node-utils";
import { censusCSV, peoplePerRoof, totals } from "./census";
import type { Explorer } from "./explorer";
import type { SettlementCount, Terrain } from "./terrain";

export const censusDialog = el<HTMLDialogElement>("census");
const query = el<HTMLInputElement>("census-query");
const type = el<HTMLSelectElement>("census-type");
const card = el("postcard");
const number = new Intl.NumberFormat("en-US");
let places: SettlementCount[] = [];
let index = 0,
  elapsed = 0,
  playing = false;
let startView: () => void;
let seed = 0;

export function setupAtlas(terrain: Terrain, title: string, goToMap: () => void) {
  stopTour();
  seed = terrain.seed;
  startView = goToMap;
  places = [...terrain.census].sort((a, b) => b.population - a.population || a.id - b.id);
  el("census-title").textContent = title;
  el<HTMLButtonElement>("census-open").disabled = !places.length;
  el<HTMLButtonElement>("tour-start").disabled = !places.length;
  query.value = type.value = "";
}

function filtered() {
  const phrase = query.value.trim().toLowerCase();
  return places.filter(p => (!type.value || type.value === p.type) && p.name.toLowerCase().includes(phrase));
}

function showCounts() {
  const rows = filtered(),
    total = totals(rows);
  el("census-summary").textContent = rows.length
    ? `${total.cities} cities · ${rows.length - total.cities} towns · ${number.format(total.population)} people · ${total.roofs} roofs · ${total.villagers} villagers · ${total.farms} farms`
    : "No settlements match your search.";
  el<HTMLButtonElement>("census-export").disabled = !rows.length;
  const body = el("census-body");
  body.replaceChildren(
    ...rows.map(place => {
      const tr = document.createElement("tr");
      const button = document.createElement("button");
      const sameName = places.some(other => other !== place && other.name === place.name);
      button.textContent = sameName ? `${place.name} · ${place.x}, ${place.z}` : place.name;
      button.onclick = () => openPlace(places.indexOf(place), false);
      tr.insertCell().append(button);
      tr.style.setProperty("--size", `${(100 * place.population) / Math.max(1, rows[0].population)}%`);
      for (const value of [
        place.type,
        place.population,
        place.roofs,
        place.villagers,
        place.farms,
        peoplePerRoof(place)
      ]) {
        tr.insertCell().textContent = typeof value === "number" ? number.format(value) : (value ?? "—");
      }
      return tr;
    })
  );
  body.parentElement!.parentElement!.scrollTop = 0;
}

el("census-open").onclick = () => {
  stopTour();
  showCounts();
  censusDialog.showModal();
  query.focus();
};
el("census-close").onclick = () => censusDialog.close();
query.oninput = type.onchange = showCounts;
el("census-export").onclick = () => {
  const link = document.createElement("a");
  link.download = `waylore-${seed}-settlements.csv`;
  link.href = URL.createObjectURL(new Blob(["\uFEFF", censusCSV(filtered())], { type: "text/csv;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};

export function stopTour() {
  card.hidden = true;
  playing = false;
}

function setPlace(i: number) {
  index = (i + places.length) % places.length;
  elapsed = 0;
  const place = places[index];
  el("postcard-index").textContent = `${place.type} · ${index + 1} / ${places.length} · ${place.x}, ${place.z}`;
  el("postcard-name").textContent = place.name;
  el("postcard-caption").textContent =
    `${number.format(place.population)} people · ${place.roofs} roof${place.roofs === 1 ? "" : "s"} · ${place.villagers} villager${place.villagers === 1 ? "" : "s"} · ${place.farms} farm${place.farms === 1 ? "" : "s"}`;
  el("tour-play").textContent = playing ? "Pause" : "Play";
}

function openPlace(i: number, play: boolean) {
  censusDialog.close();
  startView();
  card.hidden = false;
  playing = play;
  setPlace(i);
  el("tour-play").focus({ preventScroll: true });
}
el("tour-start").onclick = () => openPlace(0, true);
el("tour-prev").onclick = () => setPlace(index - 1);
el("tour-next").onclick = () => setPlace(index + 1);
el("tour-end").onclick = stopTour;
el("tour-play").onclick = () => {
  playing = !playing;
  el("tour-play").textContent = playing ? "Pause" : "Play";
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export function updateTour(explorer: Explorer, seconds: number) {
  if (card.hidden) return;
  if (playing && !document.hidden) elapsed += seconds;
  if (elapsed >= 6) setPlace(index + 1);
  const place = places[index];
  const progress = reduced.matches ? 0.5 : elapsed / 6;
  explorer.frameTown(place.x + 0.5, place.z + 0.5, progress);
}
