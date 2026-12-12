import { advanceDisaster, DISASTER_RULES, type Disaster, type Hazard, validDisaster } from "./disasters";
import {
  initialJourney,
  JOURNEY_DEFAULTS,
  type JourneyPlan,
  type JourneyState,
  journeyGoal,
  validateJourney
} from "./journey";
import {
  actInRealm,
  createRealm,
  moveCart,
  nearby,
  newRealm,
  REALM_RULES,
  type Realm,
  type RealmAction,
  type RealmState,
  validRealm
} from "./realm";
import { weatherFront } from "./weather";

export const SIMULATION_DEFAULTS = {
  hoursPerTurn: 1,
  elevationMetres: 2,
  soilCapacity: 0.16,
  groundwaterCapacity: 0.6,
  infiltration: 0.008,
  percolation: 0.025,
  springRelease: 0.015,
  evaporation: 0.000008,
  channelDepth: 0.3,
  floodDepth: 0.12,
  bridgeClearance: 0.4,
  routingSubsteps: 6,
  transportFraction: 0.8,
  waterTolerance: 0.000001,
  sedimentTolerance: 0.000001,
  erosionRate: 0.00005,
  initialSoil: 0.04,
  initialGroundwater: 0.08,
  initialRiver: 0.08,
  courierDeadline: 18
}; // All values are provisional gameplay defaults requiring calibration.

export type WeatherMode = "seasonal" | "dry" | "storm";
export type TravelChoice = "wait" | "crossing" | "detour";

export interface SimulationMap {
  columns: number;
  rows: number;
  seed: number;
  ground: Float32Array;
  water: Uint8Array;
  roads: Uint8Array;
  biomes: Uint8Array;
  precipitation: Uint8Array;
  temperature: Float32Array;
  downstream: Int32Array;
  crossing: number[];
  destination: string;
  journey?: JourneyPlan;
  hazard?: Hazard;
  buildings?: Uint8Array;
  spawn?: number;
}

export interface WorldEvent {
  hour: number;
  kind:
    | "begin"
    | "closed"
    | "reopened"
    | "flood"
    | "roads_reopened"
    | "wait"
    | "departed"
    | "arrived"
    | "late"
    | "disaster"
    | "realm"
    | "quest";
  text: string;
  reason: string;
}

interface Courier {
  current: number | null;
  status: "ready" | "traveling" | "delivered";
  route: number[];
  progress: number;
  delayed: boolean;
  late: boolean;
}

export interface SimulationState {
  version: 1;
  weather: WeatherMode;
  hour: number;
  surface: Float64Array;
  soil: Float64Array;
  groundwater: Float64Array;
  snow: Float64Array;
  topsoil: Float64Array;
  sediment: Float64Array;
  deposit: Float64Array;
  closed: boolean;
  floodedRoads: number;
  courier: Courier;
  events: WorldEvent[];
  journey?: JourneyState;
  realm?: RealmState;
  disaster?: Disaster;
}

export interface TurnAudit {
  hour: number;
  mode: WeatherMode;
  seed: number;
  waterBefore: number;
  rain: number;
  evaporation: number;
  discharged: number;
  waterAfter: number;
  residual: number;
  sedimentResidual: number;
  sedimentDischarged: number;
  reason: string;
  rejected: string[];
}

const sum = (array: Float64Array) => array.reduce((total, value) => total + value, 0);
const waterTotal = (state: SimulationState) =>
  sum(state.surface) + sum(state.soil) + sum(state.groundwater) + sum(state.snow);
const sedimentTotal = (state: SimulationState) => sum(state.topsoil) + sum(state.sediment) + sum(state.deposit);
const clone = (state: SimulationState): SimulationState => structuredClone(state);

export class WorldSimulation {
  state: SimulationState;
  readonly realm?: Realm;
  private readonly tradeRoad: Set<number>;
  readonly ocean: Uint8Array;
  readonly bed: Float64Array;
  readonly permeability: Float64Array;
  readonly stormCatchment: Uint8Array;
  private readonly offsets: number[];

