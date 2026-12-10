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
  const state = { description: 'Existing description', failSave: false, missing: false, expired: false, saves: [], fawe: 0, metadata: 0, receipts: 0, uploads: [], failUpload: false };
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
    if (url.pathname === '/schematics/upload') {
      const post = await request.fetchPostData();
      state.uploads.push(post);
      status = state.failUpload ? 500 : 201;
      body = state.failUpload ? { message: 'Upload failed for test' } : { schematic_id: id };
    } else if (url.pathname === '/schematics/personal-capabilities') body = { personal_state_version: 1, retrieval_receipts_version: 1 };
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
    else if (url.pathname === '/get-collections-list') {
      status = state.failOptions ? 500 : 200;
      body = state.failOptions ? { message: 'Options unavailable' } : { collections: [{ collection_id: folder, collection_name: 'Forest' }] };
    }
    else if (url.pathname.endsWith('/collections')) body = { currentCollections: [] };
    else if (url.pathname.endsWith('/fawe-string')) {
      state.fawe++; headers['Content-Type'] = 'text/plain'; headers['X-Schematic-Retrieval-Receipt'] = 'R'.repeat(43); body = '//schematic load fixture';
    } else if (url.pathname.endsWith('/retrievals')) { state.receipts++; body = { schematic_id: id, retrieval_count: state.receipts, personal_revision: state.receipts }; }
    else if (url.pathname === '/auth/login') body = { token: 'mock-links', user };
    try { await request.respond({ status, headers, body: typeof body === 'string' ? body : JSON.stringify(body) }); } catch { /* Route changes abort pending reads. */ }
  });
  return { page, context, state, errors };
}async function drop(page, names, selector = '.library__workspace', type = 'Files') {
  return page.evaluate(({ names, selector, type }) => {
    const transfer = new DataTransfer();
    for (const name of names) transfer.items.add(new File(['fixture'], name));
    if (type !== 'Files') {
      transfer.items.clear();
      transfer.setData(type, 'internal');
    }
    const target = document.querySelector(selector);
    return !target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { names, selector, type });
}
async function closeUpload(page) {
  await page.click('.create-schematic-modal__close-button');
  await page.waitForFunction(() => !document.querySelector('.create-schematic-modal__content'));
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    for (const mobile of [false, true]) {
      const { page, context, state, errors } = await setup(browser, { mobile });
      await page.goto(base + '/library');
      await page.waitForSelector('.schematic-row');
      await page.evaluate(() => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['fixture'], 'tree.schem'));
        document.querySelector('.library__workspace').dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer }));
      });
      await page.waitForSelector('.library__file-drop');
      checks++;
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.library__file-drop'));
      check(await drop(page, ['TREE.SCHEM']), 'Native file drop prevented');
      await page.waitForSelector('.create-schematic-modal__content');
      check((await page.$eval('.create-schematic-modal__content', el => el.textContent)).includes('TREE.SCHEM'), 'Dropped file populates upload');
      check(state.uploads.length === 0, 'Drop requires review before upload');
      check(await page.$$eval('.collections-picker .mantine-Pill-label', els => els.length === 0), 'Library drop has no collection');
      // A drop elsewhere while a dialog is open must not replace its draft.
      await drop(page, ['other.schem']);
      check((await page.$eval('.create-schematic-modal__content', el => el.textContent)).includes('TREE.SCHEM'), 'Active draft survives background drop');
      await closeUpload(page);
      for (const names of [['bad.txt']]) {
        await drop(page, names);
        check(!await page.$('.create-schematic-modal__content'), 'Unsupported single-file drop does not open upload');
      }
      await drop(page, [], '.library__workspace', 'application/x-schematic-selection');
      check(!await page.$('.create-schematic-modal__content'), 'Internal schematic drag is not an upload');
      state.failOptions = mobile;
      await page.goto(base + `/library/collections/${folder}`);
      await page.waitForSelector('.schematic-row');
      // Simulate an actual schematic binary drop on a sidebar folder link.
      await page.evaluate(({ bytes, mobile }) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([new Uint8Array(bytes)], 'tree.schematic'));
        document.querySelector(mobile ? '.library__workspace' : '.library__tree-row').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      }, { bytes: [...bytes], mobile });
      await page.waitForSelector('.create-schematic-modal__content');
      await page.waitForFunction(() => document.querySelector('.collections-picker')?.textContent.includes('Forest'));
      checks++;
      // Removing the preselection must survive edits in the parent form.
      await page.click('.collections-picker .mantine-Pill-remove');
      await page.type('.create-schematic-modal__content input[placeholder="Enter a name..."]', 'Dropped tree');
      check(await page.$$eval('.collections-picker .mantine-Pill-label', els => els.length === 0), 'Collection can be removed without reset');
      await page.click('.collections-picker input');
      await page.waitForFunction(() => [...document.querySelectorAll('[role="option"]')].some(el => el.getClientRects().length));
      for (const option of await page.$$('[role="option"]')) {
        if (await option.evaluate(el => Boolean(el.getClientRects().length))) { await option.click(); break; }
      }
      await page.click('.create-schematic-modal__content input[placeholder="Enter a name..."]');
      await page.click('.create-schematic-modal__content .tags-input input');
      await page.waitForFunction(() => [...document.querySelectorAll('[role="option"]')].some(el => el.getClientRects().length));
      for (const option of await page.$$('[role="option"]')) {
        if (await option.evaluate(el => Boolean(el.getClientRects().length))) { await option.click(); break; }
      }
      await page.click('.create-schematic-modal__content input[placeholder="Enter a name..."]');
      // Supply a real custom image; this also exercises the existing manual fallback.
      await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16;
        canvas.getContext('2d').fillRect(0, 0, 16, 16);
        canvas.toBlob(blob => {
          const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'thumb.png', { type: 'image/png' }));
          const input = document.querySelector('.create-schematic-modal__content input[accept="image/*"]');
          input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });
      await page.waitForFunction(() => document.querySelector('.create-schematic-modal__content')?.textContent.includes('thumb.png'));
      state.failUpload = true;
      await page.click('.create-schematic-modal__submit');
      await page.waitForFunction(() => [...document.querySelectorAll('[role="alert"]')].some(el => el.textContent.includes('Upload failed for test')));
      check((await page.$eval('.create-schematic-modal__content input[placeholder="Enter a name..."]', el => el.value)) === 'Dropped tree', 'Failed upload retains draft');
      state.failUpload = false;
      await page.click('.create-schematic-modal__submit');
      await page.waitForFunction(() => !document.querySelector('.create-schematic-modal__content'));
      const post = state.uploads.at(-1);
      check(post.includes('tree.schematic'), 'Upload sends dropped file');
      check(post.includes(`"collection_id":"${folder}"`), 'Upload sends selected collection');
      check(errors.length === 0, `No page errors: ${errors.join(', ')}`);
      await context.close();
    }
    console.log(`Passed ${checks} global upload-drop browser checks.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
