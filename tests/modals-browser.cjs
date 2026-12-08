const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const { setup, clickText, base, a, all, errors } = require("./schematic-selection-browser.cjs");

const artifacts = fs.mkdtempSync(join(tmpdir(), "modals-browser-"));
const dialog = '[role="dialog"]';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function checkModal(page, title) {
  await page.waitForSelector(dialog);
  await page.evaluate(() => document.fonts.ready);
  await wait(250);
  const report = await page.$eval(dialog, (el) => {
    const rect = el.getBoundingClientRect();
    const header = el.querySelector(".mantine-Modal-header");
    const label = document.getElementById(el.getAttribute("aria-labelledby"));
    return {
      title: label?.textContent,
      centered: Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 2,
      fits: rect.x >= 0 && rect.right <= innerWidth && rect.height <= innerHeight,
      overflow: el.scrollWidth > el.clientWidth,
      headerGradient: getComputedStyle(header).backgroundImage.includes("linear-gradient"),
      headerBorder: getComputedStyle(header).borderBottomWidth,
      closeBorder: getComputedStyle(el.querySelector(".mantine-Modal-close")).borderWidth,
      labelsTitleCase: [...el.querySelectorAll(".mantine-InputWrapper-label, .img-input__label")]
        .every((label) => getComputedStyle(label).textTransform === "none"),
    };
  });
  assert.deepEqual(report, {
    title,
    centered: true,
    fits: true,
    overflow: false,
    headerGradient: true,
    headerBorder: "1px",
    closeBorder: "0px",
    labelsTitleCase: true,
  });
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await page.$eval(dialog, (el) => el.contains(document.activeElement)), true);
  }
}

async function closeModal(page) {
  await page.focus(`${dialog} .mantine-Modal-close`);
  await page.keyboard.press("Escape");
  await page.waitForSelector(dialog, { hidden: true });
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    for (const mobile of [false, true]) {
      const { page, state } = await setup(browser, true, mobile);
      await page.goto(`${base}/library`, { waitUntil: "networkidle0" });

      await clickText(page, "New collection");
      await checkModal(page, "New Collection");
      await page.screenshot({ path: join(artifacts, `new-collection-${mobile ? "mobile" : "desktop"}.png`) });
      await closeModal(page);

      await page.goto(`${base}/library/collections/${a}`, { waitUntil: "networkidle0" });
      await clickText(page, "Details");
      await checkModal(page, "Collection Details");
      await page.screenshot({ path: join(artifacts, `details-${mobile ? "mobile" : "desktop"}.png`) });
      if (mobile) {
        await page.setViewport({ width: 390, height: 480, isMobile: true, hasTouch: true });
        await checkModal(page, "Collection Details");
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      }

      // Hold a real mocked save response: no dismissal may discard a pending write.
      let release;
      const reachedAPI = new Promise((started) => {
        state.beforeWrite = () => new Promise((resolve) => {
          release = resolve;
          started();
        });
      });
      await clickText(page, "Save");
      await Promise.race([reachedAPI, wait(5000).then(() => { throw new Error("Save did not reach mocked API"); })]);
      await page.waitForFunction(() => document.querySelector('[aria-label="Close collection details"]').disabled);
      await page.keyboard.press("Escape");
      await page.mouse.click(2, 2);
      assert.ok(await page.$(dialog));
      assert.equal(await page.$eval('input[placeholder="Collection name"]', (el) => el.disabled), true);
      assert.ok(release, "Save reached mocked API");
      release();
      await page.waitForFunction(() => !document.querySelector('[aria-label="Close collection details"]').disabled);
      state.beforeWrite = null;
      await closeModal(page);
      await page.$$eval(".Toastify__close-button", (buttons) => buttons.forEach((button) => button.click()));
      await page.waitForSelector(".Toastify__toast", { hidden: true });

      await page.click('[aria-label="Move collection"]');
      await checkModal(page, "Move collection");
      await page.screenshot({ path: join(artifacts, `move-${mobile ? "mobile" : "desktop"}.png`) });
      await closeModal(page);

      await page.click(`.schematic-card__primary[data-schematic-id="${all[0]._id}"]`, { button: "right" });
      await clickText(page, "Edit", '[role="menuitem"]');
      await checkModal(page, "Edit Schematic");
      await page.screenshot({ path: join(artifacts, `edit-${mobile ? "mobile" : "desktop"}.png`) });
      await closeModal(page);

      if (mobile) {
        await page.click('[aria-label="Open menu"]');
        await checkModal(page, "Menu");
        await closeModal(page);
        await page.click('[aria-label="Open collections"]');
        await page.waitForSelector('.library__drawer nav[aria-label="Collection folders"]');
        await wait(250);
        await page.click('[aria-label="Close collections"]');
        await page.waitForSelector(dialog, { hidden: true });
      } else {
        assert.ok(await page.$('.library__sidebar nav[aria-label="Collection folders"]'));
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      console.log(`${mobile ? "Mobile" : "Desktop"} modals: centered, named, styled, focus-contained; pending saves guarded; collection navigation retained.`);
    }
    assert.deepEqual(errors, []);
    console.log(`Browser artifacts: ${artifacts}`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  console.error(`Browser artifacts: ${artifacts}`);
  process.exitCode = 1;
});