  private atEdge(i: number): boolean {
    const { columns, rows } = this.map;
    return i < columns || i >= columns * (rows - 1) || i % columns === 0 || i % columns === columns - 1;
  }

  private neighbors(i: number): number[] {
    const { columns, rows } = this.map;
    const cells = [];
    if (i % columns > 0) cells.push(i - 1);
    if ((i % columns) + 1 < columns) cells.push(i + 1);
    if (i >= columns) cells.push(i - columns);
    if (i + columns < columns * rows) cells.push(i + columns);
    return cells;
  }

  constructor(readonly map: SimulationMap) {
    this.realm = map.journey ? createRealm(map.journey, map.seed) : undefined;
    this.tradeRoad = new Set(map.journey?.path);
    const size = map.columns * map.rows;
    const layers = [map.ground, map.water, map.roads, map.biomes, map.precipitation, map.temperature, map.downstream];
    if (map.buildings) layers.push(map.buildings);
    if (size < 1 || layers.some(layer => layer.length !== size)) throw Error("Simulation map dimensions do not match.");
    // Interior runoff uses the same four offsets without storing a JS array per tile.
    this.offsets = [-1, 1, -map.columns, map.columns];
    this.ocean = new Uint8Array(size);
    const queue: number[] = [];
    for (let i = 0; i < size; i++) {
      if (this.atEdge(i) && map.water[i] === 1) {
        this.ocean[i] = 1;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      for (const next of this.neighbors(queue[q])) {
        if (map.water[next] !== 1 || this.ocean[next]) continue;
        this.ocean[next] = 1;
        queue.push(next);
      }
    }
    this.bed = Float64Array.from(
      map.ground,
      (h, i) => h * SIMULATION_DEFAULTS.elevationMetres - (map.water[i] === 2 ? SIMULATION_DEFAULTS.channelDepth : 0)
    );
    this.permeability = Float64Array.from(map.biomes, (biome, i) => {
      const factor = biome === 12 ? 0.2 : biome === 1 || biome === 2 ? 1.6 : biome >= 5 && biome <= 9 ? 1.1 : 0.7;
      return SIMULATION_DEFAULTS.infiltration * factor * (map.roads[i] ? 0.25 : 1);
    });
    this.stormCatchment = new Uint8Array(size);
    const target = map.crossing.find(i => map.water[i] === 2) ?? map.crossing[0];
    if (target !== undefined) {
      // Each tile drains to at most one receiver, so tributaries can share a packed list.
      const upstream = new Int32Array(size).fill(-1);
      const sibling = new Int32Array(size);
      for (let i = 0; i < size; i++) {
        const receiver = map.downstream[i];
        if (receiver < 0 || receiver >= size) continue;
        sibling[i] = upstream[receiver];
        upstream[receiver] = i;
      }
      const catchment = [target];
      this.stormCatchment[target] = 1;
      for (let q = 0; q < catchment.length; q++) {
        for (let i = upstream[catchment[q]]; i >= 0; i = sibling[i]) {
          if (this.stormCatchment[i]) continue;
          this.stormCatchment[i] = 1;
          catchment.push(i);
        }
      }
    }
    const surface = new Float64Array(size),
      soil = new Float64Array(size),
      groundwater = new Float64Array(size);
    const topsoil = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      if (this.ocean[i]) continue;
      if (map.water[i] === 1) surface[i] = Math.max(0.1, (20 - map.ground[i]) * SIMULATION_DEFAULTS.elevationMetres);
      else {
        surface[i] = map.water[i] === 2 ? SIMULATION_DEFAULTS.initialRiver : 0;
        soil[i] = SIMULATION_DEFAULTS.initialSoil;
        groundwater[i] = SIMULATION_DEFAULTS.initialGroundwater;
        topsoil[i] = 0.3;
      }
    }
    this.state = {
      version: 1,
      weather: "seasonal",
      hour: 0,
      surface,
      soil,
      groundwater,
      topsoil,
      snow: new Float64Array(size),
      sediment: new Float64Array(size),
      deposit: new Float64Array(size),
      closed: false,
      floodedRoads: 0,
      courier: {
        current: map.crossing[0] ?? null,
        status: "ready",
        route: [],
        progress: 0,
        delayed: false,
        late: false
      },
      events: []
    };
    this.state.closed = this.crossingClosed();
    if (map.journey) this.state.journey = initialJourney(map.journey);
    if (this.realm) this.state.realm = newRealm();
    this.record(
      "begin",
      map.journey
        ? this.state.journey!.dialogue
        : map.crossing.length
          ? `A courier carries medicine to ${map.destination}. The delivery is due before hour ${SIMULATION_DEFAULTS.courierDeadline}.`
          : "The weather journal begins. This world has no verified road crossing for a courier journey.",
      "The destination and crossing come from the generated world."
    );
  }

