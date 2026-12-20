import { expect, type Page, test } from "@playwright/test";

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
  });
}

async function checkLayout(page: Page) {
  const problems = await page.evaluate(() => {
    const result: string[] = [];
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.width > 0 && b.width > 0 && a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1;
    const pairs = [
      [".position", "#compass"],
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
      [320, 620],
      [768, 1024]
    ]) {
      await page.setViewportSize({ width, height });
      await settle(page);
      await page.screenshot({ path: info.outputPath("mobile-" + width + ".png") });
      await checkLayout(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#powers").tap();
    await page.locator("[aria-controls=creatures]").tap();
    await expect(page.locator(".plates strong")).toHaveCount(6);
    await page.screenshot({ path: info.outputPath("mobile-guide.png") });
    if ((await page.locator("#stage").getAttribute("data-camera")) === "3d") {
      // The bestiary can animate its own creature without re-rendering the world behind it.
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
    await page.locator("#guide-close").tap();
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
    await graphics.selectOption(option);
    await journal.click();
    await settle(page);
    await expect(stage).toHaveAttribute("data-camera", "3d");
    if (option === "fast") expect(await resolution()).toBeLessThan(fullWidth);
    if (option === "high") expect(await resolution()).toBe(fullWidth);
    await capture("shore-" + option);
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
  await journal.click();
  await page.reload();
  await expect(page.locator("#position")).toHaveText(/^-?\d+, -?\d+$/, { timeout: 90000 });
  await expect(graphics).toHaveValue("balanced");
  await expect(stage).toHaveAttribute("data-camera", "3d");
  await settle(page);
  expect(errors).toEqual([]);
});
