const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const base = process.env.LIBRARY_PREVIEW_URL || 'http://127.0.0.1:5178';
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const id = 'a'.repeat(24), owner = 'c'.repeat(24), tag = 'b'.repeat(24), folder = 'd'.repeat(24);
const assetPath = `/library/schematics/${id}`;
const bytes = fs.readFileSync(path.join(__dirname, 'fixtures/preview-blocks.schem'));
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }
async function clickText(page, text) {
  for (const button of await page.$$('button')) {
    if (await button.evaluate((el, text) => el.textContent.trim() === text && el.getClientRects().length && !el.disabled, text)) {
      await button.click(); return;
    }
  }
  throw new Error(`Missing button: ${text}`);
}
async function setup(browser, { mobile = false, authenticated = true, canGet = true } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.setViewport({ width: mobile ? 390 : 1440, height: mobile ? 844 : 1000, isMobile: mobile, hasTouch: mobile });
  const user = { _id: owner, role: 'owner', permissions: { schematic: { get_schematic: canGet, edit_schematic: true, download_schematic: true }, collection: { edit_collection: true } } };
  await page.evaluateOnNewDocument(({ user, authenticated }) => {
    if (authenticated && !sessionStorage.getItem("links-test-seeded")) {
      sessionStorage.setItem("links-test-seeded", "true");
      localStorage.setItem('activeUser', JSON.stringify(user));
      localStorage.setItem('user-store', JSON.stringify({ state: { activeUser: user }, version: 0 }));
      document.cookie = 'token=mock-links; path=/';
    }
    localStorage.setItem('schematic-layout-mode', 'rows');
    localStorage.setItem('collection-details-layout-mode', 'rows');
    window.__copies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => window.__copies.push(value) } });
  }, { user, authenticated });
  const state = { description: 'Existing description', failSave: false, missing: false, expired: false, saves: [], fawe: 0, metadata: 0, receipts: 0 };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const item = () => ({ _id: id, name: 'Canvas fixture', tags: ['Test'], tag_ids: [tag], description: state.description });
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    if (url.origin === new URL(base).origin || ['blob:', 'data:'].includes(url.protocol)) return request.continue();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS', 'Access-Control-Expose-Headers': 'X-Schematic-Retrieval-Receipt', 'Content-Type': 'application/json' };
    let status = 200, body = {};
    if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
    if (url.pathname === `/schematics/${id}/file`) return request.respond({ status: 200, headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: bytes });
    if (url.pathname === '/schematics/personal-capabilities') body = { personal_state_version: 1, retrieval_receipts_version: 1 };
    else if (url.pathname === '/schematics') body = { schematics: [item()], totalCount: 1, page: 1 };
    else if (url.pathname === `/schematics/${id}` && request.method() === 'GET') {
      state.metadata++; status = state.expired ? 401 : state.missing ? 404 : 200; body = state.missing || state.expired ? { message: 'Unavailable' } : item();
      state.expired = false;
    } else if (url.pathname === `/schematics/${id}` && request.method() === 'PATCH') {
      const data = await request.fetchPostData();
      const description = /name="description"\r\n\r\n([\s\S]*?)\r\n--/.exec(data)?.[1];
      state.saves.push(description);
      status = state.failSave ? 500 : 200;
      if (!state.failSave) state.description = description;
      body = state.failSave ? { message: 'Save failed for test' } : { schematic_id: id, description, tags: ['Test'], tag_ids: [tag] };
    } else if (url.pathname === '/collections/tree') body = { studio_id: owner, collections: [{ _id: folder, name: 'Forest', parent_id: null, hierarchy_version: 0 }] };
    else if (url.pathname === `/get-collection/${folder}`) body = { collection: { _id: folder, name: 'Forest', tags: [], tag_ids: [], image: {}, schematicCount: 1, schematics: [item()] }, totalCount: 1, totalSchematics: 1 };
    else if (url.pathname === '/tags') body = { tags: [{ _id: tag, name: 'Test', version: 0 }], canManage: true };
    else if (url.pathname === '/get-collections-list') body = { collections: [] };
    else if (url.pathname.endsWith('/collections')) body = { currentCollections: [] };
    else if (url.pathname.endsWith('/fawe-string')) {
      state.fawe++; headers['Content-Type'] = 'text/plain'; headers['X-Schematic-Retrieval-Receipt'] = 'R'.repeat(43); body = '//schematic load fixture';
    } else if (url.pathname.endsWith('/retrievals')) { state.receipts++; body = { schematic_id: id, retrieval_count: state.receipts, personal_revision: state.receipts }; }
    else if (url.pathname === '/auth/login') body = { token: 'mock-links', user };
    try { await request.respond({ status, headers, body: typeof body === 'string' ? body : JSON.stringify(body) }); } catch { /* Route changes abort pending reads. */ }
  });
  return { page, context, state, errors };
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    for (const mobile of [false, true]) {
      const { page, context, state, errors } = await setup(browser, { mobile });
      await page.goto(base + '/library');
      await page.waitForSelector('.schematic-row').catch(async error => { console.error({ url: page.url(), errors, body: await page.$eval('body', el => el.innerText) }); throw error; });
      await page.click('[aria-label="Copy schematic link"]');
      await page.waitForFunction(expected => window.__copies.includes(expected), {}, base + assetPath);
      check(state.fawe === 0 && state.receipts === 0, 'Copy link never retrieves or records usage');
      // Keep a DOM marker to prove opening/back preserves the existing workspace.
      await page.$eval('.schematic-row', el => el.dataset.preserved = 'yes');
      await page.click('[aria-label="Open 3D demo"]');
      await page.waitForSelector('[aria-label="Get schematic"]');
      check(new URL(page.url()).pathname === assetPath, 'Preview has shareable URL');
      await page.click('[aria-label="Get schematic"]');
      await page.waitForFunction(() => window.__copies.includes('//schematic load fixture'));
      await page.waitForFunction(() => document.querySelector('[aria-label="Get schematic"]').textContent === 'Copied!');
      check(Boolean(await page.$('[role="dialog"]')), 'Get schematic keeps preview open');
      await page.waitForFunction(() => document.querySelector('.schematic-renderer-modal__actions'));
      const fits = await page.$eval('.schematic-renderer-modal__actions', el => {
        const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...el.querySelectorAll('button')].every(button => button.getBoundingClientRect().right <= innerWidth);
      });
      check(fits, 'Preview actions fit viewport');
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
      check(await page.$eval('.schematic-row', el => el.dataset.preserved === 'yes'), 'Back preserves workspace DOM');
      await page.goForward();
      await page.waitForSelector('[aria-label="Get schematic"]');
      check(new URL(page.url()).pathname === assetPath, 'Forward reopens asset');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => location.pathname === '/library' && !document.querySelector('[role="dialog"]'));
      await page.goto(base + assetPath);
      await page.waitForSelector('[aria-label="Get schematic"]');
      await page.click('[aria-label="Close preview"]');
      await page.waitForFunction(() => location.pathname === '/library');
      checks++;
      // Edit description, preserve failed draft, save, reopen, clear.
      await page.waitForSelector('.schematic-row');
      await page.click('[aria-label="Edit schematic"]');
      await page.waitForSelector('[role="dialog"] textarea');
      check(await page.$eval('[role="dialog"] textarea', el => el.value === 'Existing description'), 'Editor loads saved description');
      await page.$eval('[role="dialog"] textarea', el => el.focus());
      await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
      await page.keyboard.type('Updated description');
      state.failSave = true;
      await clickText(page, 'Save Changes');
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(el => el.textContent.trim() === 'Save Changes' && !el.disabled));
      check(await page.$eval('[role="dialog"] textarea', el => el.value === 'Updated description'), 'Failed save keeps description draft');
      state.failSave = false;
      await clickText(page, 'Save Changes');
      await page.waitForFunction(() => !document.querySelector('[role="dialog"] textarea')).catch(async error => { console.error({ state, errors, body: await page.$eval('body', el => el.innerText) }); throw error; });
      check(state.description === 'Updated description', 'Description saved');
      await page.click('[aria-label="Edit schematic"]');
      await page.waitForSelector('[role="dialog"] textarea');
      check(await page.$eval('[role="dialog"] textarea', el => el.value === 'Updated description'), 'Reopened editor shows saved description');
      await page.focus('[role="dialog"] textarea');
      await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace');
      await clickText(page, 'Save Changes');
      await page.waitForFunction(() => !document.querySelector('[role="dialog"] textarea'));
      check(state.description === '', 'Empty description clears saved value');
      check(state.receipts === 1, 'Preview retrieval records successful usage once');
      await page.goto(base + `/library/collections/${folder}`);
      await page.waitForSelector('.schematic-row');
      await page.$eval('.schematic-row', el => el.dataset.preserved = 'collection');
      await page.click('[aria-label="Open 3D demo"]');
      await page.waitForSelector('[aria-label="Get schematic"]');
      await page.click('[aria-label="Close preview"]');
      await page.waitForFunction(folder => location.pathname === `/library/collections/${folder}`, {}, folder);
      check(await page.$eval('.schematic-row', el => el.dataset.preserved === 'collection'), 'Closing preview restores existing collection workspace');
      check(errors.length === 0, `No page errors: ${errors.join(', ')}`);
      await context.close();
    }
    const { page, context, state, errors } = await setup(browser, { authenticated: false });
    await page.goto(base + assetPath);
    await page.waitForSelector('input[name="email"]');
    await page.type('input[name="email"]', 'fixture@example.com');
    await page.type('input[name="password"]', 'test-password');
    await page.click('button[type="submit"]');
    await page.waitForSelector('[aria-label="Get schematic"]');
    check(new URL(page.url()).pathname === assetPath, 'Login returns to shared asset');
    state.missing = true;
    await page.reload();
    await page.waitForSelector('[role="dialog"] [role="alert"]');
    check((await page.$eval('[role="dialog"] [role="alert"]', el => el.textContent)).includes('deleted'), 'Unavailable asset has clear error');
    await clickText(page, 'Return to Library');
    await page.waitForFunction(() => location.pathname === '/library');
    await page.goto(base + '/library/schematics/invalid');
    await page.waitForSelector('[role="dialog"] [role="alert"]');
    check((await page.$eval('[role="dialog"] [role="alert"]', el => el.textContent)).includes('invalid'), 'Invalid link handled');
    check(errors.length === 0, `No login/error page errors: ${errors.join(', ')}`);
    await context.close();
    const expired = await setup(browser);
    expired.state.expired = true;
    await expired.page.goto(base + assetPath);
    await expired.page.waitForSelector('input[name="email"]');
    await expired.page.type('input[name="email"]', 'fixture@example.com');
    await expired.page.type('input[name="password"]', 'test-password');
    await expired.page.click('button[type="submit"]');
    await expired.page.waitForSelector('[aria-label="Get schematic"]');
    check(new URL(expired.page.url()).pathname === assetPath, 'Expired-session login returns to shared asset');
    await expired.context.close();
    const restricted = await setup(browser, { canGet: false });
    await restricted.page.goto(base + assetPath);
    await restricted.page.waitForSelector('.schematic-renderer-modal__actions');
    check(!await restricted.page.$('[aria-label="Get schematic"]'), 'Get button respects permission');
    await restricted.context.close();
    console.log(`Passed ${checks} asset-link/preview/description browser checks.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