  weatherAt(i: number, hour = this.state.hour, mode: WeatherMode = this.state.weather) {
    const x = i % this.map.columns,
      y = Math.floor(i / this.map.columns);
    const phase = this.map.seed * 0.001;
    const season = Math.sin((hour * Math.PI * 2) / (24 * 120) + phase);
    const temperature = this.map.temperature[i] + 4 * season + 3 * Math.sin((hour * Math.PI) / 12 - Math.PI / 2);
    const front = weatherFront(x, y, hour, this.map.seed) * 2 - 1;
    const humidity = Math.min(1, this.map.precipitation[i] / 80);
    const chance = Math.min(0.95, Math.max(0.02, 0.12 + humidity * 0.65 + season * 0.1));
    const wet = (front + 1) / 2 > 1 - chance;
    let rain =
      mode === "dry"
        ? 0
        : mode === "storm"
          ? this.stormCatchment[i] && !this.map.crossing.includes(i)
            ? 0.035
            : 0
          : wet
            ? 0.001 + humidity * 0.003 * Math.max(0, front) + Math.max(0, (front - 0.35) / 0.65) ** 3 * 0.022
            : 0;
    const seal = this.state.realm?.seal;
    if (rain && mode === "seasonal" && this.realm && (seal === "storm" || seal === "crown")) {
      const center = seal === "storm" ? this.realm.vault.tile : this.realm.castle.tile;
      const dx = x - (center % this.map.columns),
        dy = y - Math.floor(center / this.map.columns);
      if (dx * dx + dy * dy <= REALM_RULES.radius ** 2) rain *= REALM_RULES[seal];
    }
    const cloud = mode === "dry" ? 0.05 : Math.min(1, (front + 1) / 2 + (rain > 0 ? 0.3 : 0));
    return { temperature, chance: mode === "dry" ? 0 : mode === "storm" ? Number(rain > 0) : chance, rain, cloud };
  }

  floodDepth(i: number): number {
    if (this.map.water[i] === 1) return 0;
    return Math.max(0, this.state.surface[i] - (this.map.water[i] === 2 ? SIMULATION_DEFAULTS.channelDepth : 0));
  }

  raised(i: number): boolean {
    const realm = this.state.realm;
    return Boolean(realm && (realm.paving.includes(i) || (realm.seal === "causeway" && this.tradeRoad.has(i))));
  }

  flooded(i: number): boolean {
    const limit =
      this.map.roads[i] && this.map.water[i] === 2
        ? SIMULATION_DEFAULTS.bridgeClearance
        : SIMULATION_DEFAULTS.floodDepth;
    return this.floodDepth(i) >= limit + (this.raised(i) ? REALM_RULES.clearance : 0);
  }

  dangerAt(i: number): number {
    const event = this.state.disaster;
    if (event?.phase !== "active" || !event.tiles.includes(i)) return 0;
    return event.kind === "wildfire" ? DISASTER_RULES.wildfireDamage : DISASTER_RULES.landslideDamage;
  }

  blocked(i: number): boolean {
    return this.flooded(i) || this.dangerAt(i) > 0;
  }

