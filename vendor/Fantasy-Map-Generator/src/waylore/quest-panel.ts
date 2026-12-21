import { ensureEl as el, htmlEl } from "@/utils/node-utils";
import { bearing, distance } from "./trail-book";
import type { Entry, WorldQuests } from "./world-quests";

export const questDialog = el<HTMLDialogElement>("world-quests");
const page = el("quest-page");
const list = el("quest-list");
const kind = ["World story", "Local mystery", "Aftermath", "Finale"];
const numerals = ["I", "II", "III", "IV"];
const icons = ["Talk", "Inspect", "Signal"] as const;

function button(label: string, press: () => void, id = "") {
  const b = htmlEl("button", { type: "button", textContent: label, onclick: press });
  if (id) b.id = id;
  return b;
}

export class QuestPanel {
  private selected = 0;
  private ready?: boolean;

  constructor(
    readonly quests: WorldQuests,
    private readonly travel: (to?: "wild" | "camp" | "resume") => void
  ) {
    el("quest-close").onclick = () => questDialog.close();
    this.summary();
    this.hud();
  }

  summary() {
    const { entries, tracking } = this.quests;
    const count = entries.filter(e => e.ending).length;
    el("quest-count").textContent = `${count}/${kind.length}`;
    el("quest-teaser").textContent =
      entries[tracking]?.title ?? entries.find(e => e.current)?.title ?? "View your keepsakes";
    el("quest-progress").textContent = `World quests · ${count} of ${kind.length} complete`;
  }

  hud(disabled = true, danger = false) {
    for (const id of ["quest-open", "journal-quests"]) {
      const control = el<HTMLButtonElement>(id);
      if (control.disabled !== disabled) control.disabled = disabled;
    }
    const { quests } = this;
    const ready = quests.ready;
    const walk = el<HTMLButtonElement>("quest-walk");
    const hide = !quests.trip.location || quests.tracking < 0 || ready;
    if (walk.hidden !== hide) walk.hidden = hide;
    if (!hide) {
      const label = danger ? "In combat" : quests.walking ? "Stop walking" : "Walk trail";
      if (walk.textContent !== label) {
        walk.textContent = label;
        walk.setAttribute("aria-pressed", String(quests.walking));
      }
      if (walk.disabled !== (danger || disabled)) walk.disabled = danger || disabled;
    }
    const b = el("quest-open");
    if (ready === this.ready) return;
    this.ready = ready;
    b.hidden = false;
    b.toggleAttribute("data-ready", ready);
    b.querySelector("kbd")!.textContent = ready ? "E" : "L";
    const prop = quests.entries[quests.tracking]?.current?.site.prop;
    b.querySelector("span")!.textContent = ready ? icons[prop === "witness" ? 0 : prop === "beacon" ? 2 : 1] : "Quests";
    b.setAttribute("aria-keyshortcuts", ready ? "E L" : "L");
  }

  open() {
    const { quests } = this;
    this.selected =
      quests.tracking >= 0
        ? quests.tracking
        : Math.max(
            0,
            quests.entries.findIndex(e => e.current)
          );
    el("quest-world").textContent = quests.title;
    el("quest-proverb").textContent = `“${quests.lore.proverb}”`;
    el("quest-source").textContent = quests.localLore ? "Local AI lore" : "Regional lore";
    this.render();
    questDialog.showModal();
    questDialog.scrollTop = 0;
  }

  private notice() {
    const { quests } = this;
    el("quest-message").textContent = quests.conflict
      ? "Quests changed in another tab. Reload to continue."
      : quests.temporary || quests.trip.book.temporary
        ? "Storage unavailable. Quest changes may last only this session."
        : "";
  }

  private select(i: number) {
    this.selected = i;
    this.render();
    page.focus({ preventScroll: true });
    questDialog.scrollTop = 0;
  }

