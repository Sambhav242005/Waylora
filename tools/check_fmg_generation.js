const assert = require("node:assert/strict");
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { chromium } = require("../vendor/Fantasy-Map-Generator/node_modules/playwright");

const app = process.env.WAYLORE_WORLD_URL || "http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/";
const output = "runs/fmg_valley_review";
const seed = 31821;
const stories = [
  {
    id: "alder-reach",
    description: "Call this world The Alder Reach. A broad temperate coast with pine forests, golden meadows and rolling green uplands. An inland river winds down to the sea through wooded slopes. The northern highland has tall rocky ridges. Regular rain keeps the landscape lush. The sea borders one side of an otherwise connected land.",
    templates: ["highIsland", "peninsula", "continents", "pangea"],
  },
  {
    id: "mistbreak-isles",
    description: "Call this world The Mistbreak Isles. A wet archipelago of many separated islands, with deep channels of open ocean occupying most of the map. Low grassy shores and a few weathered hills. Frequent rain and rivers on the biggest islands.",
    templates: ["archipelago"],
  },
];

async function nativeSummary(page) {
  return page.locator("iframe[data-current]").contentFrame().locator("html").evaluate(() => {
    const { grid, pack, options } = window.FMG;
    return {
      seed: options.map.seed,
      template: options.generation.template,
      landCells: grid.cells.h.filter(height => height >= 20).length,
      cells: grid.cells.h.length,
      rivers: pack.rivers.length,
      routes: pack.routes.length,
      precipitation: options.map.climate.precipitation,
      temperatures: options.map.climate.temperature,
    };
  });
}

async function checkValley(page, label) {
  const audit = await page.evaluate(() => JSON.parse(sessionStorage.getItem("waylore-terrain-audit")));
  const valley = audit.decisions[1].valley;
  assert(valley?.loweredCells > 0, `${label} should have a carved valley`);
  const visit = page.getByRole("button", { name: `Visit ${valley.name} valley` });
  await visit.click();
  const bank = valley.crossingPath[0];
  const coordinate = `${bank % audit.parameters.columns}, ${Math.floor(bank / audit.parameters.columns)}`;
  await page.waitForFunction(target => document.querySelector("#position").textContent === target, coordinate);
  await page.screenshot({ path: `${output}/${label}-valley.png` });

  const checks = await page.evaluate(async () => {
    const { COLUMNS, cellAt, sampleNativeWorld, terrainAudit } = await import(new URL("terrain.ts", location.href).href);
    const { Explorer } = await import(new URL("explorer.ts", location.href).href);
    const native = document.querySelector("iframe[data-current]").contentWindow.FMG;
    const base = sampleNativeWorld(native, false);
    const refined = sampleNativeWorld(native);
    const { crossingPath, crossing, profile } = refined.valley;
    const audit = JSON.parse(sessionStorage.getItem("waylore-terrain-audit"));
    const repeat = await terrainAudit(refined, audit.nativeHash);
    const oldCount = native.pack.rivers.filter(river =>
      (river.points ?? river.cells.map(cell => native.pack.cells.p[cell]).filter(Boolean)).length >= 4).length;
    const anchorPreserved = crossingPath.every(i => base.roads[i] && refined.roads[i] && base.heights[i] === refined.heights[i]);
    const insideSite = refined.heights.every((height, i) => height === base.heights[i]
      || (!base.roads[i] && base.water[i] !== 1 && height < base.heights[i]
        && Math.hypot(i % COLUMNS - crossing % COLUMNS, Math.floor(i / COLUMNS) - Math.floor(crossing / COLUMNS))
          < audit.parameters.valleyRadius));
    const walker = new Explorer(document.createElement("canvas"), refined);
    walker.visitValley();
    let reached = [];
    for (const target of crossingPath) {
      const x = target % COLUMNS + .5, z = Math.floor(target / COLUMNS) + .5;
      for (let step = 0; step < 18; step++) {
        const position = walker.position();
        const dx = x - position.x, dz = z - position.z;
        const remaining = Math.abs(dx) + Math.abs(dz);
        if (remaining < .02) break;
        walker.draw(Math.min(remaining / 12, 1 / 120), Math.abs(dz) > .02 ? -Math.sign(dz) : 0,
          Math.abs(dx) > .02 ? Math.sign(dx) : 0, 96, 96);
      }
      const position = walker.position();
      reached.push(cellAt(position.x, position.z));
    }
    return { anchorPreserved, insideSite, reached, oldCount,
      downstreamProfile: profile.every((height, i) => i === 0 || height <= profile[i - 1]),
      deepCrossing: refined.water[crossing] === 2,
      banksOnLand: refined.water[crossingPath[0]] === 0 && refined.water[crossingPath.at(-1)] === 0,
      shallowAndDeepPixels: refined.riverPixels.includes(1) && refined.riverPixels.includes(2),
      replayHash: repeat.terrainHash,
    };
  });
  assert(checks.anchorPreserved && checks.insideSite && checks.downstreamProfile);
  assert(checks.deepCrossing && checks.banksOnLand && checks.shallowAndDeepPixels);
  assert(audit.decisions[0].visibleRivers > 0);
  assert.deepEqual(checks.reached, valley.crossingPath, `${label} bridge must be walkable from bank to bank`);
  assert.equal(checks.replayHash, audit.terrainHash);
  console.log(label, valley.name, checks.oldCount, "→", audit.decisions[0].visibleRivers, "visible river traces;",
    valley.loweredCells, "lowered tiles;", valley.crossingPath.length, "verified crossing tiles");
  return { audit, checks };
}