  // A traveler caught inside the footprint can still walk out.
  canStep(from: number, to: number): boolean {
    if (this.dangerAt(to) && !this.dangerAt(from)) return false;
    return !this.flooded(to) || this.floodDepth(to) < this.floodDepth(from);
  }

  act(action: RealmAction): void {
    const { realm, journey } = this.state;
    if (!realm || !journey || !this.realm) throw Error("This map has no connected trade road.");
    if (action.kind === "pave" || action.kind === "lift") {
      if (!this.map.roads[journey.tile]) throw Error("Stand on a road first.");
    } else {
      const hall = action.kind === "causeway" || action.kind === "crown" ? this.realm.castle : this.realm.vault;
      if (!nearby(hall, journey.tile, this.map.columns) || this.blocked(hall.tile))
        throw Error("Entrance out of reach.");
    }
    const text = actInRealm(realm, action, this.realm, journey.tile, this.map.columns);
    this.state.closed = this.crossingClosed();
    this.state.floodedRoads = this.map.roads.reduce(
      (count, road, i) => count + Number(Boolean(road) && this.flooded(i)),
      0
    );
    this.record("realm", text, `Player chose ${action.kind} at road position ${journey.tile}.`);
  }

  private crossingClosed(): boolean {
    return this.map.crossing.some(i => this.blocked(i));
  }

  private record(kind: WorldEvent["kind"], text: string, reason: string): void {
    this.state.events.push({ hour: this.state.hour, kind, text, reason });
  }

