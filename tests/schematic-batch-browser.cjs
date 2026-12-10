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
  const state = { description: 'Existing description', failSave: false, missing: false, expired: false, saves: [], fawe: 0, metadata: 0, receipts: 0, uploads: [], failUpload: false, metadata: 0, uploadNames: [], activeUploads: 0, maxActiveUploads: 0, counts: {}, records: {} };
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
async function chooseFiles(page, names, selector = '.library__workspace') {
  await page.evaluate(({ names, bytes, selector }) => {
    const transfer = new DataTransfer();
    names.forEach(name => transfer.items.add(new File([new Uint8Array(bytes)], name)));
    document.querySelector(selector).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { names, bytes: [...bytes], selector });
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const { page, context, state, errors } = await setup(browser);
    page.setDefaultTimeout(120000);
    await page.goto(base + `/library/collections/${folder}`);
    await page.waitForSelector('.schematic-row');
    await chooseFiles(page, ['retry.schem', 'always.schem', 'good.schem', 'bad.txt']);
    await page.waitForSelector('.uploads-control');
    check(!await page.$('[role="dialog"]'), 'Batch processing is nonblocking');
    await page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
    check(state.maxActiveUploads === 1, 'Upload requests run sequentially');
    assert.deepEqual(state.uploadNames, ['retry.schem', 'retry.schem', 'always.schem', 'always.schem', 'good.schem']); checks++;
    check(state.counts['retry.schem'] === 2, 'Transient upload failure retried once');
    check(state.counts['always.schem'] === 2, 'Permanent upload failure tried exactly twice');
    check(state.counts['good.schem'] === 1, 'Later valid file uploads after earlier failures');
    check(state.metadata === 3, 'Save retries reuse generated details; unsupported files never reach AI');
    check(state.uploads.every(post => post.includes(`"collection_id":"${folder}"`)), 'Collection assignment sent for every file');
    await page.click('.uploads-control');
    await page.waitForSelector('.upload-review');
    check((await page.$eval('[role="dialog"]', el => el.textContent)).includes('2 uploaded · 2 failed'), 'Completion reports partial success');
    check((await page.$eval('[role="dialog"]', el => el.textContent)).includes('always.schem'), 'Failed filenames retained in report');
    await page.waitForSelector('[role="dialog"] textarea');
    check(Boolean(await page.$('input[value="Saved retry.schem"]')), 'Uploaded asset opens authoritative details in the review pane');
    await page.click('[aria-label="Close review uploads"]');
    check(errors.length === 0, `No page errors: ${errors.join(', ')}`);
    await context.close();

    // Upload-page multi-selection must use the same queue.
    const second = await setup(browser, { mobile: true });
    second.page.setDefaultTimeout(120000);
    await second.page.goto(base + '/upload-schematic');
    await second.page.waitForSelector('.file-input input[multiple]');
    await second.page.evaluate(bytes => {
      const transfer = new DataTransfer();
      for (const name of ['page-one.schem', 'page-two.schem']) transfer.items.add(new File([new Uint8Array(bytes)], name));
      const input = document.querySelector('.file-input input'); input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, [...bytes]);
    await second.page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
    check(second.state.uploads.length === 2, 'Mobile file multi-selection uploads all files');
    check(second.state.uploads.every(post => /name="collectionsList"\r\n\r\n\[\]/.test(post)), 'Upload-page batch has no implicit collection');
    check(second.errors.length === 0, `No mobile page errors: ${second.errors.join(', ')}`);
    await second.context.close();
    const generationFailure = await setup(browser);
    generationFailure.page.setDefaultTimeout(120000);
    generationFailure.state.failMetadataRemaining = 2;
    await generationFailure.page.goto(base + '/library');
    await generationFailure.page.waitForSelector('.schematic-row');
    await chooseFiles(generationFailure.page, ['metadata-fail.schem', 'after-failure.schem']);
    await generationFailure.page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
    check(generationFailure.state.metadata === 3, 'AI failure retried once, then later files continue');
    assert.deepEqual(generationFailure.state.uploadNames, ['after-failure.schem']); checks++;
    await generationFailure.page.click('.uploads-control');
    await generationFailure.page.waitForSelector('.upload-review');
    check((await generationFailure.page.$eval('[role="dialog"]', el => el.textContent)).includes('1 uploaded · 1 failed'), 'AI failure appears in final summary');
    await generationFailure.context.close();

    const canceled = await setup(browser);
    canceled.page.setDefaultTimeout(120000);
    let releaseMetadata;
    canceled.state.holdMetadata = new Promise(resolve => { releaseMetadata = resolve; });
    await canceled.page.goto(base + '/library');
    await canceled.page.waitForSelector('.schematic-row');
    await chooseFiles(canceled.page, ['first.schem', 'remaining.schem', 'remaining-two.schem']);
    await canceled.page.waitForSelector('.uploads-control');
    await canceled.page.click('.uploads-control');
    await canceled.page.waitForFunction(() => document.body.textContent.includes('Generating details'));
    await clickText(canceled.page, 'Stop after current file');
    releaseMetadata();
    await canceled.page.waitForFunction(() => document.querySelector('.uploads-control__label')?.textContent === 'Review uploads');
    check(canceled.state.uploads.length === 1, 'Cancel finishes current file but starts no remaining files');
    await clickText(canceled.page, 'Review uploads');
    check((await canceled.page.$eval('[role="dialog"]', el => el.textContent)).includes('1 uploaded · 0 failed · 2 not processed'), 'Cancellation preserves completed upload and reports unprocessed files');
    await canceled.context.close();
    console.log(`Passed ${checks} batch upload browser checks.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
