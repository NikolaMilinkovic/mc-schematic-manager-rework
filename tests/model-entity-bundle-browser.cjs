const assert = require('node:assert/strict');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { fixtures, click, base } = require('./model-entities-browser.cjs');
let checks = 0;
const check = (value, message) => { assert.ok(value, message); checks++; };
function seed(data) {
  const content = '{"cached":true}';data.previewContent = content;
  const asset = { _id: 'c'.repeat(24), studio_id: '2'.repeat(24), project_id: null, name: 'Cache Dragon', description: '', kind: 'entity', revision: 1, created_at: '2026-12-14', last_updated: '2026-12-14', planned: false, file_count: 3, folders: [], attachments: ['first.json', 'second.json', 'original.bin'].map((name, i) => ({ _id: String(i+3).repeat(24), filename: name, path: name, size: Buffer.byteLength(content), role: 'other', media_type: i===2 ? 'application/octet-stream' : 'text/plain' })) };
  data.assets.push(asset);return asset;
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const { page, data, errors } = await fixtures(browser), asset = seed(data);
    data.failBundle = true;
    await page.goto(base + '/library/models-entities/' + asset._id);
    await page.waitForFunction(() => document.body.textContent.includes('Bundle transfer failed.'));
    check(data.bundleReads === 1, 'Opening asset starts one bundle request');
    check(await page.$eval('[aria-label="Download file"]', el => el.disabled), 'Download waits for complete cached bytes');
    await click(page, 'second.json');
    check(data.bundleReads === 1, 'Switching selection does not silently retry failed bundle');
    await click(page, 'Retry loading files');await page.waitForSelector('.entity-files__text');
    check(data.bundleReads === 2, 'Explicit retry loads one replacement bundle');
    await click(page, 'first.json');await page.waitForSelector('.entity-files__text');
    await click(page, 'original.bin');await page.waitForFunction(() => document.body.textContent.includes('No inline preview for this file.'));
    await click(page, 'second.json');await page.waitForSelector('.entity-files__text');
    check(data.bundleReads === 2 && data.accessReads === 0 && data.originalReads === 0, 'All file switches use cached bytes, including unsupported originals');
    await page.evaluate(() => {
      window.downloaded = [];window.revoked = [];
      const click = HTMLAnchorElement.prototype.click, revoke = URL.revokeObjectURL;
      HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('blob:')) window.downloaded.push({ url: this.href, name: this.download });else click.call(this); };
      URL.revokeObjectURL = function (url) { window.revoked.push(url);revoke.call(URL,url); };
    });
    await click(page, 'Download file');
    check(await page.evaluate(async () => window.downloaded.length === 1 && window.downloaded[0].name === 'second.json' && await (await fetch(window.downloaded[0].url)).text() === '{"cached":true}'), 'Download uses exact original bytes from memory');
    check(data.bundleReads === 2 && data.accessReads === 0 && data.originalReads === 0, 'Download adds no API or storage requests');
    await page.click('[aria-label="Back to assets"]');await page.waitForSelector('.model-entities__card');
    check(await page.evaluate(async () => { const url = window.downloaded[0].url;if (!window.revoked.includes(url)) return false;try { await fetch(url);return false; } catch { return true; } }), 'Closing asset revokes download URL and releases cached bytes');
    data.previewContent = '{"fresh":true}';asset.revision++;
    asset.attachments.forEach(file => { file.size = Buffer.byteLength(data.previewContent); });
    await click(page, 'Open Cache Dragon');await page.waitForFunction(() => document.querySelector('.entity-files__text')?.textContent.includes('fresh'));
    check(data.bundleReads === 3, 'Reopening loads fresh asset bytes once');
    check(errors.length === 0, 'Cache flow has no browser errors: ' + errors.join(', '));
    await page.close();
    const member = await fixtures(browser);const memberAsset = seed(member.data);
    await member.page.evaluateOnNewDocument(() => {
      const user = JSON.parse(localStorage.getItem('activeUser'));
      user.role = 'studio_user';user.parent_user_id = '9'.repeat(24);
      user.permissions.model_entity = { read: true, create: false, edit: false, delete: false, download: false };
      localStorage.setItem('activeUser', JSON.stringify(user));localStorage.setItem('user-store', JSON.stringify({ state: { activeUser: user }, version: 0 }));
    });
    await member.page.goto(base + '/library/models-entities/' + memberAsset._id);
    await member.page.waitForFunction(() => document.body.textContent.includes('File download permission is required'));
    check(member.data.bundleReads === 0 && !(await member.page.$('[aria-label="Download file"]')), 'Without download permission no file bytes are fetched');
    await member.page.close();
    console.log(`${checks} asset bundle browser checks passed.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error);process.exitCode = 1; });
