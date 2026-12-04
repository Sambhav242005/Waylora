const { chromium } = require("../vendor/Fantasy-Map-Generator/node_modules/playwright");
const { mkdirSync } = require("node:fs");
const assert = require("node:assert/strict");

const output = "runs/cities/screenshots";
const url = process.env.WAYLORE_PLAYER_URL || "http://127.0.0.1:8127/Fantasy-Map-Generator/merged/index.html";

(async () => {
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#mapStatus", { state: "hidden", timeout: 30000 });
    await page.waitForTimeout(400);

    // 1. Whole road initial view
    assert.match(await page.locator("#routeLegend").innerText(), /Old Stone Bridge/);
    await page.screenshot({ path: output + "/cont-whole-road.png" });

    // 2. Zoom in on Ashford house
    await page.getByRole("button", { name: "Ashford house" }).click();
    await page.waitForTimeout(700);
    assert.match(await page.locator("#lodTag").innerText(), /HOUSES & LANES/i);
    await page.screenshot({ path: output + "/cont-ashford-house.png" });

    // 3. Step along street -> West Gate -> Bridge crossing -> Fenstead East Gate -> Fenstead house
    await page.locator("#nextStep").click(); // step 2: Ashford West Gate
    await page.waitForTimeout(700);
    assert.match(await page.locator("#label").innerText(), /Ashford West Gate/);

    await page.getByRole("button", { name: "Bridge crossing" }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: output + "/cont-bridge.png" });

    await page.getByRole("button", { name: "Fenstead houses" }).click();
    await page.waitForTimeout(700);
    assert.match(await page.locator("#lodTag").innerText(), /HOUSES & LANES/i);
    await page.screenshot({ path: output + "/cont-fenstead-house.png" });

    // 4. Zoom back out to World & Whole road, confirm single camera stays anchored
    await page.getByRole("button", { name: "World" }).click();
    await page.waitForTimeout(700);
    assert.match(await page.locator("#lodTag").innerText(), /WORLD ATLAS/i);
    await page.screenshot({ path: output + "/cont-world.png" });

    await page.getByRole("button", { name: "Whole road", exact: true }).click();
    await page.waitForTimeout(700);

    // 5. Story events: Bridge closed (reroute via Wetheas Ford) & Ford flooded (Blocked)
    await page.getByRole("button", { name: "Bridge closed" }).click();
    await page.waitForTimeout(300);
    assert.match(await page.locator("#routeLegend").innerText(), /Wetheas North Ford/);
    assert.match(await page.locator("#questState").innerText(), /Rerouted/i);
    await page.screenshot({ path: output + "/cont-bridge-closed.png" });

    await page.getByRole("button", { name: "Ford flooded" }).click();
    await page.waitForTimeout(300);
    assert.match(await page.locator("#routeLegend").innerText(), /Blocked/i);
    assert.match(await page.locator("#objective").innerText(), /blocked/i);
    await page.screenshot({ path: output + "/cont-blocked.png" });

    // Restore open bridge before mobile check
    await page.getByRole("button", { name: "Bridge open" }).click();
    await page.waitForTimeout(300);

    // 6. Phone width (390x844) acceptance verification
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: output + "/cont-mobile-road.png" });

    await page.locator("#journalToggle").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: output + "/cont-mobile-journal.png" });

    await page.locator(".stop", { hasText: "Elder's Cottage" }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: output + "/cont-mobile-house.png" });

    assert.deepEqual(errors, []);
    console.log("Passed continuous map acceptance test on desktop (1440x900) and phone (390x844).");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
