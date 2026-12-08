const assert = require("node:assert/strict");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const { setup, count, clickText, base, errors } = require("./schematic-selection-browser.cjs");

async function dismiss(page, expectedFocus) {
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector('[role="menu"]'));
  assert.equal(await page.evaluate((selector) => document.activeElement?.matches(selector), expectedFocus), true);
}

async function checkMenu(page) {
  await page.waitForSelector('[role="menu"]', { visible: true });
  const menu = await page.$eval('[role="menu"]', (element) => {
    const rect = element.getBoundingClientRect();
    return {
      items: [...element.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent.trim()),
      inside: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
    };
  });
  assert.deepEqual(menu.items, ["Select", "Add to collection", "Edit", "Download", "Delete"]);
  assert.equal(menu.inside, true, "menu stays in viewport");
  assert.equal(await page.evaluate(() => window.__copies.length), 0, "opening menu must not copy");
}

async function checkButtons(page) {
  const buttons = await page.$eval(".schematic-card", (card) => {
    const menu = card.querySelector(".schematic-card__menu-button");
    const preview = card.querySelector(".schematic-card__demo-button");
    const m = menu.getBoundingClientRect(), p = preview.getBoundingClientRect();
    const style = (element) => {
      const s = getComputedStyle(element);
      return [s.width, s.height, s.backgroundColor, s.color, s.border, s.borderRadius, s.transform];
    };
    return { adjacent: m.right < p.left && Math.abs(m.bottom - p.bottom) < 1, menu: style(menu), preview: style(preview) };
  });
  assert.equal(buttons.adjacent, true, "menu sits directly left of bottom-right preview");
  assert.deepEqual(buttons.menu, buttons.preview, "menu matches preview button style");
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const { page, state, context } = await setup(browser);
    await page.goto(base + "/library", { waitUntil: "networkidle0" });
    await page.waitForSelector(".schematic-card__primary");
    // Headless Chromium has no physical pointer and cannot emulate hover/pointer
    // via CDP. Activate the real CSS media branches to exercise desktop/hybrid
    // rendering; mobile below uses Chromium's native touch emulation.
    await page.evaluate(() => {
      for (const sheet of document.styleSheets) {
        for (const rule of sheet.cssRules) {
          if (rule instanceof CSSMediaRule && rule.cssText.includes(".schematic-card__menu-button")) {
            if (rule.conditionText.includes("hover: hover") && rule.conditionText.includes("pointer: fine")) {
              rule.media.mediaText = "all";
            }
          }
        }
      }
    });
    assert.equal(await page.$eval(".schematic-card__menu-button", (button) => getComputedStyle(button).display), "none");
    await page.waitForSelector(".schematic-card__demo-button", { visible: true });
    // Input capabilities, not viewport width, control visibility.
    await page.setViewport({ width: 600, height: 900 });
    assert.equal(await page.$eval(".schematic-card__menu-button", (button) => getComputedStyle(button).display), "none");
    await page.setViewport({ width: 1440, height: 900 });
    await (await page.$(".schematic-card__primary")).click({ button: "right" });
    await checkMenu(page);
    assert.equal(await page.$$eval('[role="menuitem"]', (items) => items.some((item) => item === document.activeElement || item.hasAttribute("data-hovered"))), false, "opening must not highlight the first item");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === "Select");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Add to collection");
    await page.screenshot({ path: "/tmp/schematic-card-menu-desktop.png" });
    await dismiss(page, ".schematic-card__primary");

    // Each menu targets its own asset; opening Edit neither copies nor selects.
    await (await page.$('.schematic-card__primary[aria-label="Copy Asset 1"]')).click({ button: "right" });
    await clickText(page, "Edit", '[role="menuitem"]');
    await page.waitForSelector(".edit-schematic__form");
    assert.equal(await page.$eval('.edit-schematic__form input[placeholder="Enter a name..."]', (input) => input.value), "Asset 1");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".edit-schematic__form"));

    // Existing destructive confirmation remains required; cancellation writes nothing.
    await (await page.$(".schematic-card__primary")).click({ button: "right" });
    await clickText(page, "Delete", '[role="menuitem"]');
    await page.waitForSelector('[role="dialog"]');
    assert.equal(state.mutations.length, 0);
    await page.$eval('[role="dialog"]', (dialog) => {
      [...dialog.querySelectorAll("button")].find((button) => button.textContent.trim() === "Cancel").click();
    });
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));

    // Keyboard and right-click retain the existing card behavior.
    await page.focus(".schematic-card__primary");
    await page.keyboard.down("Shift");
    await page.keyboard.press("F10");
    await page.keyboard.up("Shift");
    await checkMenu(page);
    await dismiss(page, ".schematic-card__primary");
    await (await page.$(".schematic-card__primary")).click({ button: "right" });
    await checkMenu(page);
    await dismiss(page, ".schematic-card__primary");

    // Rows keep existing direct action buttons, with no extra menu.
    await page.click('button[aria-label="Show as rows"]');
    await page.waitForSelector(".schematic-row__primary");
    assert.equal(await page.$(".schematic-row__menu-button"), null);
    await (await page.$(".schematic-row__primary")).click({ button: "right" });
    assert.equal(await page.$('[role="menu"]'), null);
    await page.click('button[aria-label="Show as cards"]');
    await page.waitForSelector(".schematic-card__menu-button");

    // Revoked write permissions remove actions even while the menu is open.
    await (await page.$(".schematic-card__primary")).click({ button: "right" });
    await page.evaluate(async () => {
      const { useUserStore } = await import("/src/store/user_store.ts");
      const user = useUserStore.getState().activeUser;
      useUserStore.setState({ activeUser: { ...user, permissions: { schematic: { get_schematic: true } } } });
    });
    await page.waitForFunction(() => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent.trim()).join() === "Select");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'));
    // A coarse pointer alongside a desktop mouse restores the explicit button.
    await page.evaluate(() => {
      for (const sheet of document.styleSheets) {
        for (const rule of sheet.cssRules) {
          if (rule instanceof CSSMediaRule && rule.conditionText.includes("any-pointer: coarse") && rule.cssText.includes(".schematic-card__menu-button")) {
            rule.media.mediaText = "all";
          }
        }
      }
    });
    await page.waitForSelector(".schematic-card__menu-button", { visible: true });
    await context.close();

    const mobile = await setup(browser, true, true);
    await mobile.page.goto(base + "/library", { waitUntil: "networkidle0" });
    await mobile.page.waitForSelector(".schematic-card__menu-button", { visible: true });
    await checkButtons(mobile.page);
    await mobile.page.tap(".schematic-card__menu-button");
    await checkMenu(mobile.page);
    assert.equal(await mobile.page.$$eval('[role="menuitem"]', (items) => items.some((item) => item === document.activeElement || item.hasAttribute("data-hovered"))), false, "touch opening must not highlight an item");
    await mobile.page.screenshot({ path: "/tmp/schematic-card-menu-mobile.png" });
    await clickText(mobile.page, "Select", '[role="menuitem"]');
    await count(mobile.page, 1);
    assert.equal(await mobile.page.evaluate(() => window.__copies.length), 0);
    await mobile.page.setViewport({ width: 1440, height: 900, isMobile: true, hasTouch: true });
    await mobile.page.waitForSelector(".schematic-card__menu-button", { visible: true });
    await mobile.context.close();
    assert.deepEqual(errors, []);
    console.log("Card menus passed: simulated mouse/hybrid CSS branches, touch button visible at narrow/wide widths, matching bottom-right buttons, right-click, keyboard/focus, target isolation, confirmations, permissions, mobile, viewport bounds, no accidental copy; rows retain direct buttons only.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
