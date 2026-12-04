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
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const ready = () => page.waitForSelector("#travel:enabled", { timeout: 110000 });
    await ready();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: output + "/player-world.png" });
    assert.match(await page.locator("#routeLegend").innerText(), /Quest route to Fenstead/);
    assert.equal(await page.frameLocator("#worldFrame").locator("#waylore-route").count(), 1);
    console.log("Atlas opened:", await page.locator("#title").innerText());
    await page.locator("#question").fill("Where did Rhea send her scouts to repair the bridge?");
    await page.locator("#send").click();
    await page.waitForFunction(() => !document.getElementById("send").disabled, null, { timeout: 150000 });
    assert.match(await page.locator("#showLead").innerText(), /Fenstead/);
    await page.locator("#showLead").click();
    assert.equal(await page.locator("#label").innerText(), "Fenstead");
    await page.locator("#travel").click();
    await page.waitForSelector("#cityStatus", { state: "hidden", timeout: 55000 });
    await page.waitForTimeout(1600);
    await page.screenshot({ path: output + "/player-city.png" });
    assert.match(await page.locator("#progress").innerText(), /1 \/ 3/);
    await page
      .locator("#question")
      .fill("I want to help the River Wardens hide the stones. What should I do?");
    await page.locator("#send").click();

    await page.waitForFunction(() => !document.getElementById("send").disabled, null, { timeout: 150000 });
    assert.equal(await page.locator("#showLead").innerText(), "Hide the stones");
    await page.locator("#showLead").click();
    assert.match(await page.locator("#objective").innerText(), /Greywater/);
    await page.locator("#travel").click();
    await page.locator(".pin", { hasText: "Ashford" }).click();
    await page.waitForSelector("#cityStatus", { state: "hidden", timeout: 55000 });
    await page.waitForTimeout(1400);
    assert.equal(await page.locator("#btnSplit").getAttribute("aria-pressed"), "true");
    await page.screenshot({ path: output + "/player-split.png" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await ready();
    assert.match(await page.locator("#progress").innerText(), /2 \/ 3/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    await page.locator("#journalToggle").click();
    await page.screenshot({ path: output + "/player-mobile-journal.png" });
    await page.locator(".stop", { hasText: "Greywater" }).click();
    await page.locator("#travel").click();
    await page.waitForSelector("#cityStatus", { state: "hidden", timeout: 55000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: output + "/player-mobile-city.png" });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.match(await page.locator("#progress").innerText(), /3 \/ 3/);
    assert.equal(await page.locator("#questState").innerText(), "Quest complete");
    await page.locator("#journalToggle").click();
    await page.getByRole("button", { name: "Play another path" }).click();
    await page.waitForSelector("#cityStatus", { state: "hidden", timeout: 55000 });
    await page.locator("#journalToggle").click();
    await page.getByRole("button", { name: "Help the scouts", exact: true }).click();
    await page.getByRole("button", { name: "Travel to Ashford" }).click();
    await page.waitForSelector("#cityStatus", { state: "hidden", timeout: 55000 });
    assert.match(await page.locator("#objective").innerText(), /Lira/);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("#btnWorld").click();
    await page.waitForTimeout(850);
    await page.locator("#plus").click();
    await page.locator("#plus").click();
    await page.waitForSelector("body.split");
    await page.waitForTimeout(850);
    await page.locator("#minus").click();
    await page.locator("#minus").click();
    await page.waitForSelector("body.world");
    assert.equal(await page.frameLocator("#worldFrame").locator("#releaseNotes:visible").count(), 0);
    await page.route("**/waylore/guide", (route) =>
      route.fulfill({ status: 503, json: { error: "The local guide is unavailable. You can still follow the journal and visit towns." } })
    );
    await page.locator("#question").fill("Where next?");
    await page.locator("#send").click();
    await page.waitForFunction(() => document.getElementById("reply").textContent.includes("guide is unavailable"));
    await page.locator("#travel").click();
    await page.waitForSelector("#cityStatus", { state: "hidden", timeout: 55000 });
    assert.deepEqual(errors, []);
    console.log(
      "Passed: live model clue, linked destination, world, split, streets, journal persistence and mobile travel.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
