import { expect, type Page, test } from "@playwright/test";

// Walk with the same coordinates, clock steps and keys a player has in the overhead view.
async function arrive(page: Page) {
  const el = (id: string) => page.locator(`#${id}`);
  const advance = async (ms: number) => {
    for (; ms > 0; ms -= 112) await page.clock.fastForward(Math.min(ms, 112));
  };
  await advance(64);
  await expect(el("world-quests")).toBeHidden();
  await page.keyboard.press("m");
  const row = el("atlas-sites").locator('[data-kind="quest"][aria-pressed=true]');
  const [tx, tz] = await row.evaluate(b => [Number(b.dataset.x), Number(b.dataset.z)]);
  await page.keyboard.press("m");
  await advance(48);
  let last = "";
  const ready = page.locator("#quest-open[data-ready]");
  const walk = el("quest-walk");
  if ((await walk.isVisible()) && (await walk.isEnabled())) {
    await walk.press("Enter");
    await advance(64);
    for (let i = 0; i < 50 && (await walk.isVisible()) && (await walk.getAttribute("aria-pressed")) === "true"; i++)
      await advance(112);
  }
  for (let i = 0; i < 40 && !(await ready.isVisible()); i++) {
    const pos = await el("position").innerText();
    const [x, z] = pos.split(", ").map(n => Number(n) + 0.5);
    const [dx, dz] = [tx - x, tz - z];
    const move: string[] = [];
    const obstacle = last === pos;
    if (obstacle) move.push(Math.abs(dx) > Math.abs(dz) ? "s" : "d");
    else {
      if (dx) move.push(dx > 0 ? "d" : "a");
      if (dz) move.push(dz > 0 ? "s" : "w");
    }
    if (!move.length) break;
    last = pos;
    for (const k of move) await page.keyboard.down(k);
    const tiles = Math.min(Math.abs(dx) || Infinity, Math.abs(dz) || Infinity);
    await advance(obstacle ? 210 : Math.min(640, Math.round((tiles - 0.15) * 129 * Math.sqrt(move.length))));
    for (const k of move) await page.keyboard.up(k);
    await advance(48);
  }
  await expect(ready).toBeVisible();
  await page.keyboard.press("e");
  await expect(el("quest-choices")).toBeVisible();
}