(async () => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const results = [];
    await page.goto(app);
    await page.locator("#stage[data-world-hash]").waitFor({ timeout: 50_000 });
    await page.waitForFunction(() => document.querySelector("#position").textContent.length > 0);
    assert(await page.locator("#world").evaluate(canvas => Boolean(canvas.getContext("2d"))));
    assert.equal(await page.locator("#stage").getAttribute("data-grid"), "612×408");
    assert.equal(await page.locator("#stage").getAttribute("data-tile-pixels"), "6");
    const start = await page.locator("#position").textContent();
    await page.keyboard.down("w");
    try {
      await page.waitForFunction(original => document.querySelector("#position").textContent !== original, start);
    } finally {
      await page.keyboard.up("w");
    }
    await page.getByRole("button", { name: "Back to start" }).click();
    await page.waitForFunction(original => document.querySelector("#position").textContent === original, start);
    await page.getByRole("button", { name: "Zoom out" }).click();
    assert.equal(await page.locator("#stage").getAttribute("data-tile-pixels"), "5");
    assert.equal(await page.locator("#position").textContent(), start);
    await page.getByRole("button", { name: "Zoom in" }).click();
    assert.equal(await page.locator("#stage").getAttribute("data-tile-pixels"), "6");
    const starterValley = await checkValley(page, "starter");

    for (const story of stories) {
      const responseReady = page.waitForResponse(response => response.url().endsWith("/waylore/world"), { timeout: 135_000 });
      const auditReady = page.waitForResponse(response => response.url().endsWith("/waylore/world-audit"), { timeout: 180_000 })
        .catch(error => error);
      await page.getByLabel("World description").fill(story.description);
      await page.getByLabel("Seed", { exact: true }).fill(String(seed));
      await page.getByRole("button", { name: "Generate with local AI" }).click();
      const response = await responseReady;
      assert.equal(response.status(), 200, await response.text());
      const design = await response.json();
      assert(story.templates.includes(design.controls.template), JSON.stringify(design));
      const receipt = await auditReady;
      if (receipt instanceof Error) throw receipt;
      assert.equal(receipt.status(), 200);
      await page.waitForFunction(() => document.querySelector("#status").textContent === "World generated by Azgaar.");
      const hash = await page.locator("#stage").getAttribute("data-world-hash");
      assert.match(hash, /^[0-9a-f]{64}$/);
      const native = await nativeSummary(page);
      assert.equal(native.seed, String(seed));
      assert.equal(native.template, design.controls.template);
      assert.equal(native.precipitation, design.controls.precipitation);
      assert.equal(native.temperatures.equator, design.controls.equator);
      assert(native.landCells > 0 && native.landCells < native.cells && native.routes > 0);
      const valley = await checkValley(page, story.id);
      results.push({ story: story.id, ...native, hash, auditRun: design.run, valley });
      assert.equal(await page.locator("#world-name").textContent(), design.title);
      await page.screenshot({ path: `${output}/${story.id}-explore.png` });
      await page.getByRole("button", { name: "Azgaar map" }).click();
      assert.equal(await page.getByRole("button", { name: "Azgaar map" }).getAttribute("aria-pressed"), "true");
      await page.locator("iframe[data-current]").contentFrame().locator("svg#map").waitFor({ state: "visible" });
      assert.equal(await page.locator("iframe[data-current]").contentFrame().locator(".releaseNotes").count(), 0);
      await page.screenshot({ path: `${output}/${story.id}-azgaar.png` });

      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save .map" }).click();
      const file = await downloading;
      const destination = `${output}/${story.id}.map`;
      await file.saveAs(destination);
      const lines = (await readFile(destination, "utf8")).split(/\r?\n/);
      assert.equal(lines[0].split("|")[3], String(seed));
      assert.notEqual(JSON.parse(lines[1]).viewOnly, true);
      console.log(story.id, native, hash);
    }

    assert.notEqual(results[0].hash, results[1].hash, "Different stories must produce different native maps");
    assert.notEqual(results[0].landCells, results[1].landCells);
    const last = results.at(-1);
    await page.reload();
    await page.locator(`#stage[data-world-hash="${last.hash}"]`).waitFor({ timeout: 50_000 });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const forward = page.getByRole("button", { name: "Move forward" });
    assert(await forward.isVisible());
    await page.waitForFunction(() => document.querySelector("#position").textContent.length > 0);
    const mobileStart = await page.locator("#position").textContent();
    await forward.press("Space");
    await page.waitForFunction(original => document.querySelector("#position").textContent !== original, mobileStart);
    await page.getByRole("button", { name: "Back to start" }).click();
    await page.waitForFunction(original => document.querySelector("#position").textContent === original, mobileStart);
    assert.equal(await page.locator("#stage").getAttribute("data-terrain-hash"), last.valley.audit.terrainHash);
    await page.screenshot({ path: `${output}/mobile-explore.png` });
    assert.deepEqual(errors, []);
    await writeFile(`${output}/verified-worlds.json`, JSON.stringify({ starterValley, worlds: results }, null, 2) + "\n");
    console.log("Verified AI generation, native map export, river widths, valley crossings, replay and phone layout.");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
