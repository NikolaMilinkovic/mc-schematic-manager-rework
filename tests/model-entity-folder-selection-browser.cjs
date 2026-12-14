const assert=require('node:assert/strict');
const puppeteer=require('../../mc-schematic-manager-server/node_modules/puppeteer');
const JSZip=require('../node_modules/jszip');
const {fixtures,base,click,dialogClosed}=require('./model-entities-browser.cjs');
let checks=0;const check=(value,message)=>{assert.ok(value,message);checks++;};
async function menu(page,label){const item=await page.waitForFunction(label=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()===label && el.getClientRects().length),{},label);await item.asElement().click();}
async function context(page,label){await page.click(`[aria-label="${label}"]`,{button:'right'});await page.waitForSelector('[role=menu]');}
async function picked(page){return page.$$eval('.entity-file-tree__body [aria-pressed=true]',els=>els.map(el=>el.getAttribute('aria-label')));}
(async()=>{
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 try{
  const {page,data,errors}=await fixtures(browser);data.previewContent='{"cached":true}';
  const asset={_id:'c'.repeat(24),studio_id:'2'.repeat(24),project_id:null,name:'Folder selection',description:'',kind:'entity',revision:1,created_at:'2026-12-14',last_updated:'2026-12-14',planned:false,file_count:4,folders:['A','A/nest','A/nest/empty','B','C','dest'],attachments:['A/a.json','A/nest/x.json','B/b.json','loose.json'].map((path,i)=>({_id:String(i+1).repeat(24),filename:path.split('/').at(-1),path,size:15,role:'other',media_type:'text/plain'}))};data.assets.push(asset);
  await page.goto(base+'/library/models-entities/'+asset._id);await page.waitForSelector('.entity-files__text');
  await click(page,'File actions');
  check(await page.$eval('[role=menu]',el=>Boolean([...el.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()==='Clear selection')?.querySelector('svg'))),'Clear selection has an icon');
  await menu(page,'Clear selection');check((await picked(page)).length===0,'Clear selection removes all rows');
  await page.keyboard.down('Control');await page.click('[aria-label="Folder A"]');await page.keyboard.up('Control');
  check(await page.$eval('[aria-label="Folder A"]',el=>el.getAttribute('aria-expanded')==='true' && el.getAttribute('aria-pressed')==='true'),'Ctrl selects folder without collapsing it');
  await page.keyboard.down('Shift');await page.click('[aria-label="Folder B"]');await page.keyboard.up('Shift');
  const range=await picked(page);
  check(range.length===6 && range.includes('Folder A') && range.includes('Folder A/nest/empty') && range.includes('A/nest/x.json') && range.includes('Folder B'),'Shift range includes folders and files in visible order');
  await page.keyboard.down('Control');await page.click('[aria-label="Folder B"]');await page.click('[aria-label="loose.json"]');await page.keyboard.up('Control');
  check(!(await picked(page)).includes('Folder B') && (await picked(page)).includes('loose.json'),'Ctrl toggles folders and files in one mixed selection');
  await page.keyboard.down('Meta');await page.click('[aria-label="Folder C"]');await page.keyboard.up('Meta');
  check((await picked(page)).includes('Folder C'),'Cmd selects an empty folder');
  await click(page,'File actions');await menu(page,'Clear selection');
  await context(page,'Folder B');await menu(page,'Select');await context(page,'Folder C');await menu(page,'Select');
  check((await picked(page)).join(',')==='Folder B,Folder C','Context Select works on folders');
  await page.evaluate(()=>{window.downloaded=[];HTMLAnchorElement.prototype.click=function(){if(this.href.startsWith('blob:'))window.downloaded.push({url:this.href,name:this.download});};});
  await context(page,'Folder B');await menu(page,'Download selected items');await page.waitForFunction(()=>window.downloaded.length===1);
  const bytes=await page.evaluate(async()=>Array.from(new Uint8Array(await (await fetch(window.downloaded[0].url)).arrayBuffer()))),zip=await JSZip.loadAsync(Buffer.from(bytes));
  check(Boolean(zip.file('B/b.json')) && zip.files['C/']?.dir && await zip.file('B/b.json').async('string')==='{"cached":true}','Folder ZIP includes nested files and empty directories');
  await context(page,'Folder B');await menu(page,'Move selected items');await page.waitForSelector('[role=dialog]');await page.click('[role=dialog] input');const dest=await page.waitForFunction(()=>[...document.querySelectorAll('[role=option]')].find(el=>el.textContent.trim()==='dest'));await dest.asElement().click();await click(page,'Move files');await dialogClosed(page);await page.waitForSelector('[aria-label="Folder dest/C"]');
  check(asset.folders.includes('dest/C') && asset.attachments.some(file=>file.path==='dest/B/b.json'),'Selected folders move with their structure');
  check((await picked(page)).includes('Folder dest/B') && (await picked(page)).includes('Folder dest/C'),'Selection follows moved folder paths');
  await page.keyboard.down('Control');await page.click('[aria-label="loose.json"]');await page.keyboard.up('Control');
  await page.evaluate(()=>{const source=document.querySelector('[aria-label="Folder dest/B"]'),target=document.querySelector('[aria-label="Folder A"]'),transfer=new DataTransfer();source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer}));target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:transfer}));});
  await page.waitForSelector('[aria-label="Folder A/C"]');
  check(asset.attachments.some(file=>file.path==='A/B/b.json') && asset.attachments.some(file=>file.path==='A/loose.json'),'Dragging mixed selection preserves folders and moves loose files');
  check(data.bundleReads===1 && data.contentWrites===0,'Folder selection actions reuse cached bytes');
  await context(page,'Folder A/B');await menu(page,'Delete selected items');await page.waitForSelector('[role=dialog]');await click(page,'Cancel');await dialogClosed(page);check(asset.attachments.length===4,'Cancel retains folder contents');
  await context(page,'Folder A/B');await menu(page,'Delete selected items');await page.waitForSelector('[role=dialog]');await click(page,'Delete items');await dialogClosed(page);await page.waitForFunction(()=>!document.querySelector('[aria-label="Folder A/B"]'));
  check(asset.attachments.length===2 && !asset.folders.includes('A/C') && asset.folders.includes('A/nest/empty'),'Batch delete removes selected trees and retains unselected folders');
  await page.waitForSelector('.entity-files__text');await click(page,'File actions');await menu(page,'Clear selection');
  await page.keyboard.down('Control');await page.click('[aria-label="Folder A/nest/empty"]');await page.click('[aria-label="Folder dest"]');await page.keyboard.up('Control');
  const bundles=data.bundleReads;await context(page,'Folder dest');await menu(page,'Delete selected items');await page.waitForSelector('[role=dialog]');await click(page,'Delete items');await dialogClosed(page);await page.waitForFunction(()=>!document.querySelector('[aria-label="Folder dest"]'));
  check(!asset.folders.includes('A/nest/empty') && asset.attachments.length===2 && data.bundleReads===bundles,'Empty-folder selection deletes without refetching original files');
  check(errors.length===0,'Folder selection has no browser errors: '+errors.join(', '));
  const member=await fixtures(browser);member.data.previewContent='{"cached":true}';member.data.assets.push({...asset,folders:[...asset.folders],attachments:asset.attachments.map(file=>({...file}))});
  await member.page.evaluateOnNewDocument(()=>{const user=JSON.parse(localStorage.getItem('activeUser'));user.role='studio_user';user.parent_user_id='9'.repeat(24);user.permissions.model_entity={read:true,edit:false,download:true};localStorage.setItem('activeUser',JSON.stringify(user));localStorage.setItem('user-store',JSON.stringify({state:{activeUser:user},version:0}));});
  await member.page.goto(base+'/library/models-entities/'+asset._id);await member.page.waitForSelector('.entity-files__text');
  await member.page.keyboard.down('Control');await member.page.click('[aria-label="Folder A"]');await member.page.keyboard.up('Control');await context(member.page,'Folder A');
  check(await member.page.$eval('[role=menu]',el=>{const names=[...el.querySelectorAll('[role=menuitem]')].map(el=>el.textContent.trim());return names.includes('Download folder') && !names.includes('Delete folder') && !names.includes('Move folder');}),'Read-only folder selection can download but cannot mutate');
  await menu(member.page,'Clear selection');check((await picked(member.page)).length===0,'Read-only folders clear selection correctly');await member.page.close();
  console.log(`${checks} folder selection browser checks passed.`);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
