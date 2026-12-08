const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { randomBytes } = require('node:crypto');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const base = process.env.PERSONAL_PREVIEW_URL || 'http://127.0.0.1:5178';
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const artifacts = fs.mkdtempSync(join(tmpdir(), 'schematic-personal-browser-'));
const ownerId = '1'.repeat(24), studio = '2'.repeat(24), folder = '3'.repeat(24), tag = '4'.repeat(24);
const ids = ['a', 'b', 'c'].map(value => value.repeat(24));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const errors = [];
let assertions = 0;
function check(condition, message) { assert.ok(condition, message); assertions++; }
async function clickText(page, text, selector = 'button') {
  if (await page.$('[role="dialog"]')) await sleep(300);
  for (const handle of await page.$$(selector)) {
    if (await handle.evaluate((el, text) => el.textContent.trim() === text && el.getClientRects().length && !el.disabled, text)) {
      await handle.click(); return;
    }
  }
  throw new Error(`Missing button: ${text}`);
}
async function setup(browser, { supported = true, mobile = false, reader = false, saved, tracking = false } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: mobile ? 390 : 1440, height: mobile ? 844 : 1000, hasTouch: mobile, isMobile: mobile });
  await page.evaluateOnNewDocument(({ ownerId, studio, reader, saved }) => {
    if (!localStorage.getItem('activeUser')) {
      const user = { _id: ownerId, role: reader ? 'studio_user' : 'owner', parent_user_id: reader ? 'owner' : undefined,
        permissions: { schematic: { get_schematic: !reader, edit_schematic: !reader, remove_schematic: !reader, download_schematic: !reader },
          collection: { add_collection: !reader, edit_collection: !reader, remove_collection: !reader } } };
      localStorage.setItem('activeUser', JSON.stringify(user));
      localStorage.setItem('user-store', JSON.stringify({ state: { activeUser: user }, version: 0 }));
      localStorage.setItem('schematic-layout-mode', 'cards');
      localStorage.setItem('collection-details-layout-mode', 'rows');
      if (saved) localStorage.setItem(`library:last-collection:${encodeURIComponent(`owner:${ownerId}:`)}:${studio}`, JSON.stringify(saved));
      document.cookie = 'token=personal-A; path=/';
    }
    window.__copies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => window.__copies.push(value) } });
  }, { ownerId, studio, reader, saved });
  const state = { supported, puts: [], lists: [], memberships: [], tree: 0, copies: 0,
    hold: null, unknown: false, failMetadata: false, delayLibrary: null, capabilities: 0,
    faweRequests: [], retrievals: [], retrievalStatuses: [], retrievalHold: null, copyHold: null,
    receiptMode: 'valid', commitBeforeFailure: false, unavailableIds: [], metadataReads: 0 };
  const receipts = new Map();
  const records = new Map();
  function metadata(credential, index) {
    const key = `${credential}:${index}`;
    if (!records.has(key)) records.set(key, { is_favorite: credential === 'personal-A' && index === 2,
      favorited_at: index === 2 ? '2026-12-08T00:00:00Z' : null,
      retrieval_count: [3, 9, 1][index], last_retrieved_at: '2026-12-08T00:00:00Z', personal_revision: 1 });
    return records.get(key);
  }
  function items(credential) { return ids.map((_id, index) => ({ _id, name: ['Alpha', 'Beta', 'Gamma'][index], tags: ['Tree'], tag_ids: [tag], created_at: '2026-12-08T00:00:00Z', ...metadata(credential, index) })); }
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,PUT,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'X-Schematic-Retrieval-Receipt', 'Content-Type': 'application/json' };
    if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
    if (!['fetch', 'xhr'].includes(request.resourceType())) return request.continue();
    const url = new URL(request.url()), path = url.pathname, credential = request.headers().authorization;
    let status = 200, body = {};
    if (path === '/schematics/personal-capabilities') {
      state.capabilities++;
      status = state.supported ? 200 : 503;
      body = state.supported ? { personal_state_version: 1, retrieval_receipts_version: 1 } : { message: 'Disabled' };
    } else if (path === '/collections/tree') {
      state.tree++;
      body = { studio_id: studio, collections: [{ _id: folder, name: 'Forest', parent_id: null, hierarchy_version: 0 }], ordering_version: 1, layout_version: 0, root_sort_mode: 'alphabetical' };
    } else if (request.method() === 'PUT' && path.endsWith('/favorite')) {
      const index = ids.indexOf(path.split('/')[2]), input = JSON.parse(request.postData());
      state.puts.push({ credential, id: ids[index], body: input });
      if (state.hold) { const gate = state.hold; state.hold = null; await gate.promise; }
      if (credential !== 'personal-A') { status = 401; body = { message: 'Obsolete session' }; }
      else {
        const value = metadata(credential, index);
        if (value.is_favorite !== input.favorite) { value.is_favorite = input.favorite; value.favorited_at = input.favorite ? new Date().toISOString() : null; value.personal_revision++; }
        body = { schematic_id: ids[index], ...value };
        if (state.unknown) { state.unknown = false; status = 503; body = { code: 'PERSONAL_OUTCOME_UNKNOWN' }; }
      }
    } else if (path === '/schematics/personal-state') {
      state.metadataReads++;
      if (state.failMetadata) status = 503;
      else body = { personalStates: JSON.parse(request.postData()).schematicIds.filter(id => !state.unavailableIds.includes(id)).map(id => ({ schematic_id: id, ...metadata(credential, ids.indexOf(id)) })), unavailableIds: state.unavailableIds };
    } else if (path === '/schematics') {
      const view = url.searchParams.get('view') || 'library'; state.lists.push(view);
      let rows = items(credential);
      rows = rows.filter(row => !state.unavailableIds.includes(row._id));
      if (url.searchParams.has('ids')) rows = rows.filter(row => url.searchParams.get('ids').split(',').includes(row._id));
      if (view === 'favorites') rows = rows.filter(row => row.is_favorite).sort((a, b) => b.favorited_at.localeCompare(a.favorited_at) || a._id.localeCompare(b._id));
      if (view === 'frequently-used') rows.sort((a, b) => b.retrieval_count - a.retrieval_count || a._id.localeCompare(b._id));
      const search = url.searchParams.get('search')?.toLowerCase();
      if (search) rows = rows.filter(row => row.name.toLowerCase().includes(search));
      body = { schematics: rows, totalCount: rows.length, page: 1, pageSize: 100 };
      if (view === 'library' && state.delayLibrary) { const gate = state.delayLibrary; state.delayLibrary = null; await gate.promise; }
    } else if (path.startsWith('/get-collection/')) body = { collection: {
      _id: folder, name: 'Forest', tag_ids: [tag], tags: ['Tree'], image: {}, schematicCount: 3, schematics: items(credential),
    }, totalCount: 3, page: 1, pageSize: 100 };
    else if (path.startsWith('/add-schematics-to-collection/')) {
      const input = JSON.parse(request.postData()); state.memberships.push(input);
      body = { outcome: 'committed', succeededIds: input.addedSchematicIds, failed: [], unknownIds: [], warnings: [], message: 'Added.' };
    }
    else if (path === '/tags') body = { tags: [{ _id: tag, name: 'Tree', version: 0 }], canManage: !reader };
    else if (path === '/get-collections-list') body = { collectionsList: [{ collection_id: folder, collection_name: 'Forest' }] };
    else if (path === '/get-collections') body = { collections: [{ _id: folder, name: 'Forest', tags: ['Tree'], tag_ids: [tag], image: {}, schematicCount: 3 }], totalCount: 1, page: 1, pageSize: 100 };
    else if (path.endsWith('/fawe-string')) {
      state.copies++; state.faweRequests.push({ credential, path });
      headers['Content-Type'] = 'text/plain'; body = '//schematic load test';
      if (tracking && state.receiptMode !== 'missing') {
        const token = state.receiptMode === 'malformed' ? 'invalid' : randomBytes(32).toString('base64url');
        headers['X-Schematic-Retrieval-Receipt'] = token;
        receipts.set(token, { credential, id: path.split('/')[2], consumed: false });
      }
      if (state.copyHold) { const gate = state.copyHold; state.copyHold = null; await gate.promise; }
    }
    else if (path.endsWith('/retrievals')) {
      const input = JSON.parse(request.postData());
      state.retrievals.push({ credential, id: path.split('/')[2], receipt: input.receipt });
      if (state.retrievalHold) { const gate = state.retrievalHold; state.retrievalHold = null; await gate.promise; }
      status = state.retrievalStatuses.shift() || 200;
      const receipt = receipts.get(input.receipt), id = path.split('/')[2];
      if (!receipt || receipt.id !== id || receipt.credential !== credential) status = 404;
      if (status === 200 || status >= 500 && state.commitBeforeFailure) {
        const value = metadata(credential, ids.indexOf(id));
        if (!receipt.consumed) {
          receipt.consumed = true; value.retrieval_count++; value.personal_revision++; value.last_retrieved_at = new Date().toISOString();
        }
        body = { schematic_id: id, ...value };
      } else body = { message: 'Recording rejected' };
    }
    try { await request.respond({ status, headers, body: typeof body === 'string' ? body : JSON.stringify(body) }); }
    catch { /* A scope switch may abort a captured request. */ }
  });
  return { page, context, state, metadata };
}
const star = index => `[data-schematic-favorite="${ids[index]}"]`;
const primary = index => `[data-schematic-id="${ids[index]}"]`;
async function waitStar(page, index, pressed) {
  await page.waitForFunction((id, pressed) => {
    const el = document.querySelector(`[data-schematic-favorite="${id}"]`);
    return el && !el.disabled && el.getAttribute('aria-pressed') === String(pressed);
  }, {}, ids[index], pressed);
}
async function navigate(page, target, mobile = false) {
  if (mobile) { await page.click('[aria-label="Open collections"]'); await sleep(250); }
  const selector = `${mobile ? '[role="dialog"]' : '.library__sidebar'} a[href="${target}"]`;
  await page.waitForSelector(selector); await page.click(selector);
  await page.waitForFunction(target => location.pathname === target, {}, target);
  await page.waitForFunction(() => !document.querySelector('[data-schematic-list]')?.getAttribute('aria-busy') || document.querySelector('[data-schematic-list]')?.getAttribute('aria-busy') === 'false');
  await sleep(250);
}

