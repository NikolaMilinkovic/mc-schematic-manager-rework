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
  await new Promise(resolve => setTimeout(resolve, 250));
  const selector = text === 'Review uploads' && await page.$('#upload-progress-panel') ? '#upload-progress-panel button' : text === 'Review / edit' || text === 'Dismiss results' ? '[role="dialog"] button' : 'button';
  for (const button of await page.$$(selector)) {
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
  const state = { description: 'Existing description', failSave: false, missing: false, expired: false, saves: [], fawe: 0, metadata: 0, receipts: 0, uploads: [], failUpload: false, uploadNames: [], activeUploads: 0, maxActiveUploads: 0, counts: {}, records: {} };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const item = () => ({ __v: 0, _id: id, name: 'Canvas fixture', tags: ['Test'], tag_ids: [tag], description: state.description });
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    if (url.origin === new URL(base).origin || ['blob:', 'data:'].includes(url.protocol)) return request.continue();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS', 'Access-Control-Expose-Headers': 'X-Schematic-Retrieval-Receipt', 'Content-Type': 'application/json' };
    let status = 200, body = {};
    if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
    if (url.pathname === `/schematics/${id}/file`) return request.respond({ status: 200, headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: bytes });
    if (url.pathname === '/schematics/upload-capabilities') body = { max_file_bytes: 10 * 1024 * 1024, review_contract_version: 1 };
    else if (url.pathname === '/schematics/generate-metadata') {
      state.metadata++;
      const images = JSON.parse(request.postData()).images;
      assert.equal(images.length, 3);
      if (state.holdMetadata) await state.holdMetadata;
      if (state.failMetadataRemaining > 0) {
        state.failMetadataRemaining--; status = 503; body = { message: 'Generation failed for test' };
      } else body = { name: 'Generated asset ' + state.metadata, description: 'A test building.', tag_ids: [tag] };
    } else if (url.pathname === '/schematics/upload') {
      const post = await request.fetchPostData();
      const name = /name="schematicFile"; filename="([^"]+)"/.exec(post)?.[1];
      state.uploads.push(post); state.uploadNames.push(name);
      state.activeUploads++; state.maxActiveUploads = Math.max(state.maxActiveUploads, state.activeUploads);
      state.counts[name] = (state.counts[name] || 0) + 1;
      await new Promise(resolve => setTimeout(resolve, 40));
      state.activeUploads--;
      status = name === 'always.schem' || name === 'retry.schem' && state.counts[name] === 1 ? 500 : 201;
      const savedId = state.uploads.length.toString(16).padStart(24, '0');
      body = status === 500 ? { message: 'Simulated upload failure' } : { schematic_id: savedId, tags: ['Test'], tag_ids: [tag] };
      if (status === 201) state.records[savedId] = { ...item(), _id: savedId, name: 'Saved ' + name, original_file_name: name };
    } else if (state.records[url.pathname.split('/').at(-1)] && request.method() === 'GET') {
      body = state.records[url.pathname.split('/').at(-1)];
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
    else if (url.pathname.endsWith('/collections')) body = { currentCollections: [], schematic_version: 0 };
    else if (url.pathname.endsWith('/fawe-string')) {
      state.fawe++; headers['Content-Type'] = 'text/plain'; headers['X-Schematic-Retrieval-Receipt'] = 'R'.repeat(43); body = '//schematic load fixture';
    } else if (url.pathname.endsWith('/retrievals')) { state.receipts++; body = { schematic_id: id, retrieval_count: state.receipts, personal_revision: state.receipts }; }
    else if (url.pathname === '/auth/login') body = { token: 'mock-links', user };
    try { await request.respond({ status, headers, body: typeof body === 'string' ? body : JSON.stringify(body) }); } catch { /* Route changes abort pending reads. */ }
  });
  return { page, context, state, errors };
}
async function chooseFiles(page, names) {
  await page.evaluate(({ names, bytes }) => {
    const transfer = new DataTransfer();
    names.forEach(name => transfer.items.add(new File([new Uint8Array(bytes)], name)));
    document.querySelector('.library__workspace').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { names, bytes: [...bytes] });
}
async function finished(page) {
  await page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  let diagnosticPage;
  try {
    const { page, context, state, errors } = await setup(browser);
    diagnosticPage = page;
    page.setDefaultTimeout(45000);
    let release;
    state.holdMetadata = new Promise(resolve => { release = resolve; });
    await page.goto(base + `/library/collections/${folder}`);
    await page.waitForSelector('.schematic-row');
    await chooseFiles(page, ['retry.schem', 'always.schem', 'good.schem']);
    await page.waitForSelector('.uploads-control');
    check(!await page.$('[role="dialog"]'), 'Enqueue never auto-opens a blocking window');
    await page.waitForFunction(() => document.querySelector('.upload-queue-worker canvas')?.width > 0);
    check(await page.$eval('.upload-queue-worker', el => { const r = el.getBoundingClientRect(); return r.right < 0 && el.clientWidth === 512 && getComputedStyle(el).visibility === 'hidden'; }), 'Real renderer has measurable dimensions but is invisible');
    await page.click('.uploads-control');
    await page.waitForSelector('#upload-progress-panel');
    check(!await page.$('[role="dialog"]'), 'Progress is nonmodal and does not trigger dialog locks');
    await page.click('[aria-label="Close upload progress"]');
    await clickText(page, 'Upload');
    await page.waitForSelector('.upload-schematic');
    check(Boolean(await page.$('.uploads-control')), 'Progress persists across route navigation');
    await clickText(page, 'Library');
    await page.waitForSelector('.library__workspace');
    await page.click('.library__crumb[href="/library"]');
    await page.waitForFunction(() => location.pathname === '/library' && document.querySelector('.library__breadcrumbs [aria-current="page"]')?.textContent.trim() === 'Library');
    await page.waitForSelector('.browse-schematics__upload-button');
    await chooseFiles(page, ['extra-one.schem', 'extra-two.schem']);
    check(!await page.$('[role="dialog"]'), 'Additional batch queues without opening UI');
    await page.click('.uploads-control');
    await page.waitForSelector('#upload-progress-panel');
    check((await page.$eval('#upload-progress-panel', el => el.textContent)).includes('Stop after current file'), 'Panel exposes explicit cancellation');
    await page.click('.schematic-row__primary');
    await page.waitForFunction(() => window.__copies.includes('//schematic load fixture'));
    checks++;
    release();
    await finished(page);
    check(state.maxActiveUploads === 1, 'All batches share one upload worker');
    assert.deepEqual(state.uploadNames, ['retry.schem', 'retry.schem', 'always.schem', 'always.schem', 'good.schem', 'extra-one.schem', 'extra-two.schem']); checks++;
    check(state.metadata === 5, 'Retry saves reuse AI details');
    check(state.uploads.slice(0, 5).every(post => post.includes(`"collection_id":"${folder}"`)), 'Original collection survives navigation');
    check(state.uploads.slice(5).every(post => /name="collectionsList"\r\n\r\n\[\]/.test(post)), 'Later root batch keeps its own destination');
    check(!await page.$('[role="dialog"]'), 'Completion never auto-opens review');
    // Expire toasts; results must still be available from the navbar.
    await page.$$eval('.Toastify__close-button', buttons => buttons.forEach(button => button.click()));
    await page.click('.uploads-control');
    await page.waitForSelector('.upload-review');
    await page.waitForSelector('[role="dialog"]');
    check((await page.$eval('[role="dialog"]', el => el.textContent)).includes('2 uploaded · 1 failed'), 'First batch retains successful and failed results');
    await page.waitForSelector('[role="dialog"] textarea');
    check(Boolean(await page.$('input[value="Saved retry.schem"]')), 'Review pane opens authoritative saved record');
    await page.click('[aria-label="Close review uploads"]');
    await page.click('.uploads-control');
    await page.waitForSelector('.upload-review');
    await page.waitForSelector('[role="dialog"]');
    checks++;
    await clickText(page, 'Dismiss results');
    check(Boolean(await page.$('.uploads-control')), 'Dismissing one batch retains the other');
    check(errors.length === 0, `No runtime errors: ${errors.join(', ')}`);
    await context.close();

    const mobile = await setup(browser, { mobile: true });
    mobile.page.setDefaultTimeout(120000);
    await mobile.page.goto(base + '/library');
    await mobile.page.waitForSelector('.schematic-row');
    await chooseFiles(mobile.page, ['mobile-one.schem', 'mobile-two.schem']);
    await mobile.page.waitForSelector('.uploads-control');
    check(await mobile.page.$eval('.uploads-control', el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; }), 'Mobile control visible outside hamburger');
    await mobile.page.click('.uploads-control');
    await mobile.page.waitForSelector('#upload-progress-panel');
    check(await mobile.page.$eval('#upload-progress-panel', el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'Mobile panel fits viewport');
    await mobile.page.keyboard.press('Escape');
    await finished(mobile.page);
    check(mobile.state.uploads.length === 2, 'Escape closes only presentation; processing continues');
    check(mobile.errors.length === 0, `No mobile runtime errors: ${mobile.errors.join(', ')}`);
    await mobile.context.close();
    const limits = await setup(browser);
    limits.page.setDefaultTimeout(120000);
    await limits.page.goto(base + '/library');
    await limits.page.waitForSelector('.schematic-row');
    await limits.page.evaluate(bytes => {
      window.oversizeReads = 0;
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () { if (this.name === 'oversized.schem') window.oversizeReads++; return read.call(this); };
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(11 * 1024 * 1024)], 'oversized.schem'));
      transfer.items.add(new File([new Uint8Array(bytes)], 'valid.schem'));
      document.querySelector('.library__workspace').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, [...bytes]);
    await limits.page.waitForSelector('.uploads-control');
    await finished(limits.page);
    check(await limits.page.evaluate(() => window.oversizeReads === 0), 'Oversized file is rejected before any read/render');
    assert.deepEqual(limits.state.uploadNames, ['valid.schem']); checks++;
    check(limits.state.metadata === 1, 'Preflight failures make no AI calls and later files continue');
    await limits.context.close();
    console.log(`Passed ${checks} background upload browser checks.`);
  } catch (error) {
    if (diagnosticPage && !diagnosticPage.isClosed()) console.error(await diagnosticPage.evaluate(async () => ({ body: document.body.innerText,
      jobs: (await import('/src/store/upload_queue_store.ts')).useUploadQueueStore.getState().jobs.map(({ filename, status, stage, attempt }) => ({ filename, status, stage, attempt })) })));
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
