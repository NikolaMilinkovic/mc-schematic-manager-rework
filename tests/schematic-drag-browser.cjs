const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const { setup, selectFirst, count, clickText, base, a, b, all, errors } = require("./schematic-selection-browser.cjs");
const artifacts = fs.mkdtempSync(join(tmpdir(), "schematic-drag-browser-"));
const mime = "application/x-schematic-selection";
const folder = (id) => `.library__folder-link[href="/library/collections/${id}"]`;

async function beginDrag(page, targetSelector, sourceSelector = '.schematic-card__primary[draggable="true"]', zone = 0.5) {
  await page.waitForFunction(selector => {
    const source = document.querySelector(selector);
    return source?.getAttribute("draggable") === "true" && source.getAttribute("aria-disabled") !== "true";
  }, {}, sourceSelector);
  await page.setDragInterception(true);
  await page.evaluate(() => {
    if (window.__dragDebugInstalled) return;
    window.__dragDebugInstalled = true; window.__dragStarts=[];
    document.addEventListener("dragstart", event => { queueMicrotask(() => window.__dragStarts.push({ id:event.target.dataset.schematicId, prevented:event.defaultPrevented })); }, true);
  });
  const source = await page.$(sourceSelector);
  const target = await page.$(targetSelector);
  let timer;
  const data = await Promise.race([
    (async () => {
      const start = await source.clickablePoint();
      const targetBox = await target.boundingBox();
      const end = { x: targetBox.x + targetBox.width / 2, y: targetBox.y + targetBox.height * zone };
      const intercepted = new Promise(resolve => page._client().once("Input.dragIntercepted", event => resolve(event.data)));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 18, start.y, { steps: 3 });
      await page.mouse.move(end.x, end.y, { steps: 12 });
      return intercepted;
    })(),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Drag did not start: ${sourceSelector} -> ${targetSelector}`)), 10000); }),
  ]).catch(async (error) => { error.message += " " + JSON.stringify(await page.evaluate(() => ({ starts:window.__dragStarts, active:document.activeElement?.className }))); throw error; }).finally(() => clearTimeout(timer));
  const expected = sourceSelector.includes("library__tree-row") ? "application/x-library-collection" : mime;
  assert.ok(data.items.some((item) => item.mimeType === expected));
  const box = await target.boundingBox();
  const point = { x: box.x + box.width / 2, y: box.y + box.height * zone };
  await page.mouse.dragEnter(point, data);
  await page.mouse.dragOver(point, data);
  return { target, data, point };
}
async function finishDrag(page, pending) {
  await page.mouse.drop(pending.point, pending.data);
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector("[data-drop-allowed]"));
}
async function selectFour(page) {
  await selectFirst(page);
  const cards = await page.$$(".schematic-card__primary");
  for (const card of cards.slice(1, 4)) await card.click();
  await count(page, 4);
}

module.exports = { beginDrag, finishDrag };

if (require.main === module) (async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const { page, state } = await setup(browser);
    const otherMembers = new Set(all.map((item) => item._id));
    state.members.set("other", otherMembers);
    await page.goto(base + "/library", { waitUntil: "networkidle0" });
    assert.ok(await page.$('.schematic-card__primary[draggable="true"]'));
    await page.click('button[aria-label="Expand all collections"]');
    await selectFour(page);
    await page.click('.browse-schematics__header-actions button[aria-label="Next page"]');
    await page.waitForFunction(() => document.querySelector(".schematic-card__title")?.textContent === "Asset 100");
    await page.click(".schematic-card__primary");
    await count(page, 5);
    const pending = await beginDrag(page, folder(b));
    await page.waitForSelector(`${folder(b)}[data-drop-active]`);
    assert.equal(await page.$eval(`${folder(b)} .library__drop-label`, (el) => el.textContent), "Add 5");
    await page.screenshot({ path: join(artifacts, "add-hover.png") });
    await finishDrag(page, pending);
    await count(page, 0);
    const selectedIds = [...all.slice(0, 4), all[100]].map((item) => item._id);
    assert.deepEqual(state.mutations.at(-1), {
      path: `/add-schematics-to-collection/${b}`,
      post: { addedSchematicIds: selectedIds, removedSchematicIds: [] },
    });
    assert.ok(selectedIds.every((id) => state.members.get(a).has(id) && state.members.get(b).has(id) && otherMembers.has(id)));
    assert.equal(new URL(page.url()).pathname, "/library");
    assert.equal(await page.$('[role="dialog"]'), null);
    assert.equal(await page.evaluate(() => window.__copies.length), 0);

    await page.click(folder(a));
    await page.waitForSelector(".collection-details .schematic-card__primary");
    await selectFour(page);
    const move = await beginDrag(page, folder(b));
    await page.waitForSelector(`${folder(b)}[data-drop-active]`);
    assert.equal(await page.$eval(`${folder(b)} .library__drop-label`, (el) => el.textContent), "Move 4");
    await page.screenshot({ path: join(artifacts, "move-hover.png") });
    await finishDrag(page, move);
    await count(page, 0);
    assert.deepEqual(state.mutations.at(-1), {
      path: "/schematics/bulk-move",
      post: { schematicIds: selectedIds.slice(0, 4), sourceCollectionId: a, destinationCollectionId: b },
    });
    for (const id of selectedIds.slice(0, 4)) {
      assert.ok(!state.members.get(a).has(id));
      assert.ok(state.members.get(b).has(id) && otherMembers.has(id));
    }
    assert.equal(state.members.get(b).size, 5, "existing destination membership stays unique");
    assert.equal(new URL(page.url()).pathname, `/library/collections/${a}`);
    await page.waitForFunction(() => document.querySelector(".schematic-card__title")?.textContent === "Asset 4");

    await selectFirst(page);
    let before = state.mutations.length;
    const invalid = await beginDrag(page, folder(b));
    const same = await page.$(folder(a));
    const sameBox = await same.boundingBox();
    const samePoint = { x:sameBox.x+sameBox.width/2, y:sameBox.y+sameBox.height/2 };
    await page.mouse.dragEnter(samePoint, invalid.data);
    await page.mouse.dragOver(samePoint, invalid.data);
    await page.mouse.drop(samePoint, invalid.data);
    await page.mouse.up();
    await page._client().send("Input.cancelDragging");
    await count(page, 1);
    assert.equal(state.mutations.length, before, "same-folder drop does nothing");
    console.log("Same-folder guard passed; testing Escape.");
    const cancelled = await beginDrag(page, folder(b));
    await page.waitForSelector("[data-drop-active]");
    await page.keyboard.press("Escape");
    // With native drag interception, CDP must finish the cancellation lifecycle.
    await page._client().send("Input.dispatchDragEvent", { type:"dragCancel", x:cancelled.point.x, y:cancelled.point.y, data:cancelled.data });
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector("[data-drop-allowed]"));
    await count(page, 1);
    assert.equal(state.mutations.length, before, "Escape does not mutate");
    // Replaying drag data after cancellation cannot revive the old session.
    await page.evaluate((id, type) => {
      const dataTransfer = new DataTransfer(); dataTransfer.setData(type, "1");
      document.querySelector(`.library__folder-link[href="/library/collections/${id}"]`).dispatchEvent(new DragEvent("drop", { bubbles:true, cancelable:true, dataTransfer }));
    }, b, mime);
    assert.equal(state.mutations.length, before);

    console.log("Escape passed; testing rejected move.");
    state.failure = "rejected";
    await finishDrag(page, await beginDrag(page, folder(b)));
    await page.waitForFunction(() => document.querySelector(".schematic-card__primary")?.getAttribute("aria-disabled") === "false");
    await count(page, 1);
    assert.ok(state.members.get(a).has(all[4]._id));
    assert.ok(!state.members.get(b).has(all[4]._id));
    state.failure = null;

    console.log("Rejected move passed; testing stale route.");
    // A route change invalidates the frozen drag even if its data is replayed.
    const stale = await beginDrag(page, folder(b));
    before = state.mutations.length;
    await page.evaluate((id) => {
      history.pushState({}, "", `/library/collections/${id}`);
      dispatchEvent(new PopStateEvent("popstate"));
    }, b);
    await page.waitForFunction(() => !document.querySelector(".schematic-selection"));
    await (await page.$(folder(a))).drop(stale.data);
    await page.mouse.up();
    assert.equal(state.mutations.length, before);

    console.log("Stale route passed; testing search target.");
    // Collection search results accept the same batch gesture.
    await selectFirst(page);
    await page.type('input[aria-label="Search collections"]', "Forest");
    await page.waitForSelector('nav[aria-label="Collection search results"]');
    await page.waitForSelector(folder(a));
    await page.evaluate((id) => {
      const source = document.querySelector('.schematic-card__primary[draggable="true"]');
      const target = document.querySelector(`.library__folder-link[href="/library/collections/${id}"]`);
      const dataTransfer = new DataTransfer();
      source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
      target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      source.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
    }, a);
    await count(page, 0);
    assert.ok(state.members.get(a).has(all[0]._id));
    assert.ok(!state.members.get(b).has(all[0]._id));

    console.log("Search target passed; testing row drag.");
    const rows = await setup(browser);
    await rows.page.goto(base + "/library", { waitUntil: "networkidle0" });
    await rows.page.click('button[aria-label="Show as rows"]');
    await rows.page.waitForSelector(".schematic-row__checkbox input");
    const checks = await rows.page.$$(".schematic-row__checkbox input");
    await checks[0].click();
    await checks[1].click();
    await count(rows.page, 2);
    await finishDrag(rows.page, await beginDrag(rows.page, `.library__folder-tile[href="/library/collections/${a}"]`, '.schematic-row__primary[draggable="true"]'));
    await count(rows.page, 0);
    assert.equal(rows.state.mutations.at(-1).post.addedSchematicIds.length, 2);
    assert.equal(await rows.page.evaluate(() => window.__copies.length), 0);

    await rows.page.click(".schematic-row__checkbox input");
    await count(rows.page, 1);
    console.log("Row drag passed; testing permission loss.");
    await rows.page.evaluate(async () => {
      const { useUserStore } = await import("/src/store/user_store.ts");
      const user = useUserStore.getState().activeUser;
      useUserStore.setState({ activeUser: { ...user, permissions: { ...user.permissions, collection: { ...user.permissions.collection, edit_collection: false } } } });
    });
    await rows.page.waitForFunction(() => !document.querySelector('.schematic-row__primary[draggable="true"]'));
    before = rows.state.mutations.length;
    await rows.page.evaluate((id, type) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData(type, "1");
      const source = document.querySelector(".schematic-row__primary");
      window.__dragCancelled = !source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
      document.querySelector(`.library__folder-link[href="/library/collections/${id}"]`).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    }, a, mime);
    assert.equal(await rows.page.evaluate(() => window.__dragCancelled), true);
    assert.equal(rows.state.mutations.length, before);

    console.log("Permission loss passed; testing unknown result.");
    const uncertain = await setup(browser);
    await uncertain.page.goto(`${base}/library/collections/${a}`, { waitUntil: "networkidle0" });
    await uncertain.page.click('button[aria-label="Expand all collections"]');
    await selectFirst(uncertain.page);
    uncertain.state.failure = "network";
    await finishDrag(uncertain.page, await beginDrag(uncertain.page, folder(b)));
    await uncertain.page.waitForFunction(() => document.querySelector(".schematic-selection")?.textContent.includes("Result uncertain"));
    assert.equal(await uncertain.page.$('.schematic-card__primary[draggable="true"]'), null);
    assert.equal(uncertain.state.mutations.length, 1);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, cases: ["native multi-card drag", "off-page selections", "root add preserves memberships", "atomic move request", "existing destination membership", "source refresh", "same-folder no-op", "Escape cancellation", "stale drag", "rejected batch", "search result drop", "row drag", "child tile drop", "permission loss", "unknown outcome blocks drag"], artifacts }));
  } catch (error) {
    for (const page of await browser.pages()) await page.screenshot({ path: join(artifacts, `failure-${Date.now()}.png`) }).catch(() => {});
    console.error("Browser artifacts:", artifacts);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
