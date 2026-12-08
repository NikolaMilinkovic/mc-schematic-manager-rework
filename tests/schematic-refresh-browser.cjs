const assert = require('node:assert/strict');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { setup, navigate, waitStar, primary, ids, base, errors } = require('./schematic-personal-browser.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const { page, context, state, metadata } = await setup(browser, { tracking: true });
    await page.goto(base + '/library/frequently-used', { waitUntil: 'networkidle0' }); await waitStar(page, 0, false);
    const order = () => page.$$eval('[data-schematic-id]', rows => rows.map(row => row.dataset.schematicId));
    const initial = await order(), lists = state.lists.length, tree = state.tree;
    Object.assign(metadata('personal-A', 0), { is_favorite: true, favorited_at: '2026-12-08T00:00:00Z', personal_revision: 5, retrieval_count: 99 });
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
    await waitStar(page, 0, true);
    assert.equal(state.metadataReads, 1); assert.equal(state.lists.length, lists);
    assert.deepEqual(await order(), initial);
    await page.evaluate(async () => { const { refreshSchematicWorkspace } = await import('/src/lib/schematicBulkActions.ts'); await refreshSchematicWorkspace(); });
    assert.deepEqual(await order(), initial);
    assert.equal(state.tree, tree + 2); // One focus-tree cycle and one write cycle.
    await page.evaluate(async () => { const { refreshSchematicWorkspace } = await import('/src/lib/schematicBulkActions.ts'); await refreshSchematicWorkspace(undefined, 'edit'); });
    assert.equal(state.tree, tree + 2);
    assert.deepEqual(await order(), initial);
    await navigate(page, '/library/favorites');
    const favoriteReads = state.lists.length;
    Object.assign(metadata('personal-A', 2), { is_favorite: false, personal_revision: 7 });
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
    await page.waitForFunction(id => !document.querySelector(`[data-schematic-id="${id}"]`), {}, ids[2]);
    assert.equal(state.lists.length, favoriteReads + 1);
    await navigate(page, '/library/frequently-used');
    assert.equal((await order())[0], ids[0]); // Intentional navigation installs live rank.
    state.unavailableIds = [ids[0]];
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(id => !document.querySelector(`[data-schematic-id="${id}"]`), {}, ids[0]);
    assert.equal((await order()).length, 2);
    await page.click(primary(1)); await sleep(150);
    assert.equal(state.retrievals.length, 1);
    await context.close(); assert.deepEqual(errors, []);
    console.log('Refresh browser checks passed: coalesced focus, stable ranks, bounded writes, live navigation, unavailable pruning and copy.');
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { await browser.close(); }
})();
