import { DISASTER_RULES, type Hazard } from "./disasters";
import { JOURNEY_DEFAULTS } from "./journey";
import { REALM_RULES, type RealmAction } from "./realm";
import { database, writeSave } from "./save-store";
import {
  SIMULATION_DEFAULTS,
  type SimulationState,
  type TravelChoice,
  type TurnAudit,
  type WeatherMode,
  type WorldSimulation
} from "./simulation";

interface Command {
  hour: number;
  action: "start" | "advance" | "walk" | "interact" | "journey-upgrade" | "realm-upgrade" | "realm" | TravelChoice;
  decision?: RealmAction;
  weather?: WeatherMode;
  hazard?: Hazard;
  tiles?: number[];
}

interface Receipt {
  stateHash: string;
  previousHash: string;
  hash: string;
  command: Command;
  audit?: TurnAudit;
}

export interface Save {
  version: 1;
  worldHash: string;
  parameters: typeof SIMULATION_DEFAULTS;
  state: SimulationState;
  receipts: Receipt[];
  journeyParameters?: typeof JOURNEY_DEFAULTS;
  realmParameters?: typeof REALM_RULES;
  disasterParameters?: typeof DISASTER_RULES;
}

async function hashJSON(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function serialState(state: SimulationState) {
  return {
    ...state,
    surface: Array.from(state.surface),
    soil: Array.from(state.soil),
    groundwater: Array.from(state.groundwater),
    snow: Array.from(state.snow),
    topsoil: Array.from(state.topsoil),
    sediment: Array.from(state.sediment),
    deposit: Array.from(state.deposit)
  };
}

async function hashState(state: SimulationState): Promise<string> {
  const { surface, soil, groundwater, snow, topsoil, sediment, deposit, ...metadata } = state;
  const hashes: string[] = [];
  for (const layer of [surface, soil, groundwater, snow, topsoil, sediment, deposit]) {
    if (!(layer instanceof Float64Array)) throw Error("Invalid simulation layer.");
    if (!(layer.buffer instanceof ArrayBuffer)) throw Error("Invalid simulation buffer.");
    const bytes = new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    hashes.push(Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""));
  }
  return hashJSON({ metadata, hashes });
}

export class SimulationSession {
  private receipts: Receipt[] = [];
  private savedHash: string | undefined;
  private worker?: Worker;
  private background = typeof Worker !== "undefined" && typeof window !== "undefined";

