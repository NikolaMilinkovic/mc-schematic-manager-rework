const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const base = process.env.LIBRARY_PREVIEW_URL || 'http://127.0.0.1:5178';
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/preview-blocks.schem'));
const owner = 'c'.repeat(24), tag = 'b'.repeat(24), folder = 'd'.repeat(24), initial = 'a'.repeat(24);
let checks = 0;
const check = (value, message) => { assert.ok(value, message); checks++; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function click(page, text, scope = '[role="dialog"]') {
  await pause(180);
  for (const button of await page.$$(scope + ' button')) if (await button.evaluate((el, label) => el.textContent.trim() === label && el.getClientRects().length && !el.disabled, text)) { await button.scrollIntoView(); await page.waitForFunction(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === el; }, {}, button); await button.click(); return; }
  throw new Error('Missing enabled button: ' + text);
}
async function fill(page, selector, value) {
  await page.click(selector); await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); if (value) await page.type(selector, value);
}
async function select(page, name) { await page.click('.upload-review__row[title="' + name + '"]'); await page.waitForFunction(() => !document.querySelector('[aria-label="Loading schematic details"]')); }
async function open(page) {
  await page.click('.uploads-control'); await page.waitForSelector('.upload-review'); await pause(100);
}
async function toggleGroup(page, label) {
  return page.evaluate(async label => {
    const list = document.querySelector('#review-group-' + label);
    const group = list.closest('section');
    const before = group.getBoundingClientRect().height, samples = [];
    group.querySelector('button').click();
    await new Promise(resolve => {
      const start = performance.now();
      const sample = () => {
        samples.push(group.getBoundingClientRect().height);
        if (performance.now() - start < 400) requestAnimationFrame(sample);
        else resolve();
      };
      requestAnimationFrame(sample);
    });
    const after = group.getBoundingClientRect().height;
    return { before, after, animated: samples.some(height => height > Math.min(before, after) + 1 && height < Math.max(before, after) - 1), inert: list.inert, hidden: getComputedStyle(list).visibility === 'hidden' };
  }, label);
}
async function setup(browser, { mobile = false, contract = 1 } = {}) {
  const context = await browser.createBrowserContext(), page = await context.newPage(); page.setDefaultTimeout(45000);
  await page.setViewport({ width: mobile ? 390 : 1440, height: mobile ? 844 : 900, isMobile: mobile, hasTouch: mobile });
  const user = { _id: owner, role: 'owner', permissions: { schematic: { get_schematic: true, edit_schematic: true, remove_schematic: true }, collection: { edit_collection: true } } };
  await page.evaluateOnNewDocument(user => {
    localStorage.setItem('activeUser', JSON.stringify(user)); localStorage.setItem('user-store', JSON.stringify({ state: { activeUser: user }, version: 0 })); document.cookie = 'token=review-browser; path=/';
    localStorage.setItem('schematic-layout-mode', 'rows'); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true });
  }, user);
  const state = { records: {}, counts: {}, uploads: [], patches: [], deletes: [], metadata: 0, allowFailures: false, holdPatch: null, loseNext: false, rejectId: null, errors: [] };
  page.on('pageerror', error => state.errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    if (url.origin === new URL(base).origin || ['blob:', 'data:'].includes(url.protocol)) return request.continue();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'Retry-After', 'Content-Type': 'application/json' };
    if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
    const assetId = url.pathname.split('/')[2]; let status = 200, body = {};
    const record = state.records[assetId];
    if (url.pathname === '/schematics/upload-capabilities') body = { max_file_bytes: 10 * 1024 * 1024, review_contract_version: contract };
    else if (url.pathname === '/schematics/generate-metadata') { state.metadata++; if (state.holdMetadata) await state.holdMetadata; body = { name: 'Generated ' + state.metadata, description: 'Stone building.', tag_ids: [tag] }; }
    else if (url.pathname === '/schematics/upload') {
      const post = await request.fetchPostData(), name = /name="schematicFile"; filename="([^"]+)"/.exec(post)?.[1];
      state.counts[name] = (state.counts[name] || 0) + 1; state.uploads.push(name);
      if (name === 'duplicate.schem') { status = 400; body = { code: 'SCHEMATIC_DUPLICATE', message: 'This schematic already exists in this studio.' }; }
      else if (['always.schem', 'failed-two.schem'].includes(name) && !state.allowFailures) { status = 500; body = { message: 'Transient save failure' }; }
      else { status = 201; const id = state.uploads.length.toString(16).padStart(24, '0'); state.records[id] = { _id: id, name: name, description: 'Original', tag_ids: [tag], tags: ['Building'], original_file_name: name, created_at: '', __v: 0, members: [] }; body = { schematic_id: id, tags: ['Building'], tag_ids: [tag] }; }
    } else if (url.pathname.endsWith('/file')) return request.respond({ status: 200, headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: fixture });
    else if (url.pathname.endsWith('/collections')) { status = record ? 200 : 404; body = { currentCollections: record?.members ?? [], schematic_version: record?.__v }; }
    else if (record && request.method() === 'PATCH') {
      const post = await request.fetchPostData(), field = name => new RegExp('name="' + name + '"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--').exec(post)?.[1];
      const edit = { id: assetId, expected: Number(field('expectedVersion')), name: field('schematicName'), description: field('description'), tag_ids: JSON.parse(field('tag_ids')) }; state.patches.push(edit);
      if (state.holdPatch) await state.holdPatch;
      if (state.rejectId === assetId || edit.expected !== record.__v) { status = 409; body = { code: 'SCHEMATIC_EDIT_CONFLICT', message: 'This schematic changed.' }; }
      else {
        record.name = edit.name; record.description = edit.description; record.tag_ids = edit.tag_ids; record.__v++;
        if (field('expectedCollectionIds') !== undefined) {
          const removed = JSON.parse(field('removedCollections')).map(item => item.collection_id);
          record.members = record.members.filter(item => !removed.includes(item.collection_id));
          for (const item of JSON.parse(field('updatedCollections'))) if (!record.members.some(value => value.collection_id === item.collection_id)) record.members.push({ ...item, collection_name: 'Forest' });
          edit.members = [...record.members];
        }
        body = { schematic_id: assetId, name: record.name, description: record.description, tags: record.tags, tag_ids: record.tag_ids, version: record.__v, currentCollections: record.members, warnings: [] };
        if (state.loseNext) { state.loseNext = false; status = 503; body = { code: 'SCHEMATIC_SAVE_UNCERTAIN', message: 'Response lost' }; }
      }
    } else if (record && request.method() === 'DELETE') {
      const guard = JSON.parse(request.postData()); state.deletes.push({ id: assetId, guard });
      if (guard.expectedVersion !== record.__v) { status = 409; body = { code: 'SCHEMATIC_EDIT_CONFLICT' }; }
      else { delete state.records[assetId]; status = 201; body = { outcome: 'committed', succeededIds: [assetId], unknownIds: [], warnings: [] }; }
    } else if (record) body = record;
    else if (url.pathname === '/schematics') body = { schematics: [{ _id: initial, name: 'Existing item', tags: ['Building'], tag_ids: [tag], created_at: '' }, ...Object.values(state.records)], totalCount: Object.keys(state.records).length + 1, page: 1 };
    else if (url.pathname === '/schematics/personal-capabilities') body = { personal_state_version: 1, retrieval_receipts_version: 1 };
    else if (url.pathname === '/tags') body = { tags: [{ _id: tag, name: 'Building', version: 0 }], canManage: true };
    else if (url.pathname === '/collections/tree') body = { studio_id: owner, collections: [{ _id: folder, name: 'Forest', parent_id: null, hierarchy_version: 0 }] };
    else if (url.pathname === '/get-collections-list') body = { collections: [{ collection_id: folder, collection_name: 'Forest' }] };
    else if (url.pathname.startsWith('/schematics/')) { status = 404; body = { message: 'Unavailable' }; }
    try { await request.respond({ status, headers, body: JSON.stringify(body) }); } catch { /* Selection changes abort reads. */ }
  });
  await page.goto(base + '/library'); await page.waitForSelector('.library__workspace');
  return { page, context, state };
}
async function drop(page, names, wait = true) {
  await page.evaluate(({ names, bytes }) => { const transfer = new DataTransfer(); names.forEach(name => transfer.items.add(new File([new Uint8Array(bytes)], name))); document.querySelector('.library__workspace').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer })); }, { names, bytes: [...fixture] });
  await page.waitForSelector('.uploads-control'); if (wait) await page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] }); let diagnostic;
  try {
    const { page, context, state } = await setup(browser); diagnostic = page;
    await drop(page, ['one.schem', 'two.schem', 'always.schem', 'failed-two.schem', 'duplicate.schem']);
    check(state.counts['duplicate.schem'] === 1, 'Confirmed duplicate is never retried');
    check(state.counts['always.schem'] === 2, 'Initial transient failure gets exactly one retry');
    await page.waitForSelector('.upload-completion-toast');
    check(await page.$eval('.upload-completion-toast', el => el.scrollWidth <= el.clientWidth && !el.textContent.includes('0 not confirmed')), 'Completion popup has readable counts without empty statuses');
    await page.screenshot({ path: '/tmp/upload-completion-desktop.png' });
    await open(page); await page.waitForSelector('.upload-review__fields input:not([disabled])');
    check(!await page.$('#upload-progress-panel'), 'Completed navbar control opens review directly');
    check(await page.$eval('.upload-review .tags-input', el => el.textContent.includes('Building') && el.getBoundingClientRect().height > 0), 'Upload-page tag field is immediately visible');
    check(Boolean(await page.$('.upload-review .collections-picker input')), 'Upload-page collection field is immediately visible');
    check(await page.$$eval('.upload-review__group-toggle', buttons => buttons.length === 2 && buttons.every(button => button.getAttribute('aria-expanded') === 'true')), 'Both result groups start expanded');
    check(await page.$eval('.upload-review__toolbar', el => el.children.length === 1 && getComputedStyle(el).display === 'none'), 'Desktop review omits redundant counts and the empty toolbar');
    check(await page.$$eval('.upload-review button', buttons => buttons.every(button => button.textContent.trim() !== 'Dismiss results')), 'Review has no redundant Dismiss results action');
    let motion = await toggleGroup(page, 'uploaded');
    check(motion.after === 28 && motion.inert && motion.hidden, 'Uploaded group collapses and hides its controls from focus');
    check(motion.animated, 'Collapsing a group animates its layout');
    motion = await toggleGroup(page, 'failed');
    check(motion.after === 28 && motion.inert && motion.hidden, 'Failed group collapses independently');
    check(motion.animated, 'The last open group also collapses smoothly');
    motion = await toggleGroup(page, 'uploaded');
    check(motion.after > 28 && !motion.inert && !motion.hidden && motion.animated, 'Opening the first group animates its layout');
    motion = await toggleGroup(page, 'failed');
    check(motion.animated && !motion.inert, 'Opening the other group smoothly repositions both lists');
    await page.click('.upload-review__group-toggle[aria-controls="review-group-uploaded"]'); await pause(70);
    await page.click('.upload-review__group-toggle[aria-controls="review-group-uploaded"]'); await pause(300);
    check(await page.$eval('#review-group-uploaded', el => !el.inert && el.closest('section').getBoundingClientRect().height > 28), 'Rapid toggle reverses cleanly without losing the list');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    motion = await toggleGroup(page, 'uploaded');
    check(!motion.animated && motion.after === 28 && motion.inert, 'Reduced motion collapses immediately without animation');
    await toggleGroup(page, 'uploaded');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    check(await page.$eval('.upload-review__status-label--uploaded', el => { const c = getComputedStyle(el).color.match(/\d+/g).map(Number); return c[1] > c[0]; }), 'Uploaded status is green');
    check(await page.$eval('.upload-review__status-label--failed', el => { const c = getComputedStyle(el).color.match(/\d+/g).map(Number); return c[0] > c[1]; }), 'Failed status is red');
    await page.click('.upload-review .collections-picker input');
    await page.waitForFunction(() => [...document.querySelectorAll('.collections-picker__dropdown [role="option"]')].some(el => el.textContent.trim() === 'Forest' && el.getBoundingClientRect().height > 0));
    await pause(200);
    let picked = false;
    for (const entry of await page.$$('.collections-picker__dropdown [role="option"]')) if (await entry.evaluate(el => { const r = el.getBoundingClientRect(); return el.textContent.trim() === 'Forest' && r.height > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })) { await entry.click(); picked = true; break; }
    assert.ok(picked, 'Visible Forest option can be selected');
    await page.keyboard.press('Escape');
    check(await page.$eval('.upload-review .collections-picker', el => el.textContent.includes('Forest')), 'Shared collection field retains a direct selection');
    console.log('Initial review loaded.');
    await page.screenshot({ path: '/tmp/upload-review-desktop.png' });
    check(await page.$$eval('.upload-review__group', groups => groups.length === 2), 'Review has Uploaded and Failed groups');
    await page.waitForFunction(() => document.querySelector('.upload-review__preview canvas')?.width > 0);
    check(await page.$eval('.upload-review__detail', el => el.scrollHeight <= el.clientHeight + 1), 'Desktop detail fits without scrolling');
    check((await page.$$('.upload-review__preview canvas')).length === 1, 'Only selected review item has a visible renderer');
    await page.setViewport({ width: 1280, height: 720 });
    check(await page.$eval('.upload-review__detail', el => el.scrollHeight <= el.clientHeight + 1), 'Desktop 1280x720 fits without detail scrolling');
    await page.setViewport({ width: 1440, height: 900 });
    await fill(page, '.upload-review__fields input', 'Renamed first'); await fill(page, '.upload-review__fields textarea', '');
    await select(page, 'two.schem'); await page.waitForSelector('.upload-review__fields textarea:not([disabled])'); await fill(page, '.upload-review__fields textarea', 'Second edit');
    check(state.patches.length === 0, 'Selection and typing make no writes');
    await page.click('[aria-label="Close review uploads"]'); await page.waitForSelector('.upload-review', { hidden: true }); await open(page);
    await select(page, 'one.schem'); check(await page.$eval('.upload-review__fields input', el => el.value) === 'Renamed first', 'Draft survives close and reopen');
    await select(page, 'always.schem'); state.allowFailures = true; const metadataBefore = state.metadata; await click(page, 'Retry');
    await page.waitForFunction(() => document.querySelector('.upload-review__filename')?.textContent === 'always.schem' && document.querySelector('.upload-review__fields input:not([disabled])'));
    check(state.metadata === metadataBefore, 'Manual save retry reuses prepared details without paid generation');
    check(await page.$eval('.upload-review__row[title="always.schem"]', el => el.getAttribute('aria-selected')) === 'true', 'Retry success preserves selection across groups');
    await select(page, 'duplicate.schem'); check((await page.$$eval('.upload-review__failed button', buttons => buttons.map(button => button.textContent.trim()))).every(text => !/retry/i.test(text)), 'Duplicate has no manual Retry');
    await select(page, 'two.schem'); check(await page.$eval('.upload-review__delete', el => el.classList.contains('app-button--secondary')), 'Deletion mark uses a normal secondary button'); await click(page, 'Mark for deletion'); check(state.deletes.length === 0, 'Deletion is staged'); await click(page, 'Undo deletion'); await click(page, 'Mark for deletion');
    let release; state.holdPatch = new Promise(resolve => { release = resolve; }); await click(page, 'Finish');
    check(state.deletes.length === 0, 'Finish requests deletion confirmation before mutations'); await click(page, 'Delete and finish');
    await page.waitForFunction(() => document.querySelector('.upload-review__status')?.textContent.includes('Saving changes'));
    await page.waitForFunction(() => document.querySelectorAll('[role="dialog"]').length === 1);
    await pause(100);
    await page.click('[aria-label="Close review uploads"]'); await page.waitForSelector('.upload-review', { hidden: true });
    check(await page.$eval('.uploads-control__label', el => el.textContent.startsWith('Saving review')), 'Navbar exposes headless Finish progress');
    release(); state.holdPatch = null; await page.waitForSelector('.uploads-control', { hidden: true });
    check(!await page.$('.uploads-control'), 'Finish removes the reviewed batch from navbar');
    check(state.patches.length === 1, 'Finish PATCHes dirty record and skips the deleted record'); check(state.deletes.length === 1 && state.deletes[0].guard.expectedVersion === 0, 'Delete carries original version guard');
    check(state.patches[0].expected === 0 && state.patches[0].description === '', 'PATCH carries original version and clears description');
    check(state.patches[0].members?.[0]?.collection_id === folder, 'Finish saves collection edits from the shared upload field');
    await drop(page, ['second-one.schem', 'second-two.schem']); await open(page);
    await page.waitForSelector('.upload-review__fields input:not([disabled])');
    await fill(page, '.upload-review__fields input', 'Recovered first');
    await select(page, 'second-two.schem'); await page.waitForSelector('.upload-review__fields input:not([disabled])'); await fill(page, '.upload-review__fields input', 'Needs conflict recovery');
    state.loseNext = true;
    state.rejectId = Object.values(state.records).find(record => record.original_file_name === 'second-two.schem')._id;
    const before = state.patches.length; await click(page, 'Finish'); await page.waitForFunction(() => document.querySelector('.upload-review__status')?.textContent.includes('need attention'));
    check(state.patches.length === before + 2 && Object.values(state.records).some(record => record.name === 'Recovered first'), 'Lost response reconciles and independent changes continue through partial failure');
    check(Boolean(await page.$('.uploads-control')), 'Failed review saves keep navbar access and drafts');
    await click(page, 'Compare current details'); await page.waitForFunction(() => document.querySelector('.upload-review__recovery')?.textContent.includes('Current:'));
    await click(page, 'Reapply my changes'); state.rejectId = null; await click(page, 'Finish'); await page.waitForSelector('.upload-review', { hidden: true });
    check(state.patches.length === before + 3, 'Second Finish resends only unresolved change');
    check(!await page.$('.uploads-control'), 'Recovered review clears the last navbar entry');
    check(state.errors.length === 0, 'Desktop flow has no runtime errors');
    console.log('Desktop review lifecycle passed.');
    await context.close();
    const mobile = await setup(browser, { mobile: true }); diagnostic = mobile.page;
    await drop(mobile.page, ['mobile-one.schem', 'mobile-two.schem']);
    await mobile.page.waitForFunction(() => { const el = document.querySelector('.upload-completion-toast'); if (!el) return false; const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
    check(await mobile.page.$eval('.upload-completion-toast', el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth; }), 'Completion popup fits mobile width');
    await mobile.page.screenshot({ path: '/tmp/upload-completion-mobile.png' });
    await open(mobile.page); await mobile.page.waitForSelector('.upload-review__fields input:not([disabled])');
    check(await mobile.page.$eval('.upload-review__footer', el => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth; }), 'Mobile footer stays inside viewport');
    await click(mobile.page, 'Items · 2'); await mobile.page.click('.upload-review__row[title="mobile-two.schem"]');
    check(await mobile.page.$eval('.upload-review__filename', el => el.textContent) === 'mobile-two.schem', 'Mobile item selection opens the right item');
    await click(mobile.page, 'Previous'); check(await mobile.page.$eval('.upload-review__filename', el => el.textContent) === 'mobile-one.schem', 'Previous works on mobile');
    await mobile.page.setViewport({ width: 360, height: 640, isMobile: true, hasTouch: true });
    check(await mobile.page.$eval('.upload-review__footer', el => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth; }), 'Small mobile footer remains reachable');
    await mobile.page.screenshot({ path: '/tmp/upload-review-mobile.png' });
    check(mobile.state.errors.length === 0, 'Mobile flow has no runtime errors'); await mobile.context.close();
    const stopped = await setup(browser); diagnostic = stopped.page;
    let resume; stopped.state.holdMetadata = new Promise(resolve => { resume = resolve; });
    await drop(stopped.page, ['active.schem', 'pending.schem', 'pending-two.schem'], false);
    await stopped.page.click('.uploads-control'); await stopped.page.waitForSelector('#upload-progress-panel');
    await stopped.page.waitForFunction(() => document.querySelector('#upload-progress-panel')?.textContent.includes('Generating details'));
    await click(stopped.page, 'Stop after current file', '#upload-progress-panel'); resume();
    await stopped.page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
    check(!await stopped.page.$('#upload-progress-panel'), 'Progress panel disappears once uploads stop');
    await open(stopped.page);
    check(await stopped.page.$$eval('.upload-review__status-label--neutral', elements => elements.length === 2 && elements.every(el => el.textContent === 'Not processed')), 'Not processed statuses keep their neutral styling');
    await click(stopped.page, 'Finish'); await stopped.page.waitForSelector('.uploads-control', { hidden: true });
    check(stopped.state.uploads.length === 1, 'Finishing review acknowledges unprocessed files without starting uploads');
    await stopped.context.close();
    const old = await setup(browser, { contract: 0 }); diagnostic = old.page;
    await drop(old.page, ['old-one.schem', 'old-two.schem']); await open(old.page); await old.page.waitForSelector('.upload-review__fields input:not([disabled])');
    await fill(old.page, '.upload-review__fields input', 'Unsupported edit'); await click(old.page, 'Finish');
    check(old.state.patches.length === 0, 'Old backend cannot receive unguarded review writes');
    check(await old.page.$eval('.upload-review__status', el => el.textContent.includes('backend')), 'Old backend has an actionable reason');
    await old.context.close(); console.log('Passed ' + checks + ' upload review browser checks.');
  } catch(error) { if(diagnostic && !diagnostic.isClosed()) { await diagnostic.screenshot({ path: '/tmp/upload-review-failure.png', fullPage: true }); console.error(await diagnostic.$eval('body', el => el.innerText.slice(-2500)).catch(() => '')); } throw error; }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