  advance(mode: WeatherMode, hazard?: Hazard): TurnAudit {
    if (!["seasonal", "dry", "storm"].includes(mode)) throw Error("Unknown weather mode.");
    if (hazard !== undefined && hazard !== "wildfire" && hazard !== "landslide") throw Error("Unknown disaster.");
    const previous = this.state,
      next = clone(previous);
    const before = waterTotal(previous),
      sedimentBefore = sedimentTotal(previous);
    let rain = 0,
      evaporation = 0,
      discharged = 0,
      sedimentDischarged = 0;
    const d = SIMULATION_DEFAULTS;
    for (let i = 0; i < next.surface.length; i++) {
      if (this.ocean[i]) continue;
      const weather = this.weatherAt(i, previous.hour, mode);
      rain += weather.rain;
      if (weather.temperature < 0) next.snow[i] += weather.rain;
      else {
        const melt = Math.min(next.snow[i], weather.temperature * 0.0003);
        next.snow[i] -= melt;
        next.surface[i] += weather.rain + melt;
      }
      let demand = Math.max(0, weather.temperature + 5) * d.evaporation;
      const surfaceLoss = Math.min(next.surface[i], demand);
      next.surface[i] -= surfaceLoss;
      demand -= surfaceLoss;
      evaporation += surfaceLoss;
      if (this.map.water[i] !== 1) {
        const soilLoss = Math.min(next.soil[i], demand * 0.4);
        next.soil[i] -= soilLoss;
        evaporation += soilLoss;
        const capacity = d.soilCapacity * Math.min(1, (next.topsoil[i] + next.deposit[i]) / 0.3);
        const infiltrated = Math.min(next.surface[i], Math.max(0, capacity - next.soil[i]), this.permeability[i]);
        next.surface[i] -= infiltrated;
        next.soil[i] += infiltrated;
        const recharge = Math.min(
          Math.max(0, next.soil[i] - capacity * 0.45) * d.percolation,
          d.groundwaterCapacity - next.groundwater[i]
        );
        next.soil[i] -= recharge;
        next.groundwater[i] += recharge;
        const spring = next.groundwater[i] * d.springRelease * (this.map.water[i] === 2 ? 1 : 0.1);
        next.groundwater[i] -= spring;
        next.surface[i] += spring;
      }
    }
    for (let substep = 0; substep < d.routingSubsteps; substep++) {
      const transfers = new Float64Array(next.surface.length),
        sedimentTransfers = new Float64Array(next.surface.length);
      for (let i = 0; i < next.surface.length; i++) {
        const volume = next.surface[i];
        if (this.ocean[i] || volume <= 0) continue;
        if (this.atEdge(i)) {
          const loss = volume * d.transportFraction;
          const sedimentLoss = next.sediment[i] * d.transportFraction;
          transfers[i] -= loss;
          discharged += loss;
          sedimentTransfers[i] -= sedimentLoss;
          sedimentDischarged += sedimentLoss;
          continue;
        }
        const head = this.bed[i] + volume;
        let totalDrop = 0;
        for (const offset of this.offsets) {
          const n = i + offset;
          totalDrop += Math.max(0, head - this.bed[n] - next.surface[n]);
        }
        if (!totalDrop) continue;
        const outflow = Math.min(volume * d.transportFraction, totalDrop * 0.1);
        const eroded = this.map.water[i] === 1 ? 0 : Math.min(next.topsoil[i], outflow * d.erosionRate);
        next.topsoil[i] -= eroded;
        next.sediment[i] += eroded;
        const sedimentOut = (next.sediment[i] * outflow) / volume;
        transfers[i] -= outflow;
        sedimentTransfers[i] -= sedimentOut;
        for (const offset of this.offsets) {
          const n = i + offset;
          const fraction = Math.max(0, head - this.bed[n] - next.surface[n]) / totalDrop;
          const transfer = outflow * fraction,
            sediment = sedimentOut * fraction;
          if (this.ocean[n]) {
            discharged += transfer;
            sedimentDischarged += sediment;
          } else {
            transfers[n] += transfer;
            sedimentTransfers[n] += sediment;
          }
        }
      }
      for (let i = 0; i < next.surface.length; i++) {
        next.surface[i] = Math.max(0, next.surface[i] + transfers[i]);
        next.sediment[i] = Math.max(0, next.sediment[i] + sedimentTransfers[i]);
        const settled = next.sediment[i] * (next.surface[i] < 0.03 ? 0.2 : 0.01);
        next.sediment[i] -= settled;
        next.deposit[i] += settled;
      }
    }
    next.hour++;
    next.weather = mode;
    evaporation += advanceDisaster(this.map, next, hazard);
    const after = waterTotal(next);
    const residual = before + rain - evaporation - discharged - after;
    const sedimentResidual = sedimentBefore - sedimentDischarged - sedimentTotal(next);
    if (Math.abs(residual) > d.waterTolerance || Math.abs(sedimentResidual) > d.sedimentTolerance) {
      throw Error(
        `Simulation conservation failed. Water residual ${residual}, sediment residual ${sedimentResidual}. Turn rolled back.`
      );
    }
    this.state = next;
    const closed = this.crossingClosed();
    if (closed !== previous.closed)
      this.record(
        closed ? "closed" : "reopened",
        closed
          ? `Rising water closes the medicine courier's crossing toward ${this.map.destination}.`
          : `The water recedes and the crossing toward ${this.map.destination} reopens.`,
        closed
          ? "Measured water depth exceeds the crossing safety limit."
          : "All crossing tiles are below the safety limit."
      );
    next.closed = closed;
    next.floodedRoads = this.map.roads.reduce((count, road, i) => count + Number(Boolean(road) && this.flooded(i)), 0);
    if (Boolean(next.floodedRoads) !== Boolean(previous.floodedRoads))
      this.record(
        next.floodedRoads ? "flood" : "roads_reopened",
        next.floodedRoads
          ? `Floodwater makes ${next.floodedRoads} road ${next.floodedRoads === 1 ? "tile" : "tiles"} unsafe. Travelers must check their routes.`
          : "Floodwater has receded from the road network. Previously submerged routes can be used again.",
        "Road safety follows measured water depth at every tile. Local closures can occur while the courier's crossing remains open."
      );
    if (next.realm && this.map.journey) {
      moveCart(next.realm, this.map.journey.path, i => this.blocked(i));
      if (next.realm.waiting !== previous.realm?.waiting)
        this.record(
          "realm",
          next.realm.waiting
            ? "The trade cart stopped at an unsafe stretch of road."
            : "The trade cart is moving again.",
          "The driver checks each road tile for floodwater and active disasters."
        );
    }
    this.moveCourier();
    return {
      hour: next.hour,
      seed: this.map.seed,
      mode,
      waterBefore: before,
      rain,
      evaporation,
      discharged,
      waterAfter: after,
      residual,
      sedimentResidual,
      sedimentDischarged,
      reason:
        "Apply local weather, conserve water through infiltration and storage, then move surface water along hydraulic gradients.",
      rejected: ["Create flood water without a source.", "Drain a basin before its water reaches the rim."]
    };
  }