module.exports = { setup, navigate, clickText, waitStar, star, primary, ids, base, errors };

if (require.main === module) (async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const { page, state, context } = await setup(browser);
    await page.goto(base + '/library', { waitUntil: 'networkidle0' });
    await waitStar(page, 0, false);
    check(state.capabilities === 1, 'Capability discovery coalesces per scope');
    assert.deepEqual(await page.$$eval('.library__system-views a', links => links.map(link => link.textContent)), ['Library', 'Favorites', 'Frequently Used']); assertions++;
    check(await page.$eval(star(0), el => getComputedStyle(el).display !== 'none'), 'Desktop star always visible');
    await page.click(star(0)); await waitStar(page, 0, true);
    check(state.puts.length === 1 && state.copies === 0, 'Star sends one desired-state write without copying');
    assert.deepEqual(state.puts[0].body, { favorite: true }); assertions++;
    check(await page.$eval(primary(0), el => el.getAttribute('aria-pressed') === null), 'Star never selects item');
    const favoriteBox = await (await page.$(star(0))).boundingBox();
    await page.mouse.move(favoriteBox.x + 8, favoriteBox.y + 8); await page.mouse.down(); await sleep(450);
    check(await page.$('.schematic-selection') === null, 'Holding favorite does not start selection');
    await page.mouse.move(favoriteBox.x + 60, favoriteBox.y + 8); await page.mouse.up();
    await page.screenshot({ path: join(artifacts, 'desktop-stars.png') });
    await navigate(page, '/library/collections/' + folder);
    await waitStar(page, 0, true);
    check(await page.$eval(star(0), el => el.closest('.schematic-row') !== null), 'Collection rows share authoritative star state');
    await page.click(star(0)); await waitStar(page, 0, false);
    await navigate(page, '/library/favorites'); await waitStar(page, 2, true);
    check(await page.$('.library__folders') === null, 'Personal view has no root child-folder tiles');
    check(await page.$$eval('.library__header-actions button', buttons => buttons.length === 0), 'Personal view has no collection controls');
    assert.deepEqual(await page.$$eval('.library__system-views [aria-current="page"]', links => links.map(link => link.textContent)), ['Favorites']); assertions++;
    await page.click(star(2));
    await page.waitForFunction(() => !document.querySelector('[data-schematic-id]') && document.querySelector('[data-schematic-list]')?.getAttribute('aria-busy') === 'false');
    await page.waitForFunction(() => document.activeElement?.matches('[data-schematic-list]'));
    check(true, 'Last favorite removes/clamps and repairs focus');
    await navigate(page, '/library/frequently-used'); await waitStar(page, 1, false);
    const order = await page.$$eval('[data-schematic-id]', elements => elements.map(el => el.dataset.schematicId));
    const reads = state.lists.filter(view => view === 'frequently-used').length, trees = state.tree;
    await page.click(star(1)); await waitStar(page, 1, true); await sleep(100);
    assert.deepEqual(await page.$$eval('[data-schematic-id]', elements => elements.map(el => el.dataset.schematicId)), order); assertions++;
    check(state.lists.filter(view => view === 'frequently-used').length === reads && state.tree === trees, 'Favorite patches Frequently Used without rank/tree fetch');
    await page.click('[aria-label="Search collections"]'); await page.type('[aria-label="Search collections"]', 'Forest'); await sleep(500);
    check(await page.$('.library__system-views a[href="/library/favorites"]') !== null, 'System entries survive collection search');
    await page.click('[aria-label="Clear collection search"]');
    await page.goto(base + '/', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => location.pathname === '/library/frequently-used');
    check(true, 'Tagged personal location restores through root entry');
    await waitStar(page, 0, false);
    async function beginDrag() {
      await page.evaluate(id => {
        window.__personalDrag = new DataTransfer();
        window.__personalDragSource = document.querySelector(`[data-schematic-id="${id}"]`);
        window.__personalDragSource.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: window.__personalDrag }));
      }, ids[0]);
      await page.waitForFunction(() => [...document.querySelectorAll('[data-schematic-favorite]')].every(button => button.disabled));
    }
    await beginDrag();
    check(true, 'Workspace drag disables stars');
    await page.evaluate(() => {
      const target = document.querySelector('.library__system-views a[href="/library/favorites"]');
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__personalDrag }));
      window.__personalDragSource.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    });
    check(state.memberships.length === 0, 'System view rejects schematic drops');
    await waitStar(page, 0, false); await beginDrag();
    await page.evaluate(folder => {
      const target = document.querySelector(`.library__sidebar a[href="/library/collections/${folder}"]`);
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__personalDrag }));
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__personalDrag }));
      window.__personalDragSource.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    }, folder);
    for (let attempt = 0; !state.memberships.length && attempt < 50; attempt++) await sleep(50);
    assert.deepEqual(state.memberships, [{ addedSchematicIds: [ids[0]], removedSchematicIds: [] }]); assertions++;
    await navigate(page, '/library'); await waitStar(page, 0, false);
    const held = deferred(); state.hold = held;
    await page.click(star(0));
    await page.waitForFunction(id => document.querySelector(`[data-schematic-favorite="${id}"]`)?.disabled, {}, ids[0]);
    check(await page.$eval(primary(0), el => el.getAttribute('aria-disabled') === 'true' && !el.draggable), 'Pending favorite cannot become selection/drag target');
    const box = await (await page.$(primary(1))).boundingBox();
    await page.mouse.move(box.x + 15, box.y + 15); await page.mouse.down(); await sleep(450); await page.mouse.up();
    await page.waitForSelector('.schematic-selection');
    check(await page.$eval('.schematic-selection', el => el.textContent.includes('Selected: 1')), 'Unrelated selection remains usable');
    check(await page.$$eval('[data-schematic-favorite]', buttons => buttons.every(button => button.disabled)), 'Selection mode blocks all stars');
    held.resolve(); await sleep(200); await clickText(page, 'Clear selection'); await waitStar(page, 0, true);
    await page.click(primary(0), { button: 'right' }); await page.waitForSelector('[role="menuitem"]');
    const beforeMenu = state.puts.length;
    await clickText(page, 'Delete', '[role="menuitem"]');
    await page.waitForSelector('[role="dialog"]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-schematic-favorite]')].every(button => button.disabled));
    check(state.puts.length === beforeMenu, 'Opening menu/confirmation never mutates favorite');
    check(await page.$eval(star(1), button => button.disabled), 'Confirmation blocks unrelated stars');
    await clickText(page, 'Cancel'); await waitStar(page, 0, true);
    state.unknown = true; state.failMetadata = true;
    await page.click(star(0)); await page.waitForFunction(() => document.body.textContent.includes('Favorite save result uncertain'));
    check(await page.$eval(star(0), button => button.disabled), 'Unknown outcome blocks star');
    const puts = state.puts.length;
    await clickText(page, 'Reload personal state'); await sleep(100);
    check(await page.$eval(star(0), button => button.disabled), 'Failed authoritative refresh retains block');
    state.failMetadata = false; await clickText(page, 'Reload personal state'); await waitStar(page, 0, false);
    check(state.puts.length === puts, 'Reconciliation never blindly replays favorite');
    // Credential-only switch: captured old response must not install or clear the new cookie.
    const obsolete = deferred(); state.hold = obsolete;
    await page.click(star(0)); await sleep(50);
    await page.evaluate(() => { document.cookie = 'token=personal-B; path=/'; });
    await navigate(page, '/library/frequently-used'); obsolete.resolve(); await waitStar(page, 0, false);
    check(await page.evaluate(() => document.cookie.includes('personal-B') && location.pathname !== '/login'), 'Old response cannot log out next session');
    check(!await page.evaluate(() => [...document.querySelectorAll('.Toastify__toast')].some(el => el.textContent.includes('Obsolete session'))), 'Old-session feedback suppressed');
    await context.close();

    const mobile = await setup(browser, { mobile: true, reader: true });
    await mobile.page.goto(base + '/library', { waitUntil: 'networkidle0' }); await waitStar(mobile.page, 0, false);
    await mobile.page.$eval(star(0), el => el.scrollIntoView({ block: 'center' }));
    const positions = await mobile.page.$eval('.schematic-card', card => {
      const box = selector => card.querySelector(selector).getBoundingClientRect();
      return { menu: box('.schematic-card__menu-button').x, star: box('.schematic-card__favorite-button').x, preview: box('.schematic-card__demo-button').x,
        menuVisible: getComputedStyle(card.querySelector('.schematic-card__menu-button')).display !== 'none' };
    });
    check(positions.menuVisible && positions.menu < positions.star && positions.star < positions.preview, 'Touch actions ordered menu, star, preview');
    await mobile.page.tap(star(0)); await waitStar(mobile.page, 0, true);
    check(mobile.state.puts.length === 1 && mobile.state.copies === 0, 'Read-only touch user can favorite without copying');
    await mobile.page.screenshot({ path: join(artifacts, 'mobile-stars.png') });
    await mobile.page.evaluate(() => window.scrollTo(0, 0));
    await navigate(mobile.page, '/library/favorites', true); await waitStar(mobile.page, 0, true);
    check(await mobile.page.$eval('.library__breadcrumbs', el => el.textContent.includes('Favorites')), 'Mobile drawer opens personal route');
    await mobile.context.close();

    const mobileOwner = await setup(browser, { mobile: true });
    await mobileOwner.page.goto(base + '/library', { waitUntil: 'networkidle0' });
    await mobileOwner.page.click('[aria-label="Show as rows"]'); await waitStar(mobileOwner.page, 0, false);
    const rowBounds = await mobileOwner.page.$eval('.schematic-row', row => ({
      row: row.getBoundingClientRect().toJSON(),
      actions: [...row.querySelectorAll('.schematic-row__actions button, .schematic-row__actions input')].map(el => el.getBoundingClientRect().toJSON()),
    }));
    check(rowBounds.actions.every(rect => rect.x >= rowBounds.row.x && rect.right <= rowBounds.row.right + 1), 'Mobile row keeps favorite and existing direct actions inside the row');
    await mobileOwner.context.close();

    const unsupported = await setup(browser, { supported: false, saved: { view: 'favorites' } });
    await unsupported.page.goto(base + '/', { waitUntil: 'networkidle0' });
    await unsupported.page.waitForFunction(() => document.body.textContent.includes('Favorites unavailable'));
    check(await unsupported.page.$('[data-schematic-favorite]') === null, 'Unsupported API hides stars');
    check(await unsupported.page.$('.library__system-views a[href="/library/favorites"]') === null, 'Unsupported API hides system entries');
    await navigate(unsupported.page, '/library'); await unsupported.page.waitForSelector('[data-schematic-id]');
    check(true, 'Legacy Library still browses while personal routes show unavailable state');
    await unsupported.context.close();
    assert.deepEqual(errors, []);
    console.log(`${assertions} personal browser checks passed. Artifacts: ${artifacts}`);
  } catch (error) {
    console.error(error);
    for (const page of await browser.pages()) {
      try { await page.screenshot({ path: join(artifacts, `failure-${Date.now()}.png`) }); console.error((await page.evaluate(() => document.body.innerText)).slice(0, 1800)); } catch {}
    }
    console.error(`Artifacts: ${artifacts}`); process.exitCode = 1;
  } finally { await browser.close(); }
})();
