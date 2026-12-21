import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
  });
}

test("Waylore waits for a choice before applying an offline blueprint", async ({ page }) => {
  test.setTimeout(140000);
  const description = "A desert kingdom with flying trains";
  let attempts = 0;
  await page.route("**/waylore/world", async route => {
    const input = route.request().postDataJSON();
    expect(input).toEqual({ description, seed: 31821 });
    attempts++;
    await route.fulfill({
      json: {
        seed: input.seed,
        title: "Dawn Sands",
        source: "offline",
        reason: "An inland basin.",
        direction: { layout: "market", threat: "low", dominant: "Magic", hazard: "wildfire" },
        controls: { template: "taklamakan", relief: 0.3, precipitation: 55, equator: 37, pole: 10 },
        blueprint: {
          version: 1, primary: "dunes", secondary: "dunes", axis: "uniform",
          land: 0.7, relief: 0.3, rain: 55, trees: "sparse", roofs: "flat", water: "regional",
          atmosphere: "clear", notes: ["Flying transport is unavailable."]
        }
      }
    });
  });
  await page.goto("/Fantasy-Map-Generator/waylore/?flat=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#position")).toHaveText(/^\d+, \d+$/, { timeout: 80000 });
  const name = page.locator("#world-name");
  const original = await name.textContent();
  await page.locator("#builder-open").click();
  await page.locator("#director").uncheck();
  await page.locator("#description").fill(description);
  await page.locator("#generate").click();
  await expect(page.locator("#use-offline")).toBeVisible();
  await expect(name).toHaveText(original!);
  await expect(page.locator("#description")).toHaveValue(description);
  await expect(page.locator("#seed")).toHaveValue("31821");
  await page.getByRole("button", { name: "Retry AI" }).click();
  await expect(page.locator("#use-offline")).toBeVisible();
  expect(attempts).toBe(2);
  await page.locator("#use-offline").click();
  await expect(name).toHaveText("Dawn Sands", { timeout: 40000 });
  await expect(page.locator("#direction")).toContainText("Offline story rules");
  await expect(page.locator("#reason")).toContainText("Flying transport is unavailable.");
  await expect(page.locator("#generate")).toBeEnabled();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(name).toHaveText("Dawn Sands", { timeout: 40000 });
  expect(attempts).toBe(2);
});

async function expectPausedScene(page: Page) {
  const draws = await page.locator("canvas.vista").evaluate(async canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext("webgl2")!;
    const draw = gl.drawElements;
    let count = 0;
    gl.drawElements = (...args) => {
      count++;
      return draw.apply(gl, args);
    };
    try {
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
      return count;
    } finally {
      gl.drawElements = draw;
    }
  });
  expect(draws).toBe(0);
}

async function checkLayout(page: Page) {
  const problems = await page.evaluate(() => {
    const result: string[] = [];
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.width > 0 && b.width > 0 && a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1;
    const pairs = [
      [".position", "#compass"],
      [".position", "#open-map"],
      ["#open-map", "#compass"],
      ["#open-map", "#enemy"],
      ["#open-map", "#combat-result"],
      ["#open-map", ".battle-actions"],
      ["#read-stone", ".motion"],
      [".motion", ".battle-actions"],
      [".battle-actions", ".travel>div"],
      [".motion", ".travel>div"],
      [".world-tools", ".views"],
      [".identity", ".views"]
    ];
    for (const [a, b] of pairs) if (overlap(rect(a), rect(b))) result.push(a + " overlaps " + b);
    for (const el of document.querySelectorAll(
      ".top button, .stage button, .vitals, .battle-actions, .motion, #mini"
    )) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (b.x < -1 || b.right > innerWidth + 1 || b.y < -1 || b.bottom > innerHeight + 1)
        result.push((el.id || el.className) + " off screen");
    }
    if (rect("#zoom-in").top !== rect("#zoom-out").top) result.push("zoom controls split across rows");
    const mark = rect("#bearing-mark"), compass = rect("#compass");
    if (mark.width && (mark.left < compass.left || mark.right > compass.right)) result.push("compass marker clipped");
    if (document.documentElement.scrollWidth > innerWidth + 1) result.push("document overflows");
    return result;
  });
  expect.soft(problems, `Layout at ${page.viewportSize()?.width}px`).toEqual([]);
}