  private moveCourier(): void {
    const journey = this.state.journey;
    if (journey && this.map.journey) {
      if (
        journey.phase === "carrying" &&
        !journey.late &&
        journey.deadline !== null &&
        this.state.hour > journey.deadline
      ) {
        journey.late = true;
        this.record(
          "quest",
          `Your delivery to ${this.map.journey.destination.name} is overdue. The healer will need to ration the remaining medicine.`,
          "The clock passed the pickup deadline before handover."
        );
      }
      return;
    }
    const courier = this.state.courier;
    if (courier.status === "delivered" || !this.map.crossing.length) return;
    if (!courier.late && this.state.hour > SIMULATION_DEFAULTS.courierDeadline) {
      courier.late = true;
      this.record(
        "late",
        `The medicine delivery to ${this.map.destination} misses its deadline.`,
        "The simulation clock passed the deadline before arrival."
      );
    }
    if (courier.status !== "traveling") return;
    const next = courier.route[courier.progress];
    if (next !== undefined && this.blocked(next)) {
      if (!courier.delayed)
        this.record(
          "wait",
          "The courier shelters beside the road until the route is safe.",
          "The next route tile is unsafe."
        );
      courier.delayed = true;
      return;
    }
    courier.delayed = false;
    if (next !== undefined) {
      courier.current = next;
      courier.progress++;
    }
    if (courier.progress < courier.route.length) return;
    courier.status = "delivered";
    this.record(
      "arrived",
      `The courier reaches the far bank on the road toward ${this.map.destination} with the medicine${courier.late ? ", after the deadline" : " before the deadline"}.`,
      "Every traversed route tile was checked against the current flood depth."
    );
  }

  choose(choice: TravelChoice): void {
    if (this.state.journey) throw Error("You are the courier. Walk to the marked shop and interact there.");
    if (!this.map.crossing.length || this.state.courier.status === "delivered")
      throw Error("No active courier journey.");
    if (choice === "wait") {
      this.state.courier.status = "ready";
      this.record("wait", "The courier chooses to wait for safer conditions.", "Player chose to wait.");
      return;
    }
    if (!["crossing", "detour"].includes(choice)) throw Error("Unknown travel choice.");
    if (choice === "crossing" && this.crossingClosed())
      throw Error("No safe connected road is available across the flooded crossing. Wait or find a road detour.");
    const courier = this.state.courier;
    const start = courier.current ?? this.map.crossing[0];
    const destination = this.map.crossing.at(-1)!;
    const parent = new Int32Array(this.bed.length).fill(-2),
      queue = [start];
    parent[start] = -1;
    for (let q = 0; q < queue.length && parent[destination] === -2; q++) {
      const i = queue[q];
      for (const n of this.neighbors(i)) {
        if (parent[n] !== -2 || this.blocked(n) || this.map.water[n] === 1) continue;
        if (!this.map.roads[n] || (this.map.water[n] === 2 && !this.map.roads[n])) continue;
        if (choice === "detour" && this.map.crossing.includes(n) && n !== start && n !== destination) continue;
        if (Math.abs(this.map.ground[n] - this.map.ground[i]) > 6) continue;
        parent[n] = i;
        queue.push(n);
      }
    }
    if (parent[destination] === -2)
      throw Error("No safe connected road is available for that choice. Wait and try again.");
    const route: number[] = [];
    for (let i = destination; i !== start; i = parent[i]) route.push(i);
    route.reverse();
    courier.status = "traveling";
    courier.route = route;
    courier.progress = 0;
    courier.delayed = false;
    this.record(
      "departed",
      `The courier takes ${choice === "detour" ? "an alternate connected road" : "the available road across the valley"} toward ${this.map.destination}.`,
      `A road search verified ${route.length} safe steps. Travel advances one tile per hour (default).`
    );
  }

