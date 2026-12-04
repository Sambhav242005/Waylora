import { JOURNEY_DEFAULTS } from "./journey";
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
  action: "start" | "advance" | "walk" | "interact" | "journey-upgrade" | TravelChoice;
  weather?: WeatherMode;
  tiles?: number[];
}

interface Receipt {
  stateHash: string;
  previousHash: string;
  hash: string;
  command: Command;
  audit?: TurnAudit;
}

interface Save {
  version: 1;
  worldHash: string;
  parameters: typeof SIMULATION_DEFAULTS;
  state: SimulationState;
  receipts: Receipt[];
  journeyParameters?: typeof JOURNEY_DEFAULTS;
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
    const bytes = new Uint8Array(layer.byteLength);
    bytes.set(new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    hashes.push(Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""));
  }
  return hashJSON({ metadata, hashes });
}

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("waylore-simulation", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("worlds");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error("Could not open world storage."));
    request.onblocked = () => reject(Error("World storage upgrade is blocked by another tab."));
  });
}

export class SimulationSession {
  private receipts: Receipt[] = [];
  private savedHash: string | undefined;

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
      this.simulation.restore(saved.state);
      this.receipts = saved.receipts;
      this.savedHash = last.hash;
      if (upgraded) {
        await this.record({ hour: this.simulation.state.hour, action: "journey-upgrade" });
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

  async advance(mode: WeatherMode): Promise<TurnAudit> {
    const previous = this.simulation.state;
    try {
      const audit = this.simulation.advance(mode);
      await this.record({ hour: this.simulation.state.hour, action: "advance", weather: mode }, audit);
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

  async walk(tiles: number[], mode: WeatherMode): Promise<boolean> {
    const previous = structuredClone(this.simulation.state),
      count = this.receipts.length;
    try {
      const hours = this.simulation.walk(tiles);
      await this.record({ hour: this.simulation.state.hour, action: "walk", tiles });
      for (let i = 0; i < hours; i++) await this.advance(mode);
      return hours > 0;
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
    const db = await database();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("worlds", "readwrite");
        const store = transaction.objectStore("worlds");
        const request = store.get(this.worldHash);
        let conflict = false;
        request.onsuccess = () => {
          const current = request.result as Save | undefined;
          if (current?.receipts?.at(-1)?.hash !== this.savedHash) {
            conflict = true;
            transaction.abort();
            return;
          }
          store.put(
            {
              version: 1,
              worldHash: this.worldHash,
              parameters: SIMULATION_DEFAULTS,
              journeyParameters: JOURNEY_DEFAULTS,
              state: this.simulation.state,
              receipts: this.receipts
            } satisfies Save,
            this.worldHash
          );
        };
        transaction.oncomplete = () => {
          this.savedHash = this.receipts.at(-1)?.hash;
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () =>
          reject(
            conflict
              ? Error("Another tab saved this world. Reload before advancing further.")
              : (transaction.error ?? Error("World save aborted."))
          );
      });
    } finally {
      db.close();
    }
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
              destination: this.simulation.map.destination,
              journey: this.simulation.map.journey
            },
            parameters: SIMULATION_DEFAULTS,
            journeyParameters: JOURNEY_DEFAULTS,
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