test("Waylore saves a fork in a world story, unlocks its aftermath and opens the finished camp", async ({
  page
}, info) => {
  test.setTimeout(170000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const el = (id: string) => page.locator(`#${id}`);
  const key = (key: string) => page.keyboard.press(key);
  const choices = el("quest-choices").locator("button");
  const chapters = el("quest-list").locator("button");
  const start = new Date("2026-01-03T00:00:00Z");
  await page.clock.install({ time: start });
  await page.goto("/Fantasy-Map-Generator/waylore/?flat=1");
  await expect(el("position")).toHaveText(/^\d+, \d+$/, { timeout: 90000 });
  await el("journal-toggle").click();
  await el("world-speed").selectOption("0");
  await el("director").uncheck();
  await el("journal-quests").click();
  await expect(chapters.nth(2)).toBeDisabled();
  const title = await el("quest-title").innerText();
  await expect(el("quest-choices")).toBeHidden();
  await page.clock.pauseAt(new Date(start.getTime() + 120000));
  await el("quest-track").press("Enter");
  await arrive(page);
  await choices.first().press("Enter");
  await el("quest-track").press("Enter");
  await arrive(page);
  await expect(choices).toHaveCount(2);
  const decision = await choices.last().innerText();
  await page.screenshot({ path: info.outputPath("decision.png") });
  await choices.last().press("Enter");
  await expect(el("quest-choices")).toBeHidden();
  await page.clock.resume();
  await page.reload();
  await expect(el("open-map")).toBeVisible({ timeout: 90000 });
  await expect(el("quest-open")).toBeEnabled();
  await key("l");
  await expect(el("quest-title")).toHaveText(title);
  await el("quest-page").locator("summary").click();
  await expect(el("quest-page").locator("details")).toContainText(decision);
  await page.clock.pauseAt(new Date(start.getTime() + 260000));
  await el("quest-track").press("Enter");
  await arrive(page);
  await choices.first().press("Enter");
  await expect(el("quest-page").locator(".quest-reward")).toBeVisible();
  await expect(chapters.nth(2)).toBeEnabled();
  await el("quest-next").press("Enter");
  for (let i = 0; i < 2; i++) {
    await el("quest-track").press("Enter");
    await arrive(page);
    await choices.first().press("Enter");
  }
  await expect(el("quest-camp")).toBeVisible();
  await expect(el("quest-progress")).toContainText("2 of 4");
  await expect(chapters.nth(3)).toBeDisabled();
  await key("l");
  await key("t");
  await page.clock.fastForward(80);
  await expect(el("open-map")).toBeHidden();
  await key("l");
  await chapters.nth(2).press("Enter");
  await el("quest-camp").press("Enter");
  await page.clock.fastForward(80);
  await expect(el("open-map")).toBeVisible();
  await key("m");
  await expect(el("atlas-sites").locator('[data-kind="quest"]')).toHaveCount(1);
  await expect(el("pages-found")).toHaveText("0/5");
  expect(errors).toEqual([]);
});

test("Waylore keeps a local mystery separate for two prompts sharing a seed and terrain", async ({ page }, info) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(16000);
  const el = (id: string) => page.locator(`#${id}`);
  const clues = el("quest-choices").locator("button");
  const chapters = el("quest-list").locator("button");
  await page.setViewportSize({ width: 390, height: 750 });
  const start = new Date("2026-01-03T00:00:00Z");
  await page.clock.install({ time: start });
  await page.route("**/waylore/world", route => {
    const { description, seed } = route.request().postDataJSON();
    const first = description.includes("lantern");
    return route.fulfill({
      json: {
        source: "model",
        title: "Marsh Harbour",
        seed,
        reason: "A low shore",
        controls: { template: "highIsland", relief: 0.5, precipitation: 120, equator: 18, pole: -28 },
        direction: { layout: "market", dominant: "Magic", hazard: "landslide", threat: "low" },
        blueprint: {
          version: 1,
          land: 0.5,
          relief: 0.5,
          rain: 120,
          primary: "marsh",
          secondary: "marsh",
          axis: "uniform",
          trees: "regional",
          water: "regional",
          atmosphere: "mist",
          roofs: "regional",
          notes: []
        },
        lore: {
          patron: first ? "Linn" : "Orin",
          guild: "Bronze Casters",
          relic: first ? "Lost Lantern" : "Silver Disc",
          proverb: "Every boat needs a name.",
          mystery: "counterfeit",
          bargain: { danger: "floods at the ferry", price: "the songs of the boatmen" }
        }
      }
    });
  });
  await page.goto("/Fantasy-Map-Generator/waylore/?flat=1", { waitUntil: "domcontentloaded" });
  await expect(el("position")).toHaveText(/^\d+, \d+$/, { timeout: 80000 });
  await expect(el("quest-open")).toBeVisible();
  await expect(el("quest-open")).toBeEnabled();
  const generate = async (description: string) => {
    await el("builder-open").click();
    await el("director").uncheck();
    await el("world-speed").selectOption("0");
    await el("description").fill(description);
    await el("generate").click();
    await expect(el("generate")).toBeEnabled({ timeout: 60000 });
    await expect(el("quest-open")).toBeEnabled({ timeout: 12000 });
    await el("quest-open").click();
    const cartographer = description.includes("cartographer");
    await expect(el("quest-title")).toContainText(cartographer ? "Blank Mile" : "Early Bells");
    await expect(el("quest-page")).toContainText(cartographer ? "Neve" : "Tor");
    await chapters.nth(1).click();
    await expect(el("quest-source")).toHaveText("Local AI lore");
  };
  const a = "A marsh with a lost lantern. A cartographer named Neve guards it.";
  await generate(a);
  await expect(el("quest-title")).toContainText("Lost Lantern");
  await page.clock.pauseAt(new Date(start.getTime() + 135000));
  await el("quest-track").press("Enter");
  await arrive(page);
  await clues.first().press("Enter");
  await el("quest-track").press("Enter");
  await arrive(page);
  const clue = (await el("quest-page").locator(".quest-clue").innerText()).toLowerCase();
  const question = await el("quest-page").locator(".quest-scene").innerText();
  const first = question.match(/puts the (\w+) closest/)?.[1];
  const second = clue.match(/the (\w+) stands/)?.[1];
  const answer = (await clues.allInnerTexts()).findIndex(label => label.startsWith(`${first} · ${second}`));
  expect(answer).toBeGreaterThanOrEqual(0);
  await clues.nth((answer + 1) % 3).press("Enter");
  await expect(el("quest-message")).not.toBeEmpty();
  await expect(clues).toHaveCount(3);
  await expect(el("quest-message")).toBeInViewport({ ratio: 0.99 });
  const lastAnswer = await clues.last().boundingBox();
  const hint = await el("quest-message").boundingBox();
  expect(lastAnswer!.y + lastAnswer!.height).toBeLessThanOrEqual(hint!.y);
  expect(await el("world-quests").evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("mobile-mystery.png") });
  await clues.nth(answer).press("Enter");
  await el("quest-track").press("Enter");
  await arrive(page);
  await clues.first().press("Enter");
  await expect(el("quest-progress")).toContainText("1 of 4");
  await el("quest-close").press("Enter");
  await page.clock.resume();
  await generate("A marsh with a missing disc. A bellmaker named Tor guards it.");
  await expect(el("quest-title")).toContainText("Silver Disc");
  await expect(el("quest-progress")).toContainText("0 of 4");
  await el("quest-close").click();
  await generate(a);
  await expect(el("quest-progress")).toContainText("1 of 4");
  await expect(el("quest-page").locator(".quest-reward")).toBeVisible();
  await expect(chapters.nth(3)).toBeDisabled();
  await page.clock.pauseAt(new Date(start.getTime() + 310000));
  for (const i of [0, 2, 3]) {
    await chapters.nth(i).press("Enter");
    for (let beat = 0; beat < (i === 2 ? 2 : 3); beat++) {
      await el("quest-track").press("Enter");
      await arrive(page);
      if (i === 3 && beat !== 1) {
        await expect(el("quest-page")).toContainText("the songs of the boatmen");
        await expect(el("quest-page")).toContainText("floods at the ferry");
        await expect(clues).toHaveCount(2);
        expect(await el("world-quests").evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
      }
      if (i === 3 && beat === 2) await page.screenshot({ path: info.outputPath("mobile-finale.png") });
      await clues.last().press("Enter");
    }
    await expect(el("quest-page").locator(".quest-reward")).toBeVisible();
  }
  await expect(el("quest-progress")).toContainText("4 of 4");
  await expect(el("quest-page")).toContainText("brass warning bell");
  await page.clock.resume();
  await page.reload();
  await expect(el("quest-open")).toBeEnabled({ timeout: 60000 });
  await el("quest-open").click();
  await chapters.nth(3).click();
  await expect(el("quest-progress")).toContainText("4 of 4");
  await expect(el("quest-page")).toContainText("brass warning bell");
  await expect(el("quest-camp")).toBeVisible();
});