  restore(value: unknown): void {
    if (!value || typeof value !== "object") throw Error("Invalid simulation save.");
    const state = value as SimulationState;
    if (
      state.version !== 1 ||
      !["seasonal", "dry", "storm"].includes(state.weather) ||
      !Number.isSafeInteger(state.hour) ||
      state.hour < 0
    )
      throw Error("Unsupported simulation save.");
    const keys = ["surface", "soil", "groundwater", "snow", "topsoil", "sediment", "deposit"] as const;
    for (const key of keys) {
      const layer = state[key];
      if (
        !(layer instanceof Float64Array) ||
        layer.length !== this.bed.length ||
        !layer.every(n => Number.isFinite(n) && n >= 0 && n <= 1000000)
      )
        throw Error(`Invalid saved ${key}.`);
    }
    if (
      !state.soil.every(n => n <= SIMULATION_DEFAULTS.soilCapacity) ||
      !state.groundwater.every(n => n <= SIMULATION_DEFAULTS.groundwaterCapacity) ||
      !state.topsoil.every(n => n <= 0.3)
    )
      throw Error("Saved storage exceeds soil or groundwater capacity.");
    const courier = state.courier;
    if (
      !courier ||
      !(
        courier.current === null ||
        (Number.isInteger(courier.current) && courier.current >= 0 && courier.current < this.bed.length)
      ) ||
      !["ready", "traveling", "delivered"].includes(courier.status) ||
      !Array.isArray(courier.route) ||
      courier.route.length > this.bed.length ||
      !courier.route.every(i => Number.isInteger(i) && i >= 0 && i < this.bed.length) ||
      !courier.route.every(
        (i, index) =>
          this.map.roads[i] &&
          this.map.water[i] !== 1 &&
          (!index || this.neighbors(courier.route[index - 1]).includes(i))
      ) ||
      !Number.isInteger(courier.progress) ||
      courier.progress < 0 ||
      courier.progress > courier.route.length ||
      typeof courier.delayed !== "boolean" ||
      typeof courier.late !== "boolean" ||
      typeof state.closed !== "boolean" ||
      !Number.isInteger(state.floodedRoads) ||
      state.floodedRoads < 0 ||
      state.floodedRoads > this.bed.length ||
      !Array.isArray(state.events) ||
      state.events.length > 100000 ||
      !state.events.every(
        e =>
          e &&
          Number.isSafeInteger(e.hour) &&
          e.hour >= 0 &&
          e.hour <= state.hour &&
          [
            "begin",
            "closed",
            "reopened",
            "flood",
            "roads_reopened",
            "wait",
            "departed",
            "arrived",
            "late",
            "disaster",
            "realm",
            "quest"
          ].includes(e.kind) &&
          typeof e.text === "string" &&
          e.text.length <= 2000 &&
          typeof e.reason === "string" &&
          e.reason.length <= 2000
      )
    ) {
      throw Error("Invalid saved story state.");
    }
    if (state.journey && !validateJourney(state.journey, this.map)) throw Error("Invalid saved player journey.");
    if (state.disaster !== undefined && !validDisaster(this.map, state.hour, state.disaster))
      throw Error("Invalid saved disaster.");
    if (
      state.realm !== undefined &&
      (!state.realm ||
        !this.realm ||
        !this.map.journey ||
        !validRealm(state.realm, this.realm, this.map.journey, this.map.roads))
    )
      throw Error("Invalid saved realm.");
    const previous = this.state;
    this.state = clone(state);
    if (this.realm && !this.state.realm) this.state.realm = newRealm();
    if (
      this.crossingClosed() !== state.closed ||
      this.map.roads.reduce((count, road, i) => count + Number(Boolean(road) && this.flooded(i)), 0) !==
        state.floodedRoads
    ) {
      this.state = previous;
      throw Error("Saved crossing state is inconsistent.");
    }
    if (!this.state.journey && this.map.journey) {
      this.state.journey = initialJourney(this.map.journey);
      this.record(
        "quest",
        this.state.journey.dialogue,
        "Added a playable delivery journey to the existing saved world."
      );
    }
  }

