const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { setup, navigate, clickText, waitStar, primary, ids, base, errors } = require('./schematic-personal-browser.cjs');
const artifacts = fs.mkdtempSync(join(tmpdir(), 'schematic-retrievals-browser-'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
let assertions = 0;
const check = (condition, message) => { assert.ok(condition, message); assertions++; };
const wait = async predicate => {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await sleep(50); }
  throw new Error('Timed out waiting for mocked request');
};
const warnings = page => page.$$eval('.Toastify__toast--warning', elements => elements.map(el => el.textContent));
async function deferClipboard(page) {
  await page.evaluate(() => {
    window.__clipboardStarted = false;
    navigator.clipboard.writeText = async value => {
      window.__clipboardStarted = true;
      await new Promise(resolve => { window.__completeClipboard = resolve; });
      window.__copies.push(value);
    };
  });
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const cards = await setup(browser, { tracking: true });
    const { page, state } = cards;
    await page.goto(base + '/library/frequently-used', { waitUntil: 'networkidle0' }); await waitStar(page, 0, false);
    const order = await page.$$eval('[data-schematic-id]', elements => elements.map(el => el.dataset.schematicId));
    const treeBefore = state.tree, listsBefore = state.lists.length;
    await page.click(primary(0)); await wait(() => state.retrievals.length === 1);
    await page.click(primary(0)); await wait(() => state.retrievals.length === 2);
    check(state.faweRequests.length === 2 && state.retrievals[0].receipt !== state.retrievals[1].receipt, 'Repeated deliberate copies fetch fresh receipts');
    check(await page.evaluate(() => window.__copies.length) === 2 && cards.metadata('personal-A', 0).retrieval_count === 5, 'Two successful clipboard writes record twice');
    check(state.retrievals.every(value => value.credential === 'personal-A'), 'Recording keeps captured credential');
    state.commitBeforeFailure = true; state.retrievalStatuses = [503, 200];
    await page.click(primary(0)); await wait(() => state.retrievals.length === 4); await sleep(100);
    check(state.retrievals[2].receipt === state.retrievals[3].receipt && cards.metadata('personal-A', 0).retrieval_count === 6, 'Lost commit response retries same receipt and increments once');
    assert.deepEqual(await page.$$eval('[data-schematic-id]', elements => elements.map(el => el.dataset.schematicId)), order); assertions++;
    check(state.tree === treeBefore && state.lists.length === listsBefore, 'Recording never refreshes tree/list or reranks current page');
    const held = deferred(); state.retrievalHold = held;
    await page.click(primary(1)); await wait(() => state.retrievals.length === 5);
    check(await page.$('.schematic-copy-success') !== null, 'Card shows copy success while acknowledgment waits');
    held.resolve(); await sleep(100);
    await deferClipboard(page); const beforeRoute = state.retrievals.length;
    await page.click(primary(0)); await page.waitForFunction(() => window.__clipboardStarted);
    await navigate(page, '/library/favorites'); await page.evaluate(() => window.__completeClipboard());
    await wait(() => state.retrievals.length === beforeRoute + 1);
    check(true, 'Completed clipboard write records after card unmount/navigation');
    await cards.context.close();

    const rows = await setup(browser, { tracking: true });
    await rows.page.goto(base + '/library', { waitUntil: 'networkidle0' });
    await rows.page.click('[aria-label="Show as rows"]'); await waitStar(rows.page, 0, false);
    const rowHeld = deferred(); rows.state.retrievalHold = rowHeld;
    await rows.page.click(primary(0)); await wait(() => rows.state.retrievals.length === 1);
    await rows.page.waitForFunction(id => document.querySelector(`[data-schematic-id="${id}"]`)?.getAttribute('aria-disabled') === 'false', {}, ids[0]);
    check(true, 'Row releases busy state before acknowledgment completes');
    rowHeld.resolve(); await sleep(100);
    await deferClipboard(rows.page); await rows.page.click(primary(0));
    await rows.page.waitForFunction(() => window.__clipboardStarted);
    await rows.page.click('.schematic-row:nth-child(2) .schematic-row__checkbox input');
    await rows.page.waitForSelector('.schematic-selection');
    await rows.page.evaluate(() => window.__completeClipboard());
    await wait(() => rows.state.retrievals.length === 2);
    check(await rows.page.$eval('.schematic-selection', el => el.textContent.includes('Selected: 1')), 'Selection change during row clipboard promise still records and preserves selection');
    await rows.context.close();

    const canceled = await setup(browser, { tracking: true });
    await canceled.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(canceled.page, 0, false);
    const getHeld = deferred(); canceled.state.copyHold = getHeld;
    await canceled.page.click(primary(0)); await wait(() => canceled.state.copies === 1);
    await navigate(canceled.page, '/library/favorites'); getHeld.resolve(); await sleep(200);
    check(canceled.state.retrievals.length === 0 && await canceled.page.evaluate(() => window.__copies.length) === 0, 'Canceled pre-copy retrieval never acknowledges');
    await canceled.context.close();

    const failed = await setup(browser, { tracking: true });
    await failed.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(failed.page, 0, false);
    await failed.page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('clipboard denied'); }; });
    await failed.page.click(primary(0)); await sleep(200);
    check(failed.state.retrievals.length === 0 && await failed.page.$('.Toastify__toast--error') !== null, 'Clipboard rejection never records');
    await failed.context.close();

    const missing = await setup(browser, { tracking: true }); missing.state.receiptMode = 'missing';
    await missing.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(missing.page, 0, false);
    await missing.page.click(primary(0)); await sleep(100); await missing.page.click(primary(1)); await sleep(200);
    check(missing.state.retrievals.length === 0 && await missing.page.evaluate(() => window.__copies.length) === 2, 'Missing receipt preserves successful copies without invented acknowledgment');
    assert.deepEqual(await warnings(missing.page), ['Copied. Usage could not be recorded.']); assertions++;
    await missing.context.close();

    const rejected = await setup(browser, { tracking: true }); rejected.state.retrievalStatuses = [401];
    await rejected.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(rejected.page, 0, false);
    await rejected.page.click(primary(0)); await wait(() => rejected.state.retrievals.length === 1); await sleep(650);
    check(rejected.state.retrievals.length === 1 && await rejected.page.evaluate(() => document.cookie.includes('personal-A') && location.pathname === '/library'), 'Recording 401 neither retries nor logs out');
    assert.deepEqual(await warnings(rejected.page), ['Copied. Usage could not be recorded.']); assertions++;
    await rejected.context.close();

    const exhausted = await setup(browser, { tracking: true }); exhausted.state.retrievalStatuses = [503, 503];
    await exhausted.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(exhausted.page, 0, false);
    await exhausted.page.click(primary(0)); await wait(() => exhausted.state.retrievals.length === 2);
    await exhausted.page.waitForFunction(() => [...document.querySelectorAll('.Toastify__toast--warning')].some(el => el.textContent === 'Copied. Usage recording could not be confirmed.'));
    check(await exhausted.page.evaluate(() => window.__copies.length) === 1 && await exhausted.page.$('.Toastify__toast--success') !== null, 'Exhausted retries preserve copy and report uncertain recording separately');
    await exhausted.context.close();

    const changed = await setup(browser, { tracking: true }); const oldHeld = deferred();
    changed.state.retrievalHold = oldHeld; changed.state.retrievalStatuses = [401];
    await changed.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(changed.page, 0, false);
    await changed.page.click(primary(0)); await wait(() => changed.state.retrievals.length === 1);
    await changed.page.evaluate(() => { document.cookie = 'token=personal-B; path=/'; });
    await navigate(changed.page, '/library/frequently-used'); oldHeld.resolve(); await sleep(700);
    check(await changed.page.evaluate(() => document.cookie.includes('personal-B') && location.pathname !== '/login'), 'Delayed old-account recording 401 cannot clear new auth');
    check(changed.state.retrievals.length === 1 && (await warnings(changed.page)).length === 0, 'Old-session recording emits no warning or retry');
    await changed.context.close();

    const reloaded = await setup(browser, { tracking: true }); reloaded.state.retrievalStatuses = [503, 503];
    await reloaded.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(reloaded.page, 0, false);
    await reloaded.page.click(primary(0)); await wait(() => reloaded.state.retrievals.length === 1);
    await reloaded.page.reload({ waitUntil: 'networkidle0' }); await waitStar(reloaded.page, 0, false); await sleep(600);
    check(reloaded.state.retrievals.length === 1, 'Page reload drops in-memory retry without a durable replay queue');
    await reloaded.context.close();

    const mobile = await setup(browser, { tracking: true, mobile: true });
    await mobile.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(mobile.page, 0, false);
    await mobile.page.tap(primary(0)); await wait(() => mobile.state.retrievals.length === 1);
    check(await mobile.page.evaluate(() => window.__copies.length) === 1, 'Touch copy records after successful clipboard completion');
    await mobile.page.screenshot({ path: join(artifacts, 'mobile-recorded-copy.png') });
    await mobile.context.close();

    const legacy = await setup(browser, { supported: false });
    await legacy.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await legacy.page.waitForSelector(primary(0));
    await legacy.page.click(primary(0)); await sleep(200);
    check(await legacy.page.evaluate(() => window.__copies.length) === 1 && legacy.state.retrievals.length === 0 && (await warnings(legacy.page)).length === 0, 'Older API keeps normal copy without personal warnings');
    await legacy.context.close();
    assert.deepEqual(errors, []);
    console.log(`${assertions} retrieval browser checks passed. Artifacts: ${artifacts}`);
  } catch (error) {
    console.error(error);
    for (const context of browser.browserContexts()) for (const page of await context.pages()) {
      try { await page.screenshot({ path: join(artifacts, `failure-${Date.now()}.png`) }); console.error((await page.evaluate(() => document.body.innerText)).slice(0, 1600)); } catch {}
    }
    console.error(`Artifacts: ${artifacts}`); process.exitCode = 1;
  } finally { await browser.close(); }
})();