  get weatherThread(): string {
    return this.worker ? "worker" : this.background ? "ready" : "main";
  }

  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
  }

  private async runTurn(mode: WeatherMode, hazard?: Hazard): Promise<TurnAudit> {
    if (!this.background) return this.simulation.advance(mode, hazard);
    const map = this.worker ? undefined : this.simulation.map;
    try {
      this.worker ??= new Worker(new URL("./turn-worker.ts", import.meta.url), { type: "module" });
      const worker = this.worker;
      const result = await new Promise<{ state: SimulationState; audit: TurnAudit; error?: string }>(
        (resolve, reject) => {
          worker.onmessage = event => resolve(event.data);
          worker.onerror = worker.onmessageerror = () => reject(Error("Weather worker unavailable."));
          worker.postMessage({ map, state: this.simulation.state, mode, hazard });
        }
      );
      if (result.error) throw Error(result.error);
      this.simulation.state = result.state;
      return result.audit;
    } catch {
      this.dispose();
      this.background = false;
      return this.simulation.advance(mode, hazard);
    }
  }

  constructor(
    readonly simulation: WorldSimulation,
    readonly worldHash: string
  ) {}

  async restore(): Promise<boolean> {
    const db = await database();
    try {
      const saved = await new Promise<Save | undefined>((resolve, reject) => {
        const transaction = db.transaction("worlds", "readonly");
        const request = transaction.objectStore("worlds").get(this.worldHash);
        transaction.oncomplete = () => resolve(request.result as Save | undefined);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? Error("World restore aborted."));
      });
      if (!saved) return false;
      if (
        saved.version !== 1 ||
        saved.worldHash !== this.worldHash ||
        JSON.stringify(saved.parameters) !== JSON.stringify(SIMULATION_DEFAULTS) ||
        !Array.isArray(saved.receipts) ||
        saved.receipts.length > 100000
      )
        throw Error("Saved simulation is incompatible with this world or model.");
      if (saved.journeyParameters && JSON.stringify(saved.journeyParameters) !== JSON.stringify(JOURNEY_DEFAULTS))
        throw Error("Saved journey settings are incompatible.");
      if (saved.realmParameters && JSON.stringify(saved.realmParameters) !== JSON.stringify(REALM_RULES))
        throw Error("Saved chapter settings are incompatible.");
      if (saved.disasterParameters && JSON.stringify(saved.disasterParameters) !== JSON.stringify(DISASTER_RULES))
        throw Error("Saved disaster settings are incompatible.");
      let previousHash = this.worldHash;
      for (const receipt of saved.receipts) {
        const { hash, ...body } = receipt;
        if (body.previousHash !== previousHash || (await hashJSON(body)) !== hash)
          throw Error("Saved simulation audit chain is damaged.");
        previousHash = hash;
      }
      const last = saved.receipts.at(-1);
      if (!last || (await hashState(saved.state)) !== last.stateHash)
        throw Error("Saved simulation state hash does not match its audit.");
      const upgraded = !saved.state.journey && Boolean(this.simulation.map.journey);
      const newChapter = !saved.state.realm && Boolean(this.simulation.realm);
      this.simulation.restore(saved.state);
      this.receipts = saved.receipts;
      this.savedHash = last.hash;
      if (upgraded || newChapter) {
        await this.record({ hour: this.simulation.state.hour, action: upgraded ? "journey-upgrade" : "realm-upgrade" });
        await this.persist();
      }
      return true;
    } finally {
      db.close();
    }
  }

  async record(command: Command, audit?: TurnAudit): Promise<void> {
    const body = {
      stateHash: await hashState(this.simulation.state),
      previousHash: this.receipts.at(-1)?.hash ?? this.worldHash,
      command,
      audit
    };
    this.receipts.push({ ...body, hash: await hashJSON(body) });
  }

  async advance(mode: WeatherMode, hazard?: Hazard): Promise<TurnAudit> {
    const previous = this.simulation.state;
    try {
      const preference = previous.hour % DISASTER_RULES.interval === 0 ? hazard : undefined;
      const audit = await this.runTurn(mode, preference);
      await this.record(
        { hour: this.simulation.state.hour, action: "advance", weather: mode, hazard: preference },
        audit
      );
      return audit;
    } catch (error) {
      this.simulation.state = previous;
      throw error;
    }
  }

  async choose(choice: TravelChoice): Promise<void> {
    const previous = structuredClone(this.simulation.state);
    try {
      this.simulation.choose(choice);
      await this.record({ hour: this.simulation.state.hour, action: choice });
    } catch (error) {
      this.simulation.state = previous;
      throw error;
    }
  }

  async walk(tiles: number[], mode: WeatherMode, hazard?: Hazard): Promise<boolean> {
    // Walking replaces the journey object and advancing creates fresh physical layers.
    const previous = { ...this.simulation.state },
      count = this.receipts.length;
    try {
      const hours = this.simulation.walk(tiles);
      await this.record({ hour: this.simulation.state.hour, action: "walk", tiles });
      for (let i = 0; i < hours; i++) await this.advance(mode, hazard);
      return hours > 0;
    } catch (error) {
      this.simulation.state = previous;
      this.receipts.length = count;
      throw error;
    }
  }

  async act(decision: RealmAction): Promise<void> {
    const previous = structuredClone(this.simulation.state);
    const count = this.receipts.length;
    try {
      this.simulation.act(decision);
      await this.record({ hour: this.simulation.state.hour, action: "realm", decision });
      await this.persist();
    } catch (error) {
      this.simulation.state = previous;
      this.receipts.length = count;
      throw error;
    }
  }

  async interact(): Promise<string> {
    const previous = structuredClone(this.simulation.state);
    try {
      const dialogue = this.simulation.interact();
      await this.record({ hour: this.simulation.state.hour, action: "interact" });
      return dialogue;
    } catch (error) {
      this.simulation.state = previous;
      throw error;
    }
  }

  async persist(): Promise<void> {
    const save: Save = {
      version: 1,
      worldHash: this.worldHash,
      parameters: SIMULATION_DEFAULTS,
      journeyParameters: JOURNEY_DEFAULTS,
      realmParameters: REALM_RULES,
      disasterParameters: DISASTER_RULES,
      state: this.simulation.state,
      receipts: this.receipts
    };
    const worker = this.worker;
    const hash = this.receipts.at(-1)?.hash;
    if (worker) {
      await new Promise<void>((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve());
        worker.onerror = worker.onmessageerror = () => {
          this.dispose();
          this.background = false;
          reject(Error("The save worker stopped. Reload the world to check your progress."));
        };
        worker.postMessage({ save, expected: this.savedHash });
      });
    } else await writeSave(save, this.savedHash);
    this.savedHash = hash;
  }

  export(): Blob {
    return new Blob(
      [
        JSON.stringify(
          {
            version: 1,
            worldHash: this.worldHash,
            inputs: {
              seed: this.simulation.map.seed,
              columns: this.simulation.map.columns,
              rows: this.simulation.map.rows,
              crossing: this.simulation.map.crossing,
              hazard: this.simulation.map.hazard,
              spawn: this.simulation.map.spawn,
              destination: this.simulation.map.destination,
              journey: this.simulation.map.journey
            },
            parameters: SIMULATION_DEFAULTS,
            journeyParameters: JOURNEY_DEFAULTS,
            realmParameters: REALM_RULES,
            disasterParameters: DISASTER_RULES,
            state: serialState(this.simulation.state),
            receipts: this.receipts
          },
          null,
          2
        )
      ],
      { type: "application/json" }
    );
  }
}