// Use Chromium's regular headless browser so the 3D view can use the local GPU.
// A machine without WebGL can still exercise the same trip in the overhead view.
test.use({
  channel: "chromium",
  launchOptions: {
    args: ["--enable-gpu"],
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  },
  viewport: { width: 1440, height: 900 }
});
test("Waylore streams a keep across a signed chunk edge, resumes and returns to the campaign", async ({
  page
}, info) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (/Shader Error|3D unavailable|Village prop unavailable|Castle door unavailable/.test(m.text()))
      errors.push(m.text());
  });
  const coords = page.locator("#position");
  const stage = page.locator("#stage");
  const guide = page.locator("#local-weather");
  const snap = async (name: string) => {
    await settle(page);
    await page.screenshot({ path: info.outputPath(name + ".png") });
  };
  const journal = async (id: string) => {
    await page.locator("#journal-toggle").click();
    await page.locator(id).click();
    await expect(stage).toHaveAttribute("data-roaming", "");
  };
  await page.goto("/Fantasy-Map-Generator/waylore/");
  await expect(coords).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await expect(page.locator("#loading")).toBeHidden();
  await expect(page.locator("#frontier")).toBeVisible();
  const start = await coords.innerText();
  const perspective = (await stage.getAttribute("data-camera")) === "3d";
  await checkLayout(page);
  await snap("campaign");
  await journal("#keep-landing");
  await expect(guide).toContainText("Chunk -3, -1");
  await expect(page.locator("#objective-hud")).toHaveText("Briarholm");
  if (perspective) {
    await page.mouse.click(710, 440);
    await expect(page.locator("canvas.vista")).toBeVisible();
    await expect(page.locator("#compass")).toBeVisible();
    await checkLayout(page);
    await snap("village");
    const frameRate = await page.evaluate(async () => {
      const start = performance.now();
      let frames = 0;
      while (performance.now() - start < 1000) {
        await new Promise(requestAnimationFrame);
        frames++;
      }
      return Math.round((frames * 1000) / (performance.now() - start));
    });
    console.log("Village render at 1440 by 900", frameRate, "fps");
    await page.keyboard.press("v");
    await expect(page.locator(".hud")).toBeHidden();
    await snap("scenic");
    await page.keyboard.press("Escape");
    await expect(page.locator(".hud")).toBeVisible();
  }
  await page.keyboard.down("w");
  try {
    await expect(guide).toContainText("Chunk -3, -2", { timeout: 35000 });
  } finally {
    await page.keyboard.up("w");
  }
  if (perspective) await page.mouse.click(695, 335);
  await snap("keep");
  if (perspective) {
    await page.locator("#rotate-right").click();
    await settle(page);
    await page.mouse.move(690, 455);
    await page.mouse.down();
    await page.mouse.move(630, 400, { steps: 7 });
    await page.mouse.up();
    await snap("cottage");
  }
  if (perspective) await page.locator("#camera").click();
  await expect(stage).toHaveAttribute("data-camera", "2d");
  await snap("overhead");
  const away = await coords.innerText();
  expect(away).not.toBe(start);
  await page.reload();
  await expect(coords).toHaveText(away, { timeout: 90000 });
  await page.keyboard.press("t");
  await expect(coords).toHaveText(start);
  await expect(stage).not.toHaveAttribute("data-roaming", "");
  await page.keyboard.press("t");
  await expect(coords).toHaveText(away);
  await page.keyboard.press("t");
  await expect(coords).toHaveText(start);
  await page.keyboard.press("g");
  await expect(stage).toHaveAttribute("data-roaming", "");
  await expect(coords).toHaveText(start);
  await page.keyboard.press("t");
  await expect(stage).not.toHaveAttribute("data-roaming", "");
  await journal("#landing");
  await expect(page.locator("#enemy")).toContainText("Hollow Maul");
  if (perspective) await page.locator("#rotate-left").click();
  await page.keyboard.press("p");
  await page.locator("[aria-controls=creatures]").click();
  await expect(page.locator(".plates strong")).toHaveCount(6);
  await snap("bestiary");
  if (perspective) {
    for (const kind of ["maul", "hart", "tusker", "hound", "drake", "wing"]) {
      await page.locator('.plates [data-kind="' + kind + '"]').click();
      await expect(page.locator(".study canvas")).toBeVisible();
      await page.locator(".study button").click();
    }
  }
  await page.keyboard.press("p");
  await expect(page.locator("#field-guide")).toBeHidden();
  await snap("frontier");
  await page.keyboard.press("x");
  await expect(page.locator("#combat-result")).toContainText("Eclipse");
  await expect(async () => {
    await page.keyboard.press("Space");
    await expect(page.locator("#shards")).toHaveText("1 shard", { timeout: 700 });
  }).toPass({ timeout: 15000, intervals: [300, 350] });
  await page.keyboard.press("t");
  await expect(coords).toHaveText(start);
  await expect(page.locator("#shards")).toHaveText("1 shard");
  await snap("home");
  await page.keyboard.press("j");
  await expect(page.locator("#branches")).toBeVisible();
  await snap("story");
  await page.keyboard.press("Escape");
  await expect(page.locator("#branches")).toBeHidden();
  expect(errors).toEqual([]);
});