  private render() {
    const { quests, selected } = this;
    const { entries, tracking } = quests;
    const entry = entries[selected];
    this.summary();
    this.notice();
    list.replaceChildren(
      ...kind.map((label, i) => {
        const e = entries[i];
        const selectedQuest = button("", () => this.select(i));
        selectedQuest.disabled = !e;
        selectedQuest.setAttribute("aria-pressed", String(i === selected));
        selectedQuest.append(
          htmlEl("span", { className: "quest-rubric", textContent: `${numerals[i]} · ${label}` }),
          htmlEl("strong", {
            textContent: e?.title ?? (i === 3 ? "Solve the mystery and build a camp" : "Finish the world story")
          }),
          htmlEl("small", {
            textContent: !e
              ? "Locked"
              : e.ending
                ? "✓ Complete"
                : tracking === i
                  ? "◆ Tracking"
                  : e.visits.length
                    ? "In progress"
                    : "Available"
          })
        );
        return selectedQuest;
      })
    );
    const { visits, current, ending } = entry;
    const total = selected === 2 ? 2 : 3;
    const head = htmlEl("div", {
      className: "quest-rubric",
      textContent: ending ? "Quest complete" : `${kind[selected]} · ${visits.length + 1} of ${total}`
    });
    page.replaceChildren(
      head,
      htmlEl("h3", { id: "quest-title", textContent: entry.title }),
      htmlEl("p", { className: "quest-hook", textContent: entry.hook })
    );
    if (visits.length) {
      const notes = htmlEl("details");
      notes.append(htmlEl("summary", { textContent: "Travel notes" }));
      for (const visit of visits)
        notes.append(
          htmlEl("strong", { textContent: visit.goal }),
          htmlEl("p", { textContent: visit.scene }),
          htmlEl("small", { textContent: `◆ ${visit.decision}` })
        );
      page.append(notes);
    }
    if (current) this.objective(entry);
    if (ending) {
      page.append(
        htmlEl("p", { className: "quest-scene", textContent: ending.text }),
        htmlEl("div", { className: "quest-reward", textContent: `✦  Keepsake · ${ending.keepsake}` })
      );
      if (selected === 0) page.append(button(`Aftermath · ${entries[2].title} →`, () => this.select(2), "quest-next"));
      if (selected < 3 && entries[3]?.current)
        page.append(button(`Finale · ${entries[3].title} →`, () => this.select(3), "quest-finale"));
      if (selected >= 2 && quests.camp) {
        page.append(
          htmlEl("p", {
            textContent:
              quests.camp.fate === "ward"
                ? "Your camp now burns with a blue ward flame."
                : quests.camp.fate === "bell"
                  ? "A brass warning bell now hangs at your camp."
                  : "Your camp is open. Return here from any part of the world."
          }),
          button("Travel to camp", () => this.depart("camp"), "quest-camp")
        );
      }
    }
  }

  private depart(where?: "wild" | "camp" | "resume") {
    questDialog.close();
    this.travel(where);
  }

  private objective(entry: Entry) {
    const { quests, selected } = this;
    const beat = entry.current!;
    const { site, scene, options, goal } = beat;
    const tracking = quests.tracking === selected;
    const p = quests.trip.location;
    const onSite = tracking && quests.ready;
    const target = htmlEl("section", { className: "quest-target" });
    target.append(
      htmlEl("span", { className: "quest-rubric", textContent: onSite ? `At ${site.name}` : "Next objective" }),
      htmlEl("h4", { textContent: goal })
    );
    page.append(target);
    if (onSite) {
      if (entry.visits.length === 1 && options.length > 1)
        target.append(htmlEl("p", { className: "quest-clue", textContent: entry.visits[0].scene }));
      target.append(htmlEl("p", { className: "quest-scene", textContent: scene }));
      if (options.length > 1 && !options.some(o => typeof o.result === "string"))
        target.append(htmlEl("small", { textContent: "Your choice will be saved." }));
      const choices = htmlEl("div", { id: "quest-choices" });
      for (const [index, o] of options.entries()) {
        choices.append(
          button(o.label, () => {
            const feedback = quests.choose(selected, beat, index);
            if (feedback) {
              const message = el("quest-message");
              message.textContent = feedback;
              message.scrollIntoView({ block: "nearest" });
              return;
            }
            this.select(selected);
          })
        );
      }
      target.append(choices);
      return;
    }
    const from = p ?? quests.landing;
    const far = distance(from, site) > 34;
    const note = p
      ? `${site.name} · ${bearing(from, site)}`
      : `${site.name} · ${bearing(quests.landing, site)} from Wild landing`;
    target.append(
      htmlEl("p", { textContent: note }),
      htmlEl("small", {
        textContent: "Follow the gold trail in the frontier. Press E or tap the quest action when you arrive."
      })
    );
    const depart = (to?: "wild" | "resume") => {
      if (!tracking && !quests.track(selected)) {
        this.notice();
        return;
      }
      this.summary();
      this.depart(to);
    };
    const actions = htmlEl("div", { className: "quest-buttons" });
    const relocate = (!p && !tracking) || far;
    actions.append(
      button(
        relocate
          ? "Track from Wild landing"
          : !p
            ? "Resume in frontier"
            : tracking
              ? "Back to trail"
              : "Track from here",
        () => depart(relocate ? "wild" : !p ? "resume" : undefined),
        "quest-track"
      )
    );
    if (far) actions.append(button("Track from here", () => depart()));
    if (tracking)
      actions.append(
        button(
          "Stop tracking",
          () => {
            quests.trip.book.track();
            this.select(selected);
          },
          "quest-stop"
        )
      );
    target.append(actions);
  }
}
