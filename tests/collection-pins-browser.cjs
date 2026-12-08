const assert = require("node:assert/strict");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const { setup, clickText, base, a, errors } = require("./schematic-selection-browser.cjs");
const { beginDrag, finishDrag } = require("./schematic-drag-browser.cjs");
const c = "c".repeat(24);
const folder = id => `.library__folder-link[href="/library/collections/${id}"]`;

async function menu(page, id, action) {
  await page.click(folder(id), { button: "right" });
  await page.waitForSelector('[role="menu"]');
  const items = await page.$$eval('[role="menuitem"]', items => items.map(item => ({ label: item.textContent.trim(), icon: Boolean(item.querySelector('svg')) })));
  assert.match(items[0].label, /^(Pin to top|Unpin collection)$/);
  assert.ok(items.every(item => item.icon), 'every collection menu item has an icon');
  assert.ok(!items.some(item => ['Move up', 'Move down'].includes(item.label)));
  await clickText(page, action, '[role="menuitem"]');
}

async function reorder(page) {
  const pending = await beginDrag(page, `.library__tree-row:has(${folder(c)})`, `.library__tree-row:has(${folder(a)})`, 0.1);
  await finishDrag(page, pending);
}

async function treeOrder(page) {
  return page.$$eval(
    'nav[aria-label="Collection folders"] > .library__tree > li > .library__tree-row > a',
    rows => rows.map(row => row.getAttribute("href").split("/").at(-1)),
  );
}

function delayWrites(state) {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  state.beforeWrite = () => pending;
  return () => { delete state.beforeWrite; finish(); };
}

async function settled(page) {
  await page.waitForSelector('.library__tree-row[draggable="true"]');
}

async function moveIntoDesert(page) {
  await menu(page, a, "Move to…");
  await page.waitForSelector('[role="dialog"]');
  await page.click('[role="dialog"] input[aria-haspopup="listbox"]');
  await clickText(page, "Desert", '[role="option"]');
  await clickText(page, "Move", '[role="dialog"] button');
  await page.waitForSelector('[role="dialog"]', { hidden: true });
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const { page, state } = await setup(browser);
    state.nodes.push({ _id: c, name: "Desert", parent_id: null, hierarchy_version: 0 });
    state.members.set(c, new Set());
    await page.goto(`${base}/library`, { waitUntil: "networkidle0" });
    await page.waitForSelector(folder(a));
    assert.deepEqual(await treeOrder(page), [c, a]);
    let finish = delayWrites(state);
    await menu(page, a, "Pin to top");
    await page.waitForSelector(`${folder(a)} .library__pin`);
    assert.deepEqual(await treeOrder(page), [a, c]);
    assert.equal(state.nodes.find(node => node._id === a).is_pinned, undefined, 'UI moves before DB write');
    assert.equal(await page.$('.Toastify__toast--success'), null);
    finish();
    await settled(page);
    await menu(page, c, "Pin to top");
    await page.waitForSelector(`${folder(c)} .library__pin`);
    await settled(page);
    assert.deepEqual(await treeOrder(page), [c, a]);
    await reorder(page);
    await page.waitForFunction(() => document.querySelector('.library__tree > li a')?.textContent.trim() === 'Forest');
    await settled(page);
    assert.deepEqual(await treeOrder(page), [a, c]);
    await menu(page, a, "Sort collection alphabetically");
    await page.waitForFunction(() => document.querySelector('.library__tree > li a')?.textContent.trim() === 'Desert');
    await settled(page);
    assert.equal(state.nodes.filter(node => node.is_pinned).length, 2);
    await page.reload({ waitUntil: "networkidle0" });
    assert.deepEqual(await treeOrder(page), [c, a]);
    assert.equal(await page.$$eval('.library__folder-tile .library__pin', pins => pins.length), 2);
    await menu(page, c, "Unpin collection");
    await page.waitForFunction(id => !document.querySelector(`.library__folder-link[href$="/${id}"] .library__pin`), {}, c);
    await settled(page);
    assert.deepEqual(await treeOrder(page), [a, c]);
    await menu(page, a, "Unpin collection");
    await page.waitForFunction(() => document.querySelectorAll('.library__tree .library__pin').length === 0);
    await settled(page);
    assert.deepEqual(await treeOrder(page), [c, a]);
    assert.equal(await page.$$eval('.library__folder-tile .library__pin', pins => pins.length), 0);
    state.failure = "missing";
    finish = delayWrites(state);
    await menu(page, a, "Pin to top");
    await page.waitForSelector(`${folder(a)} .library__pin`);
    assert.deepEqual(await treeOrder(page), [a, c]);
    finish();
    await page.waitForSelector(`${folder(a)} .library__pin`, { hidden: true });
    await page.waitForFunction(() => document.querySelector('.Toastify__toast--error')?.textContent.includes("Restart or update the backend"));
    await settled(page);
    assert.deepEqual(await treeOrder(page), [c, a]);
    state.failure = "rejected";
    finish = delayWrites(state);
    await reorder(page);
    await page.waitForFunction(() => document.querySelector('.library__tree > li a')?.textContent.trim() === 'Forest');
    assert.equal(state.rootMode, "alphabetical", 'manual order previews before DB write');
    finish();
    await page.waitForFunction(() => document.querySelector('.library__tree > li a')?.textContent.trim() === 'Desert');
    await clickText(page, "Reload collection tree");
    await settled(page);
    finish = delayWrites(state);
    await moveIntoDesert(page);
    assert.deepEqual(await treeOrder(page), [c], 'modal closes and subtree moves before DB write');
    assert.equal(state.nodes.find(node => node._id === a).parent_id, null);
    finish();
    await page.waitForFunction(() => document.querySelectorAll('.library__tree > li').length === 2);
    assert.deepEqual(await treeOrder(page), [c, a], 'failed reparent restores previous tree');
    await clickText(page, "Reload collection tree");
    await settled(page);
    state.failure = null;
    finish = delayWrites(state);
    await moveIntoDesert(page);
    assert.deepEqual(await treeOrder(page), [c]);
    finish();
    await settled(page);
    assert.equal(state.nodes.find(node => node._id === a).parent_id, c);
    assert.equal(await page.$('.Toastify__toast--success'), null, 'layout saves stay silent');
    await page.click('.library__root-link[href="/library"]', { button: "right" });
    await page.waitForSelector('[role="menu"]');
    assert.equal(await page.$$eval('[role="menuitem"]', items => items.every(item => item.querySelector('svg'))), true, 'every root menu item has an icon');
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    console.log("Optimistic pin/reorder/reparent, rollback, restart hint, silent saves, multiple pins and reload persistence passed.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
