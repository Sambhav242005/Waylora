import { afterEach, expect, it, vi } from "vitest";
import { WorldDirector } from "./director";
import { DISASTER_RULES } from "./disasters";
import { WorldSimulation } from "./simulation";

const { interval } = DISASTER_RULES;
const dry = { weather: "dry", hazard: "wildfire", reason: "The western woods are dry." };
const wet = { weather: "storm", hazard: "landslide", reason: "Rain threatens the pass." };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

afterEach(() => vi.unstubAllGlobals());

function pendingResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(crossing = true) {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(dry));
  const cache = new Map<string, string>();
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => cache.set(key, value)
  });
  const size = 31 * 31;
  const path = Array.from({ length: 31 }, (_, i) => 465 + i);
  const roads = new Uint8Array(size);
  roads.fill(1, path[0], path[30] + 1);
  const world = new WorldSimulation({
    seed: 37,
    columns: 31,
    rows: 31,
    roads,
    ground: new Float32Array(size).fill(25),
    biomes: new Uint8Array(size).fill(5),
    temperature: new Float32Array(size).fill(18),
    water: new Uint8Array(size),
    precipitation: new Uint8Array(size).fill(40),
    downstream: new Int32Array(size).fill(-1),
    crossing: crossing ? [path[15]] : [],
    destination: "Mist",
    journey: { origin: { name: "Fir", tile: path[0] }, destination: { name: "Mist", tile: path[30] }, path }
  });
  const report = vi.fn<(message: string) => void>();
  const create = () =>
    new WorldDirector(
      world,
      "save",
      "High Pass",
      "The forest stands between two towns.",
      { layout: "market", threat: "normal", hazard: "landslide", dominant: "Aura" },
      report
    );
  return { director: create(), create, world, request, report, cache };
}

it("plans asynchronously, applies one hazard and three weather turns, then reports the outcome to the next cycle", async () => {
  const { director, request, world, report } = setup();
  const first = pendingResponse();
  request.mockReturnValueOnce(first.promise);
  director.plan(4);
  expect(request).not.toHaveBeenCalled();
  director.setEnabled(true, 4);
  director.plan(4);
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("/waylore/forecast");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toMatchObject({
    hour: interval,
    seed: 37,
    seal: "sealed",
    dominant: "Aura",
    shards: 4,
    lastHazard: "none",
    story: "The forest stands between two towns."
  });
  expect(director.turn()).toEqual(["seasonal"]);
  world.state.hour = interval - 1;
  first.resolve(Response.json(dry));
  await settle();
  expect(report.mock.lastCall?.[0]).toContain(dry.reason);
  expect(director.turn()).toEqual(["seasonal"]);
  world.state.hour++;
  expect(director.turn("storm")).toEqual(["storm"]);
  expect(director.turn("seasonal")).toEqual(["seasonal"]);
  expect(director.turn()).toEqual(["dry", "wildfire"]);
  world.advance(...director.turn());
  expect(world.state.disaster).toMatchObject({ kind: "wildfire", phase: "warning" });
  for (let i = 0; i < 2; i++) {
    director.plan(5);
    const [weather, hazard] = director.turn();
    expect(weather).toBe("dry");
    expect(hazard).toBeUndefined();
    world.advance(weather, hazard);
  }
  expect(director.turn()).toEqual(["seasonal"]);
  director.plan(5);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toMatchObject({
    hour: interval * 2,
    shards: 5,
    lastHazard: "wildfire"
  });
  director.dispose();
});

it.each(["offline", "unavailable", "invalid"])(
  "keeps the seasonal clock moving when the service is %s",
  async failure => {
    const { director, world, request, cache } = setup();
    if (failure === "offline") request.mockRejectedValueOnce(new TypeError("offline"));
    if (failure === "unavailable") request.mockResolvedValueOnce(new Response(null, { status: 503 }));
    if (failure === "invalid") request.mockResolvedValueOnce(Response.json({ ...wet, hazard: "eruption" }));
    director.setEnabled(true, 0);
    await settle();
    world.state.hour = interval;
    expect(director.turn()).toEqual(["seasonal"]);
    expect(cache.size).toBe(0);
    world.advance(...director.turn());
    expect(world.state.hour).toBe(interval + 1);
  }
);

it("restores a cached decision and avoids a forced storm when there is no storm catchment", async () => {
  const { director, world, request, create } = setup(false);
  request.mockResolvedValueOnce(Response.json(wet));
  director.setEnabled(true, 0);
  await settle();
  director.dispose();
  const resumed = create();
  resumed.setEnabled(true, 0);
  world.state.hour = interval;
  expect(request).toHaveBeenCalledTimes(1);
  expect(resumed.turn()).toEqual(["seasonal", "landslide"]);
});

it("replans for the changed seal and ignores the older response even if it arrives last", async () => {
  const { director, world, request, create } = setup();
  const first = pendingResponse();
  request.mockReturnValueOnce(first.promise).mockResolvedValueOnce(Response.json(wet));
  director.setEnabled(true, 2);
  world.state.realm!.seal = "storm";
  director.plan(2);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body)).seal).toBe("storm");
  await settle();
  first.resolve(Response.json(dry));
  await settle();
  world.state.hour = interval;
  expect(director.turn()).toEqual(["storm", "landslide"]);
  director.dispose();
  const resumed = create();
  resumed.setEnabled(true, 2);
  expect(resumed.turn()).toEqual(["storm", "landslide"]);
});

it("does not apply a superseded forecast when the new seal's request fails", async () => {
  const { director, world, request } = setup();
  director.setEnabled(true, 1);
  await settle();
  world.state.realm!.seal = "crown";
  request.mockRejectedValueOnce(new TypeError("offline"));
  director.plan(1);
  await settle();
  for (const hour of [interval, interval + 1, interval + 2]) {
    world.state.hour = hour;
    expect(director.turn()).toEqual(["seasonal"]);
  }
});

it.each(["disabled", "disposed", "late"])(
  "discards a %s request before it can affect the world or cache",
  async state => {
    const { director, world, request, cache } = setup();
    const pending = pendingResponse();
    request.mockReturnValueOnce(pending.promise);
    director.setEnabled(true, 0);
    if (state === "disabled") director.setEnabled(false, 0);
    if (state === "disposed") director.dispose();
    world.state.hour = state === "late" ? interval + 1 : interval;
    pending.resolve(Response.json(dry));
    await settle();
    expect(director.turn()).toEqual(["seasonal"]);
    expect(cache.size).toBe(0);
  }
);
