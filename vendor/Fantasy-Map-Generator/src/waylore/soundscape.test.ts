import { afterEach, expect, it, vi } from "vitest";
import { FUSIONS } from "./fusion";
import { Soundscape } from "./soundscape";

class Parameter {
  value = 0;
  targets: number[] = [];
  setValueAtTime(value: number) {
    this.value = value;
  }
  setTargetAtTime(value: number) {
    this.targets.push(value);
  }
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
  cancelScheduledValues() {}
}

class AudioNodeStub {
  pan = new Parameter();
  gain = new Parameter();
  frequency = new Parameter();
  onended?: () => void;
  stop = vi.fn();
  start = vi.fn();
  connect(node: AudioNodeStub) {
    return node;
  }
}

class Context {
  currentTime = 0;
  sampleRate = 8000;
  destination = new AudioNodeStub();
  gains: AudioNodeStub[] = [];
  buffers: AudioNodeStub[] = [];
  tones: AudioNodeStub[] = [];
  panners: AudioNodeStub[] = [];
  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }
  private node(collection: AudioNodeStub[]) {
    const node = new AudioNodeStub();
    collection.push(node);
    return node;
  }
  createGain() {
    return this.node(this.gains);
  }
  createBufferSource() {
    return this.node(this.buffers);
  }
  createOscillator() {
    return this.node(this.tones);
  }
  createStereoPanner() {
    return this.node(this.panners);
  }
  createBiquadFilter() {
    return new AudioNodeStub();
  }
  close = vi.fn(async () => {});
  suspend = vi.fn(async () => {});
  resume = vi.fn(async () => {});
}

const dry = { rain: 0, temperature: 18 };
function setup() {
  const scene: Parameters<Soundscape["update"]>[0] = { dodgeTime: 0, hurtTime: 0, shards: 3, blessings: ["Aura"] };
  const context = new Context();
  const createContext = vi.fn(function AudioContext() {
    return context;
  });
  vi.stubGlobal("AudioContext", createContext);
  const sound = new Soundscape();
  const frame = (paused = false) => sound.update(scene, dry, 12, paused);
  return { sound, scene, context, createContext, frame };
}

afterEach(() => vi.unstubAllGlobals());

it("waits for opt-in, stays silent on unsupported devices and cleans up on disable", async () => {
  const { sound, context, createContext, frame } = setup();
  frame();
  expect(createContext).not.toHaveBeenCalled();
  expect(await sound.toggle()).toBe(true);
  frame();
  expect(context.resume).toHaveBeenCalledOnce();
  expect(await sound.toggle()).toBe(false);
  expect(context.close).toHaveBeenCalledOnce();
  frame();
  expect(createContext).toHaveBeenCalledOnce();
  vi.stubGlobal("AudioContext", undefined);
  expect(await sound.toggle()).toBe(false);
  expect(sound.enabled).toBe(false);
});

it("closes the graph if audio activation is rejected", async () => {
  const { sound, context } = setup();
  context.resume.mockRejectedValueOnce(new Error("Unsupported device"));
  expect(await sound.toggle()).toBe(false);
  expect(context.close).toHaveBeenCalledOnce();
});

it("uses one wind and rain loop with daylight birds, fading the rain below freezing", async () => {
  const { sound, scene, context, frame } = setup();
  await sound.toggle();
  for (let i = 0; i < 100; i++) frame();
  expect(context.buffers).toHaveLength(1);
  const [, wind, rain] = context.gains;
  expect(wind.gain.targets).toHaveLength(1);
  expect(rain.gain.targets).toEqual([0]);
  context.currentTime = 4;
  sound.update(scene, { rain: 0.025, temperature: 5 }, 12, false);
  expect(rain.gain.targets.at(-1)).toBeGreaterThan(0);
  context.currentTime = 6;
  sound.update(scene, { rain: 0.025, temperature: -1 }, 12, false);
  expect(rain.gain.targets.at(-1)).toBe(0);
  context.currentTime = 8;
  sound.update(scene, dry, 23, false);
  expect(context.tones).toHaveLength(0);
  context.currentTime = 9;
  frame();
  expect(context.tones).toHaveLength(2);
});

