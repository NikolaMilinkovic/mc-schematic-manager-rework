const assert = require('node:assert/strict');
const fs = require('node:fs');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { fixtures, click, dialogClosed, base } = require('./model-entities-browser.cjs');
let checks = 0;
const check = (value, message) => { assert.ok(value, message); checks++; };
async function menuClick(page, label) {
  const item = await page.waitForFunction(label => [...document.querySelectorAll('[role=menuitem]')].find(el => el.textContent.trim() === label && el.getClientRects().length), {}, label);
  await item.asElement().click();
}
async function folderMenu(page, path) {
  await page.click(`[aria-label="Folder ${path}"]`, { button: 'right' });
  await page.waitForSelector('[role=menu]');
}
async function field(page, value) {
  const input = await page.waitForSelector('[role=dialog] input');
  await input.click({ clickCount: 3 }); await input.type(value);
}
async function createFolder(page, name, parent = '') {
  if (parent) await folderMenu(page, parent); else await click(page, 'File actions');
  await menuClick(page, parent ? 'New subfolder' : 'New folder');
  await field(page, name); await click(page, 'Create folder'); await dialogClosed(page);
  await page.waitForSelector(`[aria-label="Folder ${[parent,name].filter(Boolean).join('/')}"]`);
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const { page, data, errors } = await fixtures(browser);
    await page.goto(base + '/library/models-entities');await page.waitForSelector('.model-entities__empty');
    await click(page, 'New asset');await field(page, 'Abandoned draft');await click(page, 'Cancel');await dialogClosed(page);
    check(data.assets.length === 0, 'Cancel discards unsaved draft immediately');
    await click(page, 'New asset');await page.waitForSelector('[role=dialog] input');
    check(await page.$eval('[role=dialog] input', el => el.value === ''), 'Canceled values do not reappear');
    await field(page, 'Folder Dragon');await click(page, 'Save asset');await dialogClosed(page);await page.waitForSelector('.entity-file-tree');
    await createFolder(page, 'resource_pack');await createFolder(page, 'textures', 'resource_pack');
    check(data.assets[0].folders.join(',') === 'resource_pack,resource_pack/textures', 'Empty nested folders persist');
    await page.reload();await page.waitForSelector('[aria-label="Folder resource_pack/textures"]');
    check(true, 'Folder hierarchy survives reload');
    await folderMenu(page, 'resource_pack');
    check(await page.$eval('[role=menu]', el => [...el.querySelectorAll('[role=menuitem]')].some(item => item.textContent.trim() === 'Remove folder' && (item.hasAttribute('data-disabled') || item.disabled))), 'Nonempty folder removal disabled');
    await page.keyboard.press('Escape');
    await folderMenu(page, 'resource_pack/textures');await menuClick(page, 'Add files here');await page.waitForSelector('[role=dialog]');
    check(await page.$eval('[role=dialog] .entity-import__footer', el => {
      const buttons=[...el.querySelectorAll('button')], files=buttons.find(el=>el.textContent.trim()==='Choose files').getBoundingClientRect(),folder=buttons.find(el=>el.textContent.trim()==='Choose folder').getBoundingClientRect();
      return files.width<200 && Math.abs(files.top-folder.top)<2;
    }), 'File and folder pickers are compact footer controls');
    fs.writeFileSync('/tmp/entity-folder-example.json', '{"minecraft:geometry":[]}');
    await (await page.$('[role=dialog] input[type=file]')).uploadFile('/tmp/entity-folder-example.json');
    await page.waitForSelector('[role=dialog] .entity-files__item');
    check(await page.$eval('[role=dialog] .entity-files__list', el => Boolean(el.querySelector('[aria-label="resource_pack/textures/entity-folder-example.json"]'))), 'Folder uploads prefill relative export path');
    await click(page, 'Cancel');await dialogClosed(page);
    check(data.contentWrites === 0 && data.assets[0].attachments.length === 0, 'Cancel discards selected files without a discard prompt');
    await folderMenu(page, 'resource_pack/textures');await menuClick(page, 'Add files here');await page.waitForSelector('[role=dialog] input[type=file]');
    await (await page.$('[role=dialog] input[type=file]')).uploadFile('/tmp/entity-folder-example.json');await page.waitForSelector('[role=dialog] .entity-files__item');
    await click(page, 'Upload files');await dialogClosed(page);await page.waitForSelector('[aria-label="resource_pack/textures/entity-folder-example.json"]');
    check(data.assets[0].attachments[0].path === 'resource_pack/textures/entity-folder-example.json', 'Manual upload remains inside selected folder');
    await page.screenshot({ path: '/tmp/entity-folders-desktop.png', fullPage: true });
    await page.setViewport({ width: 375, height: 812 });
    check(await page.$eval('.model-entities', el => el.scrollWidth <= el.clientWidth), 'Nested folder workspace fits mobile');
    await page.screenshot({ path: '/tmp/entity-folders-mobile.png', fullPage: true });
    await page.setViewport({ width: 1440, height: 960 });
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['{"a":1}'], 'first.json', { type: 'application/json' }));
      transfer.items.add(new File(['{"b":2}'], 'second.json', { type: 'application/json' }));
      const folder = document.querySelector('[aria-label="Folder resource_pack/textures"]');
      folder.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: transfer }));
      folder.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    await page.waitForSelector('[role=dialog] .entity-files__item');
    check((await page.$$('[role=dialog] .entity-files__item')).length === 2 && await page.$eval('[role=dialog] .entity-files__list',el=>Boolean(el.querySelector('[aria-label="resource_pack/textures/first.json"]'))), 'Multiple dropped files inherit target folder');
    await click(page, 'Cancel');await dialogClosed(page);
    check(data.assets[0].attachments.length === 1 && data.contentWrites === 1, 'Cancel discards dropped batch without uploads');
    await page.click('[aria-label="Folder resource_pack/textures"]');
    check(!(await page.$('[aria-label="resource_pack/textures/entity-folder-example.json"]')), 'Folder collapses');
    await page.click('[aria-label="Folder resource_pack/textures"]');await page.click('[aria-label="resource_pack/textures/entity-folder-example.json"]', { button: 'right' });
    await menuClick(page, 'Move file');await field(page, 'entity-folder-example.json');await click(page, 'Move file');await dialogClosed(page);
    await page.waitForSelector('[aria-label="entity-folder-example.json"]');
    check(data.assets[0].attachments[0].path === 'entity-folder-example.json' && data.contentWrites === 1, 'Move changes path without uploading bytes again');
    await folderMenu(page, 'resource_pack/textures');await menuClick(page, 'Remove folder');await page.waitForSelector('[role=dialog]');await click(page, 'Remove folder');await dialogClosed(page);
    await page.waitForFunction(() => !document.querySelector('[aria-label="Folder resource_pack/textures"]'));
    check(data.assets[0].folders.join(',') === 'resource_pack', 'Removing child retains parent folder');
    await page.focus('[aria-label="Folder resource_pack"]');await page.keyboard.down('Shift');await page.keyboard.press('F10');await page.keyboard.up('Shift');
    await menuClick(page, 'Remove folder');await page.waitForSelector('[role=dialog]');await click(page, 'Remove folder');await dialogClosed(page);
    await page.waitForFunction(() => !document.querySelector('[aria-label="Folder resource_pack"]'));
    check(data.assets[0].folders.length === 0 && data.assets[0].attachments.length === 1, 'Keyboard context menu removes empty folder and keeps root file');
    await page.setViewport({ width: 375, height: 812 });
    check(await page.$eval('.model-entities', el => el.scrollWidth <= el.clientWidth), 'Folder workspace fits mobile');
    await page.screenshot({ path: '/tmp/entity-folders-root-mobile.png', fullPage: true });
    check(errors.length === 0, 'Folder workflow has no browser errors: ' + errors.join(', '));
    console.log(`${checks} model/entity folder browser checks passed.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error);process.exitCode = 1; });
