const assert = require('node:assert/strict');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { setup, base, a, b, all, errors } = require('./schematic-selection-browser.cjs');
const { beginDrag, finishDrag } = require('./schematic-drag-browser.cjs');
const card = id => `.schematic-card__primary[data-schematic-id="${id}"]`;

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const { page, state } = await setup(browser);
    await page.goto(`${base}/library/collections/${a}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(`.library__folder-link[href$="/${a}"]`);
    await page.click('button[aria-label="Expand all collections"]');
    await page.waitForSelector(`.library__folder-link[href$="/${b}"]`);
    for (const [index, failure] of [[0, null], [1, 'rejected'], [2, 'network']]) {
      const id = all[index]._id;
      await page.waitForSelector(`${card(id)}[draggable="true"]`);
      let release;
      const waiting = new Promise(resolve => { release = resolve; });
      state.failure = failure;
      state.beforeWrite = () => waiting;
      const drag = await beginDrag(page, `.library__folder-link[href$="/${b}"]`, card(id));
      await finishDrag(page, drag);
      await page.waitForSelector(card(id), { hidden: true });
      assert.ok(state.members.get(a).has(id), 'source row disappears before DB changes');
      assert.equal(await page.$('.Toastify__toast--success'), null);
      delete state.beforeWrite;
      release();
      if (failure) {
        await page.waitForSelector(card(id));
        await page.waitForSelector('.Toastify__toast--error');
        assert.ok(state.members.get(a).has(id));
      } else {
        await page.waitForSelector('.schematic-card__primary[draggable="true"]');
        assert.ok(!state.members.get(a).has(id));
        assert.ok(state.members.get(b).has(id));
      }
    }
    assert.equal(await page.$('.Toastify__toast--success'), null);
    assert.deepEqual(errors, []);
    console.log('Delayed schematic move: instant removal, silent success, rejection/network rollback passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
