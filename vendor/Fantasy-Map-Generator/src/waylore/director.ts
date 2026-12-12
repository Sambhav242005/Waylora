import { DISASTER_RULES, type Hazard } from "./disasters";
import type { WeatherMode, WorldSimulation } from "./simulation";
import type { WorldDirection } from "./terrain";

interface Forecast {
  weather: WeatherMode;
  hazard: Hazard;
  reason: string;
}

interface Proposal extends Forecast {
  start: number;
  seal: string;
}

function valid(value: Forecast): boolean {
  return (
    value &&
    ["seasonal", "storm", "dry"].includes(value.weather) &&
    ["wildfire", "landslide"].includes(value.hazard) &&
    typeof value.reason === "string" &&
    value.reason.length <= 160
  );
}

const interval = DISASTER_RULES.interval;
const duration = 3;

// Plan one cycle ahead. A slow or offline model cannot hold up the world clock.
export class WorldDirector {
  private proposal?: Proposal;
  private requested = "";
  private lastHazard: Hazard | "none" = "none";
  private readonly key: string;
  private abort?: AbortController;
  private enabled = false;

  constructor(
    private readonly world: WorldSimulation,
    hash: string,
    private readonly title: string,
    private readonly story: string,
    private readonly direction: WorldDirection,
    private readonly render: (message: string) => void
  ) {
    this.key = `waylore-forecast-${hash}`;
    try {
      const value = JSON.parse(localStorage.getItem(this.key) ?? "null");
      if (valid(value) && Number.isSafeInteger(value.start) && value.start % interval === 0) this.proposal = value;
    } catch {
      /* Persistent storage is optional. */
    }
  }

  setEnabled(on: boolean, shards: number) {
    if (on && this.enabled) return;
    this.enabled = on;
    this.requested = "";
    this.abort?.abort();
    if (!on) this.render("Seasonal simulation · local director off");
    else this.plan(shards);
  }

  dispose() {
    this.enabled = false;
    this.abort?.abort();
  }

  plan(shards: number) {
    if (!this.enabled) return;
    const { hour, realm, floodedRoads, disaster } = this.world.state;
    if (disaster) this.lastHazard = disaster.kind;
    const seal = realm?.seal ?? "none";
    if (this.proposal && this.proposal.seal !== seal) this.proposal = undefined;
    const current = this.proposal;
    if (current && current.start <= hour && hour < current.start + duration) {
      this.render(`Hour ${current.start} · ${current.weather} · ${current.hazard} risk. ${current.reason}`);
      return;
    }
    const start = Math.ceil(Math.max(1, hour) / interval) * interval;
    if (current?.start === start && current.seal === seal) {
      this.render(this.summary(current));
      return;
    }
    const requestKey = `${start}/${seal}`;
    if (this.requested === requestKey) return;
    this.requested = requestKey;
    this.abort?.abort();
    const controller = new AbortController();
    this.abort = controller;
    this.render("Planning the next weather front locally…");
    const body = {
      title: this.title,
      story: this.story,
      seed: this.world.map.seed,
      hour: start,
      seal,
      floodedRoads,
      shards,
      dominant: this.direction.dominant,
      lastHazard: this.lastHazard
    };
    void fetch("/waylore/forecast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    })
      .then(async response => {
        if (!response.ok) throw Error("Director unavailable.");
        const value: Forecast = await response.json();
        if (!valid(value)) throw Error("Invalid forecast.");
        if (controller.signal.aborted || this.world.state.hour > start) return;
        const choice = { ...value, start, seal };
        this.proposal = choice;
        this.render(this.summary(choice));
        try {
          localStorage.setItem(this.key, JSON.stringify(choice));
        } catch {
          /* Continue without caching. */
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) this.render("Local forecast unavailable. Seasonal simulation continues.");
      });
  }

  private summary(choice: Proposal) {
    return `Next front · hour ${choice.start} · ${choice.weather} · ${choice.hazard} risk. ${choice.reason}`;
  }

  turn(manual?: WeatherMode): [WeatherMode, Hazard?] {
    if (manual) return [manual];
    const plan = this.proposal;
    const { hour, realm } = this.world.state;
    if (
      !this.enabled ||
      !plan ||
      hour < plan.start ||
      hour >= plan.start + duration ||
      plan.seal !== (realm?.seal ?? "none")
    )
      return ["seasonal"];
    const mode = plan.weather === "storm" && !this.world.stormCatchment.some(Boolean) ? "seasonal" : plan.weather;
    return [mode, hour === plan.start ? plan.hazard : undefined];
  }
}