it("sounds each combat action once and cancels pending voices across a pause or world change", async () => {
  const { sound, scene, context, frame } = setup();
  await sound.toggle();
  frame();
  const action = { x: 1, z: 2, time: 0.2, duration: 0.24, powers: scene.blessings };
  scene.cast = { ...action, kind: "slash", hit: true, toX: 2, toZ: 2 };
  frame();
  scene.impact = { kind: "slash", age: 0 };
  frame();
  scene.cast = { ...scene.cast, kind: "bolt" };
  frame();
  scene.cast = undefined;
  scene.wave = { ...action, radius: 3, echo: false };
  frame();
  scene.dodgeTime = 0.3;
  scene.hurtTime = 0.2;
  frame();
  scene.dodgeTime = 0.2;
  scene.hurtTime = 0.1;
  frame();
  expect(context.buffers).toHaveLength(5);
  expect(context.tones).toHaveLength(4);
  scene.blessings.push("Magic");
  scene.shards++;
  frame();
  frame();
  expect(context.tones).toHaveLength(8);
  frame(true);
  frame(true);
  expect(context.suspend).toHaveBeenCalledOnce();
  expect(context.gains[0].gain.value).toBe(0);
  for (const voice of context.tones) expect(voice.stop).toHaveBeenLastCalledWith();
  frame();
  sound.update({ ...scene, shards: 31 }, dry, 10, false);
  expect(context.tones).toHaveLength(8);
  sound.dispose();
  expect(sound.enabled).toBe(false);
});

it("sounds one dodge cue and one success chord, including on a dry frontier trip", async () => {
  const { sound, scene, context } = setup();
  await sound.toggle();
  const update = (dodge = false, paused = false) => sound.update(scene, undefined, 1, paused, { dodge });
  update();
  update(true);
  const warned = context.tones.length;
  expect(warned).toBeGreaterThan(0);
  for (let n = 0; n < 8; n++) update(true);
  expect(context.tones).toHaveLength(warned);
  scene.impact = { kind: "dodge", age: 0 };
  update();
  update();
  expect(context.tones).toHaveLength(warned + 2);
  update(false, true);
  expect(context.suspend).toHaveBeenCalledOnce();
  update();
  expect(context.tones).toHaveLength(warned + 2);
  expect(context.gains[2].gain.targets.at(-1)).toBe(0);
});

it("rings twice per approach, keeps the bell quiet across a pause and prioritises dodge warnings", async () => {
  const { sound, scene, context, frame } = setup();
  const approach = (id: string, pan: number, dodge = false) =>
    sound.update(scene, undefined, 23, false, { dodge, bell: { id, pan } });
  await sound.toggle();
  frame();
  approach("a", -0.75);
  const notes = context.tones.length;
  expect(notes).toBeGreaterThan(1);
  expect(context.panners[0].pan.value).toBe(-0.75);
  expect(context.tones.some(tone => tone.start.mock.calls[0][0] > 0.2)).toBe(true);
  for (let k = 0; k < 100; k++) approach("a", 0.1);
  frame(true);
  context.currentTime = 12;
  approach("a", 0.5);
  expect(context.tones).toHaveLength(notes);
  approach("b", 0.6, true);
  expect(context.panners).toHaveLength(1);
  approach("b", 0.55);
  expect(context.panners.at(-1)!.pan.value).toBe(0.55);
  frame();
  approach("b", 0.7);
  expect(context.panners).toHaveLength(2);
});

it("follows stride rather than frame count and leaves room for combat over footsteps", async () => {
  const { sound, scene, context } = setup();
  await sound.toggle();
  const step = (index: number, surface: "path" | "water") =>
    sound.update(scene, dry, 1, false, { dodge: false, step: { index, surface } });
  step(0, "path");
  for (let i = 0; i < 60; i++) step(1, "path");
  expect(context.buffers).toHaveLength(2);
  const boots = context.buffers.at(-1);
  context.currentTime += 0.25;
  step(2, "water");
  expect(context.buffers).toHaveLength(3);
  expect(context.buffers.at(-1)).not.toBe(boots);
  for (let i = 3; i < 30; i++) {
    context.currentTime += 0.25;
    step(i, "water");
  }
  expect(context.buffers.length).toBeLessThan(14);
  const before = context.tones.length;
  scene.hurtTime = 0.2;
  step(30, "path");
  expect(context.tones.length).toBeGreaterThan(before);
});

it("sounds a different two-note harmony for every fusion while limiting simultaneous voices", async () => {
  const { sound, scene, context, frame } = setup();
  await sound.toggle();
  frame();
  const chords = new Set<string>();
  for (const art of FUSIONS) {
    const count = context.tones.length;
    scene.burst = { art, time: 0.8, duration: 0.8, x: 1, z: 2, targets: [] };
    frame();
    frame();
    const tones = context.tones.slice(count);
    expect(tones).toHaveLength(2);
    chords.add(
      tones
        .map(tone => tone.frequency.value)
        .sort()
        .join(",")
    );
    for (const tone of tones) tone.onended?.();
    context.buffers.at(-1)?.onended?.();
  }
  expect(chords.size).toBe(10);
  const voices = () => context.tones.length + context.buffers.length;
  const before = voices();
  for (let i = 0; i < 50; i++) {
    scene.shards++;
    frame();
  }
  expect(voices() - before).toBeLessThanOrEqual(14);
});
