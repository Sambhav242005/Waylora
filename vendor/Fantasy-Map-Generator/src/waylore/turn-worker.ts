import type { Hazard } from "./disasters";
import { writeSave } from "./save-store";
import { type SimulationMap, type SimulationState, type WeatherMode, WorldSimulation } from "./simulation";
import type { Save } from "./simulation-session";

let world: WorldSimulation;

self.onmessage = async ({
  data
}: MessageEvent<
  | { map?: SimulationMap; state: SimulationState; mode: WeatherMode; hazard?: Hazard }
  | { save: Save; expected?: string }
>) => {
  try {
    if ("save" in data) {
      await writeSave(data.save, data.expected);
      self.postMessage({ saved: true });
      return;
    }
    if (data.map) world = new WorldSimulation(data.map);
    world.state = data.state;
    const audit = world.advance(data.mode, data.hazard);
    const state = world.state;
    const { surface, soil, groundwater, snow, topsoil, sediment, deposit } = state;
    self.postMessage(
      { state, audit },
      { transfer: [surface, soil, groundwater, snow, topsoil, sediment, deposit].map(layer => layer.buffer) }
    );
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Weather turn failed." });
  }
};