test("Waylore buffers one late dodge, cancels it in the guide and honors reduced motion", async ({ page }, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const start = new Date("2026-01-01T10:00:00Z");
  await page.clock.install({ time: start });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const scenery: string[] = [];
  page.on("request", request => {
    if (/\.(hdr|gltf)$/.test(request.url())) scenery.push(request.url());
  });
  await page.goto("/Fantasy-Map-Generator/waylore/?flat=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".intro-title")).toHaveCSS("opacity", "1");
  await expect(page.locator("#position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await expect(page.locator("#loading")).toBeHidden();
  await expect(page.locator("body")).toHaveAttribute("data-reduced", "");
  await page.locator("#journal-toggle").click();
  await page.locator("#world-speed").selectOption("0");
  await page.locator("#motion-mode").selectOption("full");
  await expect(page.locator("body")).not.toHaveAttribute("data-reduced", "");
  await page.locator("#motion-mode").selectOption("reduced");
  await page.locator("#journal-toggle").click();
  await page.locator("#world").focus();
  await page.clock.pauseAt(new Date(start.getTime() + 110000));
  const actions = page.locator("#battle-actions");
  await page.keyboard.press("f");
  await page.clock.runFor(240);
  await page.keyboard.press("Shift");
  await expect(actions).not.toHaveAttribute("data-queued", "dodge");
  await page.clock.runFor(368);
  await page.keyboard.press("Shift");
  await expect(actions).toHaveAttribute("data-queued", "dodge");
  await page.screenshot({ path: info.outputPath("queued-dodge.png") });
  await page.clock.runFor(176);
  await expect(actions).not.toHaveAttribute("data-queued", "dodge");
  await expect(page.locator("#dodge-key")).toHaveText(/1\.\ds/);
  await page.clock.runFor(4200);
  await page.keyboard.press("f");
  await page.clock.runFor(608);
  await page.keyboard.press("Shift");
  await expect(actions).toHaveAttribute("data-queued", "dodge");
  await page.keyboard.press("p");
  await page.clock.runFor(48);
  await expect(page.locator("#field-guide")).toBeVisible();
  await expect(actions).not.toHaveAttribute("data-queued", "dodge");
  await page.keyboard.press("p");
  await page.clock.runFor(224);
  await expect(page.locator("#dodge-key")).toHaveText("Shift");
  // Spend charge and draw the creature in. Follow only the displayed prompt.
  await page.keyboard.press("t");
  await page.clock.runFor(80);
  const enemy = page.locator("#enemy");
  await expect(enemy).toContainText("Hollow Maul");
  await page.keyboard.press("x");
  await page.clock.runFor(80);
  await expect(page.locator("#fusion-key")).toContainText("0%");
  const advanceTo = async (defense: string) => {
    for (let n = 0; n < 90 && (await enemy.getAttribute("data-defense")) !== defense; n++) {
      await page.clock.runFor(64);
    }
    await expect(enemy).toHaveAttribute("data-defense", defense);
  };
  await advanceTo("windup");
  await advanceTo("dodge");
  await expect(enemy).toContainText("Dodge now!");
  await page.screenshot({ path: info.outputPath("dodge-window.png") });
  await page.keyboard.press("Shift");
  await page.clock.runFor(48);
  await expect(enemy).toHaveAttribute("data-defense", "covered");
  await page.clock.runFor(400);
  await expect(page.locator("#combat-result")).toContainText("Dodged");
  await expect(page.locator("#combat-result")).toContainText("+25% charge");
  await expect(page.locator("#health")).toHaveText("100 HP");
  await expect(page.locator("#fusion-key")).toContainText("25%");
  await page.keyboard.press("t");
  await page.clock.runFor(48);
  await expect(page.locator("#combat-result")).toBeHidden();
  await page.clock.resume();
  await page.reload();
  await expect(page.locator("#position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await expect(page.locator("#motion-mode")).toHaveValue("reduced");
  expect(scenery).toEqual([]);
  expect(errors).toEqual([]);
});

test("Waylore charts the frontier, tracks a ruin and remembers a named pin without moving the player", async ({
  page
}, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const el = (id: string) => page.locator("#" + id);
  await page.goto("/Fantasy-Map-Generator/waylore/?flat=1");
  await expect(el("position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await el("journal-toggle").click();
  await el("world-speed").selectOption("0");
  await el("landing").click();
  await expect(el("open-map")).toBeVisible();
  await expect(el("open-photo")).toBeHidden();
  await page.keyboard.press("m");
  await expect(el("trail-map")).toBeVisible();
  const position = await el("position").innerText();
  const health = await el("health").innerText();
  await page.keyboard.press("t");
  await page.keyboard.press("w");
  await expect(el("position")).toHaveText(position);
  await expect(el("health")).toHaveText(health);
  await page.locator("#atlas-sites [data-kind='arch']").first().click();
  await page.screenshot({ path: info.outputPath("frontier-map.png") });
  await el("track-point").click();
  await expect(el("trail-map")).toBeHidden();
  await expect(el("movement-feedback")).toContainText("Old arch");
  await el("open-map").click();
  await el("atlas-chart").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(el("pin-name")).toBeFocused();
  const [x, z] = position.split(", ").map(Number);
  await expect(el("pin-coords")).toHaveText([x + 1, z - 1].join(", "));
  await el("pin-name").pressSequentially("Mist camp");
  await el("pin-name").press("Enter");
  await expect(el("atlas-sites")).toContainText("Mist camp");
  await el("rename-pin").click();
  await el("pin-name").fill("Camp on the hill");
  await el("save-pin").click();
  await expect(el("atlas-sites")).not.toContainText("Mist camp");
  await expect(el("atlas-sites")).toContainText("Camp on the hill");
  await page.keyboard.press("Escape");
  await expect(el("position")).toHaveText(position);
  await page.reload();
  await expect(el("movement-feedback")).toContainText("Old arch", { timeout: 90000 });
  await el("open-map").click();
  await el("atlas-saved").click();
  await el("atlas-sites").getByText("Camp on the hill").click();
  await el("remove-pin").click();
  await expect(el("atlas-sites")).not.toContainText("Camp on the hill");
  await el("map-close").click();
  await page.keyboard.press("t");
  await expect(el("open-map")).toBeHidden();
  await expect(el("mini")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Waylore lets a traveller walk the whole Bell Road and keep the tidecloak after reloading", async ({
  page
}, info) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const el = (id: string) => page.locator("#" + id);
  const start = new Date("2026-01-03T00:00:00Z");
  await page.clock.install({ time: start });
  await page.goto("/Fantasy-Map-Generator/waylore/?flat=1");
  await expect(el("position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await el("journal-toggle").click();
  await el("world-speed").selectOption("0");
  await el("director").uncheck();
  await el("landing").click();
  await expect(el("open-map")).toBeVisible();
  await page.clock.pauseAt(new Date(start.getTime() + 120000));
  const advance = async (ms: number) => {
    // Keep individual input samples inside the game's catch-up window.
    for (; ms > 0; ms -= 112) await page.clock.fastForward(Math.min(112, ms));
  };
  const key = (k: string) => page.keyboard.press(k);
  await key("m");
  await el("atlas-story").press("Enter");
  await expect(el("story-count")).toHaveText("0/5");
  await expect(el("wear-cloak")).toBeHidden();
  for (const [i, title] of ["Last ferry", "High water", "An answer", "The crossing", "The tidecloak"].entries()) {
    // Read coordinates from the journal. All movement is by keyboard.
    await el("atlas-near").press("Enter");
    const row = el("atlas-sites").locator('[data-kind="arch"]').filter({ hasText: "Old arch" }).first();
    const [tx, tz] = await row.evaluate(b => [Number(b.dataset.x), Number(b.dataset.z)]);
    await el("atlas-story").press("Enter");
    await expect(el("next-arch")).toBeEnabled();
    await el("next-arch").press("Enter");
    await advance(64);
    await expect(el("trail-map")).toBeHidden();
    let previous = "";
    for (let step = 0; step < 32 && !(await el("read-stone").isVisible()); step++) {
      const position = await el("position").innerText();
      const [x, z] = position.split(", ").map(n => Number(n) + 0.5);
      const dx = tx - x, dz = tz - z;
      const move: string[] = [];
      const obstacle = previous === position;
      previous = position;
      if (obstacle) {
        // Walk around the cottages on the east side of Greybridge.
        move.push(Math.abs(dx) > Math.abs(dz) ? "s" : "d");
      } else {
        if (dx) move.push(dx > 0 ? "d" : "a");
        if (dz) move.push(dz > 0 ? "s" : "w");
      }
      if (!move.length) break;
      const tiles = Math.min(Math.abs(dx) || Infinity, Math.abs(dz) || Infinity);
      for (const k of move) await page.keyboard.down(k);
      await advance(obstacle ? 215 : Math.min(740, Math.round((tiles - 0.15) * 129 * Math.sqrt(move.length))));
      for (const k of move) await page.keyboard.up(k);
      await advance(48);
    }
    await expect(el("read-stone")).toBeVisible();
    await key("e");
    await advance(48);
    await expect(el("page-title")).toHaveText(title);
    await expect(el("story-count")).toHaveText(String(i + 1) + "/5");
    await expect(el("pages-found")).toHaveText(String(i + 1) + "/5");
    if (i === 0) await page.screenshot({ path: info.outputPath("first-stone.png") });
  }
  await expect(el("next-arch")).toBeHidden();
  await page.screenshot({ path: info.outputPath("tidecloak.png") });
  await el("wear-cloak").press("Enter");
  await expect(el("wear-cloak")).toHaveText("Return to red cloak");
  await key("m");
  await advance(64);
  await expect(el("read-stone")).toBeHidden();
  await page.clock.resume();
  await page.reload();
  await expect(el("pages-found")).toHaveText("5/5", { timeout: 90000 });
  await el("open-map").click();
  await el("atlas-story").click();
  await expect(el("wear-cloak")).toHaveText("Return to red cloak");
  await el("wear-cloak").click();
  await expect(el("wear-cloak")).toHaveText("Wear the tidecloak");
  await page.getByRole("button", { name: "Last ferry" }).click();
  await expect(el("page-title")).toHaveText("Last ferry");
  expect(errors).toEqual([]);
});
test("Waylore freezes the scene for a photo and exports a clean PNG at the render size", async ({ page }, info) => {
  test.setTimeout(135000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const el = (id: string) => page.locator("#" + id);
  const key = (k: string) => page.keyboard.press(k);
  await page.goto("/Fantasy-Map-Generator/waylore/");
  await expect(el("position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await expect(el("loading")).toBeHidden();
  test.skip((await el("stage").getAttribute("data-camera")) !== "3d", "Photo mode requires WebGL 2.");
  await el("journal-toggle").click();
  await el("world-speed").selectOption("0");
  await el("landing").click();
  await expect(el("open-map")).toBeVisible();
  await key("r");
  await key("r");
  await settle(page);
  await key("k");
  await expect(el("photo-panel")).toBeVisible();
  await expect(el("open-map")).toBeHidden();
  await expect(el("restore-interface")).toBeHidden();
  const position = await el("position").innerText();
  const health = await el("health").innerText();
  await key("t");
  await key("m");
  await key("Shift");
  await page.keyboard.down("w");
  await el("photo-grid").click();
  await expect(el("photo-panel")).toHaveAttribute("data-grid", "");
  await el("photo-lens").press("End");
  await expect(el("lens-angle")).toHaveText("90°");
  await page.mouse.move(600, 500);
  await page.mouse.down();
  await page.mouse.move(709, 419, { steps: 4 });
  await page.mouse.up();
  await settle(page);
  await page.keyboard.up("w");
  await expectPausedScene(page);
  await page.screenshot({ path: info.outputPath("framing.png") });
  const scene = page.locator("canvas.vista");
  const [width, height] = await scene.evaluate(c => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
  const photograph = async (name: string) => {
    const pending = page.waitForEvent("download", { timeout: 10000 });
    await el("photo-save").click();
    const file = await pending;
    expect(file.suggestedFilename()).toMatch(/^Waylore_x-?\d+_z-?\d+_.+\.png$/);
    const path = info.outputPath(name + ".png");
    await file.saveAs(path);
    const bytes = await readFile(path);
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(width);
    expect(bytes.readUInt32BE(20)).toBe(height);
    expect(bytes.length).toBeGreaterThan(30000);
    return bytes;
  };
  const portrait = await photograph("traveller");
  await el("photo-knight").click();
  await expect(el("photo-knight")).toHaveAttribute("aria-pressed", "false");
  const landscape = await photograph("landscape");
  expect(landscape.equals(portrait)).toBe(false);
  await el("photo-reset").click();
  await expect(el("lens-angle")).toHaveText("56°");
  await expect(el("position")).toHaveText(position);
  await expect(el("health")).toHaveText(health);
  await key("Escape");
  await expect(el("photo-panel")).toBeHidden();
  await expect(el("open-map")).toBeVisible();
  await expect(el("stage")).toHaveAttribute("data-camera", "3d");
  await key("v");
  await expect(page.locator("body")).toHaveAttribute("data-scenic", "");
  await key("v");
  await expect(el("open-map")).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("Waylore touch controls", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("portrait and landscape keep actions in reach", async ({ page }, info) => {
    test.setTimeout(155000);
    const errors: string[] = [];
    page.on("pageerror", err => errors.push(err.message));
    page.on("console", m => {
      if (m.text().includes("Shader Error") || m.text().includes("3D unavailable")) errors.push(m.text());
    });
    await page.goto("/Fantasy-Map-Generator/waylore/");
    await expect(page.locator("#position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
    await expect(page.locator("#motion")).toBeVisible();
    await settle(page);
    await checkLayout(page);
    await page.screenshot({ path: info.outputPath("mobile-home.png") });
    if ((await page.locator("#stage").getAttribute("data-camera")) === "3d") {
      await page.locator("#shrines").tap();
      await page.locator("#shrine-list button").first().tap();
      const mark = page.locator("#bearing-mark");
      await expect(mark).toBeVisible();
      if (!(await mark.getAttribute("data-edge"))) await page.locator("#rotate-right").tap();
      await expect(mark).toHaveAttribute("data-edge", /^(left|right)$/);
      await settle(page);
      await checkLayout(page);
      await page.screenshot({ path: info.outputPath("mobile-compass.png") });
      await page.locator("#shrines").tap();
      await page.locator("#shrine-list button[aria-pressed=true]").tap();
    }
    await page.locator("#dodge").tap();
    await expect(page.locator("#dodge-key")).toHaveText(/\d\.\ds/);
    await page.locator("#journal-toggle").tap();
    await expect(page.locator("#keep-landing")).toBeInViewport();
    await expect(page.locator("#graphics")).toHaveValue("balanced");
    await page.screenshot({ path: info.outputPath("mobile-journal.png") });
    await page.locator("#keep-landing").tap();
    await expect(page.locator("#objective-hud")).toHaveText("Briarholm");
    const original = await page.locator("#position").textContent();
    await page.locator('[data-key="w"]').click({ delay: 1050 });
    await expect(page.locator("#position")).not.toHaveText(original!);
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [640, 360],
      [320, 620],
      [768, 1024]
    ]) {
      await page.setViewportSize({ width, height });
      await settle(page);
      await page.screenshot({ path: info.outputPath("mobile-" + width + ".png") });
      await checkLayout(page);
      await page.locator("#open-map").tap();
      const chart = page.locator("#atlas-chart");
      await expect(chart).toBeInViewport();
      await expect(page.locator("#map-close")).toBeInViewport();
      await expect(page.locator("#atlas-story")).toBeInViewport({ ratio: 0.95 });
      if (width === 390 && (await page.locator("#stage").getAttribute("data-camera")) === "3d") {
        await settle(page);
        await expectPausedScene(page);
      }
      await page.screenshot({ path: info.outputPath("mobile-map-" + width + ".png") });
      if (width === 390) {
        await chart.tap({ position: { x: 42, y: 70 } });
        await page.locator("#pin-name").fill("Northern camp");
        await page.locator("#save-pin").tap();
        await expect(page.locator("#point-title")).toHaveText("Northern camp");
        await page.locator("#remove-pin").tap();
      }
      await page.locator("#atlas-story").tap();
      await expect(page.locator("#next-arch")).toBeEnabled();
      await expect(page.locator("#next-arch")).toBeInViewport({ ratio: 0.95 });
      await page.screenshot({ path: info.outputPath("mobile-story-" + width + ".png") });
      await page.locator("#map-close").tap();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#powers").tap();
    await page.locator("[aria-controls=creatures]").tap();
    await expect(page.locator(".plates strong")).toHaveCount(6);
    await page.screenshot({ path: info.outputPath("mobile-guide.png") });
    if ((await page.locator("#stage").getAttribute("data-camera")) === "3d") {
      // The bestiary can animate its own creature without re-rendering the world behind it.
      await expectPausedScene(page);
    }
    await page.locator("#guide-close").tap();
    if ((await page.locator("#stage").getAttribute("data-camera")) === "3d") {
      await page.locator("#journal-toggle").tap();
      await page.locator("#open-photo").tap();
      await page.locator("#photo-grid").tap();
      await page.locator("#photo-minus").tap();
      await page.locator("#photo-knight").tap();
      await expect(page.locator("#photo-save")).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("mobile-photo.png") });
      await page.locator("#photo-close").tap();
      await expect(page.locator("#photo-panel")).toBeHidden();
    }
    await page.locator("#frontier").tap();
    await expect(page.locator("#stage")).not.toHaveAttribute("data-roaming", "");
    await expect(page.locator("#position")).toHaveText(/^\d+, \d+$/);
    expect(errors).toEqual([]);
  });
});

// Optional, real-time recordings of the WebGL canvas for checking motion,
// wind and water between static captures. Regular test runs skip this work.
async function recordView(page: Page, name: string, file: string) {
  const pan = (
    {
      "gate-night": [0, 0],
      "keep-dawn": [41, -63],
      "grove-dawn": [-154, 39],
      "pass-dawn": [94, 17],
      "shore-dawn": [-40, 14]
    } as Record<string, number[]>
  )[name];
  if (!pan) return;
  const [dx, dy] = pan;
  const ready = page.waitForEvent("console", e => e.text() === "Recording scenic view");
  const download = page.waitForEvent("download", { timeout: 15000 });
  const capture = page.locator("canvas.vista").evaluate(
    async (element, warmup) => {
      const stream = (element as HTMLCanvasElement).captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9", videoBitsPerSecond: 16_000_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = e => chunks.push(e.data);
      const stopped = new Promise<void>(resolve => {
        recorder.onstop = () => resolve();
      });
      let previous = performance.now(),
        longest = 0;
      let raf = 0;
      function frame() {
        const now = performance.now();
        longest = Math.max(longest, now - previous);
        previous = now;
        raf = requestAnimationFrame(frame);
      }
      frame();
      recorder.start();
      // The first hardware encoding session can take a moment to settle.
      if (warmup) await new Promise(resolve => setTimeout(resolve, warmup));
      previous = performance.now();
      longest = 0;
      console.info("Recording scenic view");
      await new Promise(resolve => setTimeout(resolve, 5200));
      cancelAnimationFrame(raf);
      recorder.stop();
      await stopped;
      for (const track of stream.getTracks()) track.stop();
      const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "scene.webm";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return Math.round(longest);
    },
    name === "gate-night" ? 3600 : 0
  );
  await ready;
  await page.mouse.move(744, 449);
  await page.mouse.down();
  const start = Date.now();
  let walk = name === "gate-night" || name === "shore-dawn";
  try {
    if (walk) await page.keyboard.down("w");
    while (Date.now() - start < 4560) {
      const t = Math.min(1, (Date.now() - start) / 4550);
      const f = 0.5 - 0.5 * Math.cos(t * Math.PI);
      if (walk && t > (name === "shore-dawn" ? 0.53 : 0.84)) {
        await page.keyboard.up("w");
        walk = false;
      }
      await page.mouse.move(744 + dx * f, 449 + dy * f);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    }
  } finally {
    if (walk) await page.keyboard.up("w");
    await page.mouse.up();
  }
  console.log(name, "longest frame during recording", await capture, "ms");
  await (await download).saveAs(file);
}

test("Waylore renders the same shore, grove and gate through changing light", async ({ page }, info) => {
  test.setTimeout(200000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    const message = m.text();
    if (
      /shader error|3D unavailable|GL_INVALID_|framebuffer incomplete|WebGL: INVALID|WebGL: OUT_OF_MEMORY|Program not valid|context lost/i.test(
        message
      )
    )
      errors.push(message);
  });
  page.on("response", r => {
    if (r.status() >= 400 && r.url().includes("/waylore-art/")) errors.push(r.url());
  });
  await page.goto("/Fantasy-Map-Generator/waylore/");
  const stage = page.locator("#stage");
  await expect(page.locator("#position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  test.skip((await stage.getAttribute("data-camera")) !== "3d", "Requires WebGL 2.");
  const journal = page.locator("#journal-toggle");
  await journal.click();
  await page.locator("#world-speed").selectOption("0");
  await page.locator("#director").uncheck();
  await journal.click();
  async function capture(name: string) {
    await settle(page);
    await expect(stage).toHaveAttribute("data-camera", "3d");
    await page.keyboard.press("v");
    await expect(page.locator(".hud")).toBeHidden();
    await settle(page);
    const result = await page.evaluate(async () => {
      const start = performance.now();
      let previous = start;
      const deltas: number[] = [];
      while (performance.now() - start < 1400) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        deltas.push(now - previous);
        previous = now;
      }
      return {
        fps: Math.round((deltas.length * 1000) / (previous - start)),
        p95: Math.round(deltas.sort((a, b) => a - b)[Math.floor(deltas.length * 0.95)])
      };
    });
    console.log(
      name,
      await page.locator("#position").textContent(),
      result.fps,
      "fps, 95th percentile frame",
      result.p95,
      "ms"
    );
    await page.screenshot({ path: info.outputPath(name + ".png") });
    if (process.env.WAYLORE_CAPTURE === "1") await recordView(page, name, info.outputPath(name + ".webm"));
    await page.keyboard.press("v");
    await expect(page.locator(".hud")).toBeVisible();
    expect(errors).toEqual([]);
  }
  async function land(kind: string) {
    await journal.click();
    await page.locator("#" + kind + "-landing").click();
    await expect(stage).toHaveAttribute("data-roaming", "");
    await expect(page.locator("#objective-hud")).not.toHaveText("Swimming");
  }
  await land("keep");
  await capture("gate-night");
  await page.locator("#god").click();
  if (!(await page.locator("#journal").isVisible())) await journal.click();
  await page.locator("#advance-six").click();
  await expect(page.locator("#advance-six")).toBeEnabled({ timeout: 40000 });
  await expect(page.locator("#simulation-status")).not.toHaveAttribute("data-error", "true");
  console.log(await page.locator("#simulation-summary").textContent());
  await page.locator("#explore").click();
  if (await page.locator("#journal").isVisible()) await journal.click();
  for (const site of ["grove", "shore", "pass", "keep"]) {
    await land(site);
    await capture(site + "-dawn");
  }
  const graphics = page.locator("#graphics");
  const edges = page.locator("#edge-smoothing");
  const vista = page.locator("canvas.vista");
  const supportsEffects = await vista.evaluate(canvas =>
    Boolean((canvas as HTMLCanvasElement).getContext("webgl2")?.getExtension("EXT_color_buffer_float"))
  );
  const resolution = () => page.locator("canvas.vista").evaluate(el => (el as HTMLCanvasElement).width);
  await land("shore");
  // Closing the journal widens the stage before the next WebGL frame resizes its drawing buffer.
  await settle(page);
  const fullWidth = await resolution();
  expect(fullWidth).toBe(page.viewportSize()!.width);
  // Count shader links instead of asserting a frame time that depends on the GPU.
  const finishCounting = await page.locator("canvas.vista").evaluateHandle(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext("webgl2")!;
    const link = gl.linkProgram;
    let count = 0;
    gl.linkProgram = program => {
      count++;
      link.call(gl, program);
    };
    return () => {
      gl.linkProgram = link;
      return count;
    };
  });
  for (const option of ["fast", "balanced", "high"]) {
    await journal.click();
    if (supportsEffects) {
      await expect(edges).toBeVisible();
      await expect(edges).toHaveValue("auto");
    } else await expect(edges).toBeHidden();
    await graphics.selectOption(option);
    await journal.click();
    await settle(page);
    await expect(stage).toHaveAttribute("data-camera", "3d");
    if (option === "fast") expect(await resolution()).toBeLessThan(fullWidth);
    if (option === "high") expect(await resolution()).toBe(fullWidth);
    if (supportsEffects) await expect(vista).toHaveAttribute("data-smoothing", option === "high" ? "fxaa" : "off");
    await capture("shore-" + option);
  }
  if (supportsEffects) {
    await journal.click();
    await edges.selectOption("off");
    await expect(vista).toHaveAttribute("data-smoothing", "off");
    await edges.selectOption("auto");
    await expect(vista).toHaveAttribute("data-smoothing", "fxaa");
    await journal.click();
  }
  const programs = await finishCounting.evaluate(stop => stop());
  await finishCounting.dispose();
  // Allow the screen passes, but rebuilding all scene materials used to link 29.
  expect(programs).toBeLessThan(6);
  await journal.click();
  await graphics.selectOption("auto");
  await journal.click();
  await expect(page.locator("canvas.vista")).toHaveAttribute("data-quality", /^(balanced|fast)$/);
  await expect(graphics).toHaveValue("auto");
  await journal.click();
  await graphics.selectOption("high");
  await journal.click();
  await expect(page.locator("canvas.vista")).toHaveAttribute("data-quality", "high");
  // Look back towards the light through the trees and stream more blocks.
  await land("grove");
  await page.mouse.move(820, 422);
  await page.mouse.down();
  await page.mouse.move(668, 464, { steps: 16 });
  await page.mouse.up();
  await capture("grove-sun");
  const start = await page.locator("#position").innerText();
  await page.keyboard.down("w");
  try {
    await capture("grove-moving");
  } finally {
    await page.keyboard.up("w");
  }
  await expect(page.locator("#position")).not.toHaveText(start);
  await journal.click();
  await graphics.selectOption("balanced");
  if (supportsEffects) {
    await expect(vista).toHaveAttribute("data-smoothing", "off");
    await edges.selectOption("on");
    await expect(vista).toHaveAttribute("data-smoothing", "fxaa");
  }
  await journal.click();
  await page.reload();
  await expect(page.locator("#position")).toHaveText(/^-?\d+, -?\d+$/, { timeout: 90000 });
  await expect(graphics).toHaveValue("balanced");
  if (supportsEffects) {
    await expect(edges).toHaveValue("on");
    await expect(vista).toHaveAttribute("data-smoothing", "fxaa");
  }
  await expect(stage).toHaveAttribute("data-camera", "3d");
  await settle(page);
  expect(errors).toEqual([]);
});