  walk(tiles: number[]): number {
    if (!this.state.journey || tiles.length > 24) throw Error("Invalid walking command.");
    const journey = { ...this.state.journey };
    for (const tile of tiles) {
      if (
        !Number.isInteger(tile) ||
        !this.neighbors(journey.tile).includes(tile) ||
        this.ocean[tile] ||
        !this.canStep(journey.tile, tile) ||
        Math.abs(this.map.ground[tile] - this.map.ground[journey.tile]) > 6
      )
        throw Error("That step is blocked by terrain, water or a disaster.");
      journey.tile = tile;
      journey.walked++;
      journey.remainder++;
    }
    const hours = Math.floor(journey.remainder / JOURNEY_DEFAULTS.tilesPerHour);
    journey.remainder %= JOURNEY_DEFAULTS.tilesPerHour;
    this.state.journey = journey;
    return hours;
  }

  interact(): string {
    const plan = this.map.journey,
      journey = this.state.journey;
    if (!plan || !journey) throw Error("There is no active delivery journey.");
    const goal = journeyGoal(plan, journey);
    const distance = Math.hypot(
      (goal.tile % this.map.columns) - (journey.tile % this.map.columns),
      Math.floor(goal.tile / this.map.columns) - Math.floor(journey.tile / this.map.columns)
    );
    if (distance > JOURNEY_DEFAULTS.interactionRadius) throw Error(`Walk closer to the marked shop in ${goal.name}.`);
    if (this.blocked(goal.tile)) throw Error("Floodwater blocks the shop entrance. Wait for safer conditions.");
    if (journey.phase === "pickup") {
      journey.phase = "carrying";
      journey.deadline =
        this.state.hour + Math.max(8, Math.ceil(plan.path.length / JOURNEY_DEFAULTS.tilesPerHour) * 2 + 4);
      journey.dialogue = `“Take this medicine to the healer in ${plan.destination.name} by hour ${journey.deadline}. Stay on the road and check the river before crossing.”`;
    } else if (journey.phase === "carrying") {
      journey.late ||= this.state.hour > journey.deadline!;
      journey.gold += journey.late ? JOURNEY_DEFAULTS.latePayment : JOURNEY_DEFAULTS.payment;
      journey.phase = "return";
      journey.dialogue = journey.late
        ? `“We had to ration our remaining medicine while waiting. Here are ${JOURNEY_DEFAULTS.latePayment} coins. Bring this urgent resupply request back to ${plan.origin.name}.”`
        : `“You arrived in time to replenish our medicine. Here are ${JOURNEY_DEFAULTS.payment} coins. Bring this river report back to ${plan.origin.name} so the next courier can plan the trip.”`;
    } else if (journey.phase === "return") {
      journey.phase = "complete";
      journey.gold += JOURNEY_DEFAULTS.reportPayment;
      journey.dialogue = journey.late
        ? `“The resupply request is received. We will prepare another shipment. Take ${JOURNEY_DEFAULTS.reportPayment} coins for bringing word back.”`
        : `“Your river report will help the next delivery. Take ${JOURNEY_DEFAULTS.reportPayment} coins. You have completed the round trip.”`;
    } else return journey.dialogue;
    this.record(
      "quest",
      journey.dialogue,
      `Player interacted with the shop in ${goal.name} at hour ${this.state.hour}.`
    );
    return journey.dialogue;
  }
}
