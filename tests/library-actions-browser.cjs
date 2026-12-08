const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const {
  setup,
  selectFirst,
  count,
  clickText,
  base,
  a,
  b,
  all,
  errors,
} = require("./schematic-selection-browser.cjs");
const { beginDrag, finishDrag } = require("./schematic-drag-browser.cjs");
const c = "c".repeat(24),
  d = "9".repeat(24);
const artifacts = fs.mkdtempSync(join(tmpdir(), "library-actions-browser-"));
const folder = (id) =>
  `.library__folder-link[href="/library/collections/${id}"]`;
const row = (id) => `.library__tree-row:has(${folder(id)})`;
const primary = (id) => `.schematic-card__primary[data-schematic-id="${id}"]`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function menu(page, id) {
  await page.click(folder(id), { button: "right" });
  await page.waitForSelector('[role="menu"]');
}
async function drag(page, target, source, zone) {
  const pending = await beginDrag(page, target, source, zone);
  await finishDrag(page, pending);
}
async function expandAll(page) {
  const button = await page.$('button[aria-label="Expand all collections"]');
  if (button && !await button.evaluate(el => el.disabled)) await button.click();
}
async function treeOrder(page) {
  return page.$$eval(
    'nav[aria-label="Collection folders"] > .library__tree > li > .library__tree-row > a',
    (rows) => rows.map((row) => row.getAttribute("href").split("/").at(-1)),
  );
}

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const transfer = await setup(browser);
    const { page, state } = transfer;
    state.nodes.push(
      { _id: c, name: "Desert", parent_id: null, hierarchy_version: 0 },
      { _id: d, name: "Tiny", parent_id: b, hierarchy_version: 0 },
    );
    state.members.set(c, new Set(all.map((item) => item._id)));
    state.members.set(d, new Set());
    state.orderingEnabled = false;
    await page.goto(`${base}/library/collections/${a}`, {
      waitUntil: "networkidle0",
    });
    await page.waitForFunction(() => document.body.textContent.includes("Collection ordering unavailable"));
    await menu(page, a);
    assert.equal(await page.$$eval('[role="menuitem"]', items => items.find(item => item.textContent.trim() === "Pin to top")?.getAttribute("data-disabled")), "true");
    await page.keyboard.press("Escape");
    state.orderingEnabled = true;
    await clickText(page, "Reload collections");
    await page.waitForFunction(() => !document.body.textContent.includes("Collection ordering unavailable"));
    await menu(page, a);
    assert.equal(await page.$$eval('[role="menuitem"]', items => items[0].textContent.trim()), "Pin to top");
    assert.equal(await page.$$eval('[role="menuitem"]', items => items.find(item => item.textContent.trim() === "Pin to top")?.hasAttribute("data-disabled")), false);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'));
    await expandAll(page);
    await page.waitForSelector(folder(d));
    await drag(page, folder(b), primary(all[0]._id));
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          `.schematic-card__primary[data-schematic-id="${id}"]`,
        ),
      {},
      all[0]._id,
    );
    assert.deepEqual(state.mutations.at(-1).post.schematicIds, [all[0]._id]);
    assert.ok(
      state.members.get(b).has(all[0]._id) &&
        !state.members.get(a).has(all[0]._id) &&
        state.members.get(c).has(all[0]._id),
    );
    await count(page, 0);
    await selectFirst(page);
    await page.click(primary(all[2]._id));
    await count(page, 2);
    const beforeEscape = state.mutations.length;
    await page.keyboard.press("Escape");
    await count(page, 0);
    assert.equal(await page.$('.schematic-card--selected'), null);
    assert.equal(state.mutations.length, beforeEscape, "Escape only clears selection");
    await selectFirst(page);
    await drag(page, folder(b), primary(all[2]._id));
    await count(page, 1);
    assert.ok(state.members.get(a).has(all[1]._id));
    await page.waitForSelector(primary(all[3]._id));
    await page.click(primary(all[3]._id));
    await count(page, 2);
    await drag(page, folder(c), primary(all[1]._id));
    await count(page, 0);
    assert.deepEqual(state.mutations.at(-1).post.schematicIds, [
      all[1]._id,
      all[3]._id,
    ]);
    assert.ok(state.members.get(b).has(all[0]._id));
    await page.keyboard.down("Alt");
    await drag(page, folder(b), primary(all[4]._id));
    await page.keyboard.up("Alt");
    await page.waitForFunction(
      () => !document.querySelector(".schematic-selection"),
    );
    assert.equal(
      state.mutations.at(-1).path,
      `/add-schematics-to-collection/${b}`,
    );
    assert.ok(
      state.members.get(a).has(all[4]._id) &&
        state.members.get(b).has(all[4]._id),
    );
    assert.equal(await page.evaluate(() => window.__copies.length), 0);
    console.log("Native single/batch/Alt transfers passed.");

    await page.click(primary(all[4]._id), { button: "right" });
    await clickText(page, "Add to collection", '[role="menuitem"]');
    await page.waitForSelector('input[placeholder="Choose collection"]');
    await page.click('input[placeholder="Choose collection"]');
    await clickText(page, "Forest / Trees", '[role="option"]');
    await clickText(page, "Add 1");
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"]'),
    );
    await count(page, 0);

    await menu(page, b);
    await clickText(page, "Edit collection", '[role="menuitem"]');
    await page.waitForSelector('input[placeholder="Collection name"]');
    assert.equal(
      await page.$eval(
        'input[placeholder="Collection name"]',
        (el) => el.value,
      ),
      "Trees",
    );
    assert.equal(new URL(page.url()).pathname, `/library/collections/${a}`);
    await page.click('input[placeholder="Collection name"]', { clickCount: 3 });
    await page.type('input[placeholder="Collection name"]', "Oak");
    await clickText(page, "Save");
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(
            `.library__folder-link[href="/library/collections/${id}"]`,
          )
          ?.textContent.includes("Oak"),
      {},
      b,
    );
    assert.equal(new URL(page.url()).pathname, `/library/collections/${a}`);
    await page.waitForFunction(() => !document.querySelector('[aria-label="Close edit collection"]').disabled);
    await page.keyboard.press("Escape");
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    await page.click('button[aria-label="Collapse all collections"]');
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          `.library__folder-link[href="/library/collections/${id}"]`,
        ),
      {},
      b,
    );
    assert.equal(new URL(page.url()).pathname, `/library/collections/${a}`);
    await expandAll(page);
    await page.click(folder(b));
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(
            `.library__folder-link[href="/library/collections/${id}"]`,
          )
          ?.getAttribute("aria-current") === "page",
      {},
      b,
    );
    await page.click('button[aria-label="Collapse all collections"]');
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          `.library__folder-link[href="/library/collections/${id}"]`,
        ),
      {},
      b,
    );
    await page.click('button[aria-label="Reveal current collection"]');
    await page.waitForSelector(folder(b));
    await page.type('input[aria-label="Search collections"]', "Forest");
    await page.waitForSelector('nav[aria-label="Collection search results"]');
    await page.click('button[aria-label="Reveal current collection"]');
    assert.equal(
      await page.$eval(
        'input[aria-label="Search collections"]',
        (el) => el.value,
      ),
      "",
    );
    await page.type('input[aria-label="Search collections"]', "Oak");
    await page.waitForSelector('nav[aria-label="Collection search results"]');
    await page.click(`nav[aria-label="Collection search results"] ${folder(b)}`);
    await page.waitForSelector(folder(d));
    assert.equal(await page.$eval('input[aria-label="Search collections"]', el => el.value), "");
    console.log("Targeted editor and expand/collapse/reveal passed.");

    await drag(page, row(c), row(a), 0.1);
    await page.waitForFunction(() =>
      document
        .querySelector(".library__sidebar-browser")
        ?.textContent.includes("Order:"),
    );
    await page.waitForFunction(
      (first) =>
        document
          .querySelector(
            'nav[aria-label="Collection folders"] > ul > li > div > a',
          )
          ?.getAttribute("href")
          .endsWith(first),
      {},
      a,
    );
    assert.equal(state.rootMode, "manual");
    await menu(page, a);
    await clickText(
      page,
      "Sort collection alphabetically",
      '[role="menuitem"]',
    );
    await page.waitForFunction(
      (first) =>
        document
          .querySelector(
            'nav[aria-label="Collection folders"] > ul > li > div > a',
          )
          ?.getAttribute("href")
          .endsWith(first),
      {},
      c,
    );
    assert.equal(state.rootMode, "alphabetical");
    await expandAll(page);
    const moving = await beginDrag(page, row(c), row(a), 0.1);
    await page.waitForSelector('li[data-collection-drop="before"]');
    await page.screenshot({ path: join(artifacts, "collection-before.png") });
    await finishDrag(page, moving);
    await page.waitForFunction(
      (first) =>
        document
          .querySelector(
            'nav[aria-label="Collection folders"] > ul > li > div > a',
          )
          ?.getAttribute("href")
          .endsWith(first),
      {},
      a,
    );
    assert.deepEqual(await treeOrder(page), [a, c]);
    await menu(page, a);
    await clickText(
      page,
      "Sort collection alphabetically",
      '[role="menuitem"]',
    );
    await page.waitForFunction(
      (first) =>
        document
          .querySelector(
            'nav[aria-label="Collection folders"] > ul > li > div > a',
          )
          ?.getAttribute("href")
          .endsWith(first),
      {},
      c,
    );
    const afterSubtree = await beginDrag(page, row(a), row(c), 0.92);
    await page.waitForSelector('li[data-collection-drop="after"]');
    assert.ok(
      await page.$eval('li[data-collection-drop="after"]', (el) => {
        const row = el.querySelector(".library__tree-row");
        return (
          el.getBoundingClientRect().bottom >
            row.getBoundingClientRect().bottom + 20 &&
          getComputedStyle(el, "::after").height === "2px"
        );
      }),
    );
    await page.screenshot({
      path: join(artifacts, "collection-after-subtree.png"),
    });
    await finishDrag(page, afterSubtree);
    await page.waitForFunction(
      (first) =>
        document
          .querySelector(
            'nav[aria-label="Collection folders"] > ul > li > div > a',
          )
          ?.getAttribute("href")
          .endsWith(first),
      {},
      a,
    );
    await drag(page, row(b), row(c));
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          'nav[aria-label="Collection folders"] > ul > li > div > a[href="/library/collections/' +
            id +
            '"]',
        ),
      {},
      c,
    );
    assert.equal(state.nodes.find((node) => node._id === c).parent_id, b);
    await expandAll(page);
    await drag(page, ".library__root-link", row(c));
    await page.waitForFunction(
      (id) =>
        Boolean(
          document.querySelector(
            'nav[aria-label="Collection folders"] > ul > li > div > a[href="/library/collections/' +
              id +
              '"]',
          ),
        ),
      {},
      c,
    );
    assert.equal(state.nodes.find((node) => node._id === c).parent_id, null);
    assert.equal(state.nodes.find((node) => node._id === d).parent_id, b);
    console.log(
      "Menu ordering, native reorder, nesting and root placement passed.",
    );

    // Manage B while root's schematic query is filtered to B.
    await page.click(".library__root-link");
    await page.waitForSelector(".browse-schematics__grid");
    await page.evaluate(async (id) => {
      const { useSchematicsStore } = await import(
        "/src/store/schematic_store.ts"
      );
      useSchematicsStore.getState().setSelectedCollectionIds([id]);
    }, b);
    await page.waitForSelector(primary(all[0]._id));
    await menu(page, b);
    await clickText(page, "Manage schematics", '[role="menuitem"]');
    await page.waitForSelector(
      '.manage-schematics-modal__content input[type="checkbox"]',
    );
    await page.click(
      '.manage-schematics-modal__content input[type="checkbox"]',
    );
    const buttons = await page.$$eval(
      ".manage-schematics-modal__content button",
      (els) => els.map((el) => el.textContent.trim()),
    );
    const saveLabel = buttons.find((label) => label.startsWith("Save"));
    await clickText(
      page,
      saveLabel,
      ".manage-schematics-modal__content button",
    );
    await page.waitForFunction(
      () => !document.querySelector(".manage-schematics-modal__content"),
    );
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          `.schematic-card__primary[data-schematic-id="${id}"]`,
        ),
      {},
      all[0]._id,
    );
    assert.ok(!state.members.get(b).has(all[0]._id));
    assert.equal(new URL(page.url()).pathname, "/library");
    await menu(page, a);
    assert.equal(
      await page.$$eval('[role="menuitem"]', (items) =>
        items
          .find((item) => item.textContent.trim() === "Delete collection")
          ?.getAttribute("data-disabled"),
      ),
      "true",
    );
    await page.keyboard.press("Escape");
    await menu(page, c);
    await clickText(page, "Delete collection", '[role="menuitem"]');
    await clickText(page, "Delete collection", '[role="dialog"] button');
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          `.library__folder-link[href="/library/collections/${id}"]`,
        ),
      {},
      c,
    );
    assert.equal(state.deleted.size, 0, "collection deletion keeps schematics");
    assert.equal(new URL(page.url()).pathname, "/library");
    await menu(page, b);
    const newTab = await page.$eval(
      '[role="menuitem"][target="_blank"]',
      (el) => ({ href: el.getAttribute("href"), rel: el.getAttribute("rel") }),
    );
    assert.equal(newTab.href, `/library/collections/${b}`);
    assert.ok(newTab.rel.includes("noopener"));
    await clickText(page, "Upload schematic", '[role="menuitem"]');
    await page.waitForFunction(() =>
      document.querySelector('[role="dialog"]')?.textContent.includes("Oak"),
    );
    assert.equal(new URL(page.url()).pathname, "/library");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"]'),
    );
    await page.evaluate(async () => {
      const { useUserStore } = await import("/src/store/user_store.ts");
      const user = useUserStore.getState().activeUser;
      useUserStore.setState({
        activeUser: {
          ...user,
          permissions: {
            ...user.permissions,
            collection: {
              ...user.permissions.collection,
              edit_collection: false,
            },
          },
        },
      });
    });
    await menu(page, a);
    const labels = await page.$$eval('[role="menuitem"]', (items) =>
      items.map((item) => item.textContent.trim()),
    );
    assert.ok(
      !labels.includes("Edit collection") &&
        !labels.includes("Manage schematics") &&
        !labels.includes("Pin to top"),
    );
    await clickText(page, "Copy link", '[role="menuitem"]');
    await page.waitForFunction(
      (url) => window.__copies.at(-1) === url,
      {},
      `${base}/library/collections/${a}`,
    );
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'));
    const emptySpace = await page.$('nav[aria-label="Collection folders"]');
    const emptyBox = await emptySpace.boundingBox();
    await page.mouse.click(
      emptyBox.x + emptyBox.width - 8,
      emptyBox.y + emptyBox.height - 12,
      { button: "right" },
    );
    await clickText(page, "New collection", '[role="menuitem"]');
    await page.waitForFunction(() =>
      document.body.textContent.includes("Inside Library"),
    );
    await page.keyboard.press("Escape");

    const unknown = await setup(browser);
    await unknown.page.goto(`${base}/library/collections/${a}`, {
      waitUntil: "networkidle0",
    });
    await expandAll(unknown.page);
    unknown.state.failure = "network";
    await drag(unknown.page, folder(b), primary(all[0]._id));
    await unknown.page.waitForFunction(() =>
      document
        .querySelector(".schematic-selection")
        ?.textContent.includes("Result uncertain"),
    );
    assert.ok(await unknown.page.$(".schematic-selection button"));
    assert.equal(
      await unknown.page.$('.schematic-card__primary[draggable="true"]'),
      null,
    );

    const mobile = await setup(browser, true, true);
    await mobile.page.goto(`${base}/library`, { waitUntil: "networkidle0" });
    await mobile.page.click('button[aria-label="Open collections"]');
    await mobile.page.waitForSelector(".library__drawer .library__folder-menu");
    await wait(350);
    await mobile.page.click(`.library__drawer ${folder(a)}`);
    await mobile.page.waitForFunction(id => location.pathname.endsWith(id), {}, a);
    await mobile.page.waitForSelector(`.library__drawer ${folder(b)}`);
    await mobile.page.click(`.library__drawer ${folder(a)}`);
    await mobile.page.waitForSelector(`.library__drawer ${folder(b)}`, { hidden: true });
    await mobile.page.click(`.library__drawer ${folder(a)}`);
    await mobile.page.waitForSelector(`.library__drawer ${folder(b)}`);
    await mobile.page.click(`.library__drawer ${folder(b)}`);
    await mobile.page.waitForSelector('.library__drawer', { hidden: true });
    await mobile.page.click('button[aria-label="Open collections"]');
    await mobile.page.waitForSelector(".library__drawer .library__folder-menu");
    await wait(350);
    assert.equal(
      await mobile.page.$eval(
        ".library__drawer .library__folder-menu",
        (el) => getComputedStyle(el).opacity,
      ),
      "1",
    );
    await mobile.page.click(".library__drawer .library__folder-menu");
    await clickText(mobile.page, "New subcollection", '[role="menuitem"]');
    await mobile.page.waitForFunction(() =>
      document.body.textContent.includes("Inside Forest"),
    );
    await page.screenshot({ path: join(artifacts, "sidebar-actions.png") });
    const large = await setup(browser);
    let serial = 2000;
    for (let i = 0; i < 25; i++) {
      const rootId = String(serial++).padStart(24, "0");
      large.state.nodes.push({
        _id: rootId,
        name: `Group ${i}`,
        parent_id: null,
        hierarchy_version: 0,
      });
      large.state.members.set(rootId, new Set());
      for (let j = 0; j < 20; j++) {
        const id = String(serial++).padStart(24, "0");
        large.state.nodes.push({
          _id: id,
          name: `Child ${j}`,
          parent_id: rootId,
          hierarchy_version: 0,
        });
        large.state.members.set(id, new Set());
      }
    }
    await large.page.goto(`${base}/library`, { waitUntil: "networkidle0" });
    const expansionStarted = Date.now();
    await expandAll(large.page);
    await large.page.waitForFunction(
      (expected) =>
        document.querySelectorAll(".library__sidebar .library__tree-row")
          .length === expected,
      {},
      large.state.nodes.length,
    );
    const expandAllMilliseconds = Date.now() - expansionStarted;
    await large.page.click('button[aria-label="Collapse all collections"]');
    await large.page.waitForFunction(
      () =>
        document.querySelectorAll(".library__sidebar .library__tree-row")
          .length === 26,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        passed: true,
        cases: [
          "single/batch/Alt native schematic drag",
          "single-item Add menu",
          "other memberships preserved",
          "targeted sidebar editor",
          "expand/collapse/reveal",
          "sort reset",
          "native collection reorder/reparent/root",
          "filtered Library invalidation",
          "empty-selection recovery",
          "mobile ellipsis",
          "expanded-subtree insertion indicator",
          "leaf deletion and parent guard",
          "targeted upload and read-only menus",
          "527-node expansion/collapse",
          "copy link and empty-space root creation menu",
          "Escape clears schematic selection",
          "ordering unavailable recovery",
          "folder-row navigation and toggling on desktop/mobile",
          "search result reveals subcollections",
        ],
        expandAllMilliseconds,
        artifacts,
      }),
    );
  } catch (error) {
    for (const page of await browser.pages())
      await page
        .screenshot({ path: join(artifacts, `failure-${Date.now()}.png`) })
        .catch(() => {});
    console.error("Browser artifacts:", artifacts);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
