import type { Discipline, Encounters } from "./encounters";

type Scene = Pick<Encounters, "cast" | "wave" | "burst" | "dodgeTime" | "hurtTime" | "shards" | "blessings">;
interface Weather {
  rain: number;
  temperature: number;
}

// A shared D minor pentatonic scale gives each pair a distinct chord.
const note: Record<Discipline, number> = {
  Magic: 587.33,
  Aura: 440,
  Machines: 293.66,
  Alchemy: 349.23,
  Summoning: 523.25
};

function noiseBuffer(context: AudioContext) {
  const noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
  const samples = noise.getChannelData(0);
  // Keep audio independent of map generation's random sequence.
  let seed = 17;
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    samples[i] = seed / 2147483648 - 1;
  }
  return noise;
}

class Mix {
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private readonly wind: GainNode;
  private readonly rain: GainNode;
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private nextWeather = 0;
  private nextBird = 3;
  private active = true;
  private previous?: Scene;
  private cast?: Scene["cast"];
  private wave?: Scene["wave"];
  private burst?: Scene["burst"];
  private dodge = 0;
  private hurt = 0;
  private shards = 0;
  private blessings = 0;

  constructor(readonly context: AudioContext) {
    this.master = context.createGain();
    this.master.gain.value = 0.48;
    this.master.connect(context.destination);
    this.noise = noiseBuffer(context);
    const loop = context.createBufferSource();
    loop.buffer = this.noise;
    loop.loop = true;
    const layer = (type: BiquadFilterType, frequency: number) => {
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      const volume = context.createGain();
      volume.gain.value = 0;
      loop.connect(filter).connect(volume).connect(this.master);
      return volume;
    };
    this.wind = layer("lowpass", 490);
    this.rain = layer("bandpass", 2900);
    loop.start();
  }

  private voice(source: AudioScheduledSourceNode, output: AudioNode, volume: number, seconds: number, delay: number) {
    const start = this.context.currentTime + delay;
    const level = this.context.createGain();
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(volume, start + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    output.connect(level).connect(this.master);
    this.voices.add(source);
    source.onended = () => this.voices.delete(source);
    source.start(start);
    source.stop(start + seconds);
  }

  private tone(from: number, to: number, seconds: number, level: number, delay = 0) {
    if (this.voices.size >= 14) return;
    const osc = this.context.createOscillator();
    osc.type = from < 220 ? "triangle" : "sine";
    const start = this.context.currentTime + delay;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + seconds * 0.7);
    this.voice(osc, osc, level, seconds, delay);
  }

  private rush(from: number, to: number, seconds: number, level: number) {
    if (this.voices.size >= 14) return;
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(from, this.context.currentTime);
    filter.frequency.exponentialRampToValueAtTime(to, this.context.currentTime + seconds * 0.52);
    source.connect(filter);
    this.voice(source, filter, level, seconds, 0);
  }

  private ambience(weather: Weather, hour: number) {
    const now = this.context.currentTime;
    if (now < this.nextWeather) return;
    this.nextWeather = now + 0.5;
    const day = hour % 24 >= 6 && hour % 24 < 18;
    const wet = Math.sqrt(Math.min(1, Math.max(0, weather.rain) / 0.02));
    const gust = 0.024 * Math.sin(now * 0.63) + 0.018 * Math.cos(now * 0.91);
    this.wind.gain.setTargetAtTime((day ? 0.085 : 0.115) + gust + wet * 0.075, now, 0.65);
    this.rain.gain.setTargetAtTime(weather.temperature < 0 ? 0 : wet * 0.105, now, 0.5);
    if (now < this.nextBird || !day || weather.temperature < 3 || wet > 0.3) return;
    this.nextBird = now + 15 + 6 * Math.sin(now * 0.55);
    const pitch = 1750 + 230 * Math.cos(now);
    this.tone(pitch, pitch * 1.34, 0.16, 0.015);
    this.tone(pitch * 1.23, pitch * 0.88, 0.21, 0.012, 0.18);
  }

  private cues(scene: Scene) {
    const { cast, wave, burst, dodgeTime, hurtTime, blessings, shards } = scene;
    if (cast && cast !== this.cast) {
      if (cast.kind === "slash") {
        this.rush(3100, 480, 0.24, 0.42);
        if (cast.hit) this.tone(165, 65, 0.17, 0.17, 0.08);
      } else {
        const pitch = note[cast.powers[0]];
        this.tone(pitch, pitch * 2, 0.26, 0.095);
        this.rush(900, 3200, 0.33, 0.17);
      }
    }
    if (wave && wave !== this.wave) {
      this.tone(145, 38, 0.64, 0.29, 0.12);
      this.rush(1100, 180, 0.7, 0.48);
    }
    if (burst && burst !== this.burst) {
      this.rush(280, 2600, 0.65, 0.29);
      for (const power of burst.art.powers) this.tone(note[power], note[power], 1.18, 0.125);
    }
    if (dodgeTime > this.dodge) this.rush(1200, 350, 0.36, 0.32);
    if (hurtTime > this.hurt) this.tone(190, 61, 0.32, 0.21);
    if (shards > this.shards) this.tone(880, 1175, 0.47, 0.058, 0.15);
    if (blessings.length > this.blessings) {
      const pitch = note[blessings[blessings.length - 1]];
      this.tone(pitch, pitch, 1.4, 0.12);
      this.tone(pitch * 1.5, pitch * 1.5, 1.45, 0.09, 0.16);
      this.tone(pitch * 2, pitch * 2, 1.6, 0.05, 0.32);
    }
  }

  update(scene: Scene, weather: Weather, hour: number) {
    if (!this.active) {
      this.active = true;
      this.master.gain.setTargetAtTime(0.48, this.context.currentTime, 0.035);
      void this.context.resume().catch(() => this.suspend());
    }
    this.ambience(weather, hour);
    if (this.previous === scene) this.cues(scene);
    this.previous = scene;
    this.cast = scene.cast;
    this.wave = scene.wave;
    this.burst = scene.burst;
    this.hurt = scene.hurtTime;
    this.dodge = scene.dodgeTime;
    this.shards = scene.shards;
    this.blessings = scene.blessings.length;
  }

  suspend() {
    if (!this.active) return;
    this.active = false;
    this.master.gain.cancelScheduledValues(this.context.currentTime);
    this.master.gain.setValueAtTime(0, this.context.currentTime);
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
    this.previous = undefined;
    this.nextWeather = 0;
    void this.context.suspend().catch(() => {});
  }
}

export class Soundscape {
  private mix?: Mix;

  get enabled() {
    return !!this.mix;
  }

  async toggle(): Promise<boolean> {
    if (this.mix) {
      this.dispose();
      return false;
    }
    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      const mix = new Mix(context);
      this.mix = mix;
      await context.resume();
      return this.mix === mix;
    } catch {
      if (context && this.mix?.context === context) this.mix = undefined;
      if (context) void context.close().catch(() => {});
      return false;
    }
  }

  update(scene: Scene, weather: Weather, hour: number, paused: boolean) {
    if (paused) this.suspend();
    else this.mix?.update(scene, weather, hour);
  }

  suspend() {
    this.mix?.suspend();
  }

  dispose() {
    const mix = this.mix;
    this.mix = undefined;
    if (!mix) return;
    mix.suspend();
    void mix.context.close().catch(() => {});
  }
}
