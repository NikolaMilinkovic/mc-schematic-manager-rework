const assert=require('node:assert/strict');
const puppeteer=require('../../mc-schematic-manager-server/node_modules/puppeteer');
const JSZip=require('../node_modules/jszip');
const {fixtures,base,click,dialogClosed}=require('./model-entities-browser.cjs');
let checks=0;const check=(value,message)=>{assert.ok(value,message);checks++;};
async function menu(page,label){const item=await page.waitForFunction(label=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()===label && el.getClientRects().length),{},label);await item.asElement().click();}
async function context(page,path){await page.click(`[aria-label="${path}"]`,{button:'right'});await page.waitForSelector('[role=menu]');}
async function input(page,value){const el=await page.waitForSelector('[role=dialog] input');await el.click({clickCount:3});await el.type(value);}
async function selected(page){return page.$$eval('.entity-file-tree__body .entity-files__item[aria-pressed=true]',els=>els.map(el=>el.getAttribute('aria-label')));}
(async()=>{
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 try{
  const {page,data,errors}=await fixtures(browser);
  data.previewContent='{"cached":true}';
  const asset={_id:'c'.repeat(24),studio_id:'2'.repeat(24),project_id:null,name:'File manager',description:'',kind:'entity',revision:1,created_at:'2026-12-14',last_updated:'2026-12-14',planned:false,file_count:6,folders:['source','source/nested','destination'],attachments:['a.json','b.json','c.json','d.json','source/one.json','source/nested/two.json'].map((path,i)=>({_id:(i+1).toString(16).repeat(24),filename:path.split('/').at(-1),path,size:15,role:'other',media_type:'text/plain'}))};data.assets.push(asset);
  await page.goto(base+'/library/models-entities/'+asset._id);await page.waitForSelector('.entity-files__text');
  check(!(await page.$('.entity-files__actions [aria-label="Remove file"]')),'Preview has no trash button');
  await click(page,'File actions');await menu(page,'Move file');await page.waitForSelector('[role=dialog] input');
  check(await page.$eval('[role=dialog] input',el=>el.value==='a.json'),'Root context can move a single selected file');await click(page,'Cancel');await dialogClosed(page);
  await page.click('[aria-label="a.json"]');await page.keyboard.down('Shift');await page.click('[aria-label="c.json"]');await page.keyboard.up('Shift');
  check((await selected(page)).join(',')==='a.json,b.json,c.json','Shift click selects visible file range');
  await page.keyboard.down('Control');await page.click('[aria-label="d.json"]');await page.click('[aria-label="b.json"]');await page.keyboard.up('Control');
  check((await selected(page)).join(',')==='a.json,c.json,d.json','Ctrl click adds and removes individual selections');
  await page.keyboard.down('Meta');await page.click('[aria-label="b.json"]');await page.click('[aria-label="b.json"]');await page.keyboard.up('Meta');
  check((await selected(page)).join(',')==='a.json,c.json,d.json','Cmd click toggles individual selections');
  await context(page,'b.json');await menu(page,'Select');check((await selected(page)).length===4,'Context Select extends current selection');
  await click(page,'File actions');await menu(page,'Collapse all');
  check(!(await page.$('[aria-label="source/nested/two.json"]')) && await page.$eval('[aria-label="Folder source"]',el=>el.getAttribute('aria-expanded')==='false'),'Collapse all closes nested folders');
  await page.click('[aria-label="Folder source"]');await page.click('[aria-label="Folder source/nested"]');
  await page.click('[aria-label="a.json"]');await page.keyboard.down('Shift');await page.click('[aria-label="b.json"]');await page.keyboard.up('Shift');
  await context(page,'b.json');await menu(page,'Move selected files');await page.waitForSelector('[role=dialog]');
  await page.click('[role=dialog] input');const option=await page.waitForFunction(()=>[...document.querySelectorAll('[role=option]')].find(el=>el.textContent.trim()==='destination'));await option.asElement().click();
  await click(page,'Move files');await dialogClosed(page);await page.waitForSelector('[aria-label="destination/a.json"]');
  check(data.batchWrites.length===1 && data.batchWrites[0].ids.length===2 && asset.attachments.slice(0,2).every(file=>file.path.startsWith('destination/')),'Batch move persists selected files in one mutation');
  check(data.bundleReads===1,'Batch moves preserve cached original bytes');
  await page.evaluate(()=>{window.downloaded=[];const original=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.href.startsWith('blob:'))window.downloaded.push({url:this.href,name:this.download});else original.call(this);};});
  await context(page,'destination/a.json');await menu(page,'Download selected files');await page.waitForFunction(()=>window.downloaded.length===1);
  const bytes=await page.evaluate(async()=>Array.from(new Uint8Array(await (await fetch(window.downloaded[0].url)).arrayBuffer()))),zip=await JSZip.loadAsync(Buffer.from(bytes));
  check(Boolean(zip.file('destination/a.json')) && Boolean(zip.file('destination/b.json')) && await zip.file('destination/a.json').async('string')==='{"cached":true}','Batch ZIP preserves paths and exact cached bytes');
  await context(page,'d.json');await menu(page,'Download file');
  check(await page.evaluate(()=>window.downloaded.length===2 && window.downloaded[1].name==='d.json'),'Single-file context download targets clicked file');
  check(data.bundleReads===1 && data.accessReads===0 && data.originalReads===0,'Context downloads issue no API/storage requests');
  await context(page,'d.json');await menu(page,'Edit file');await input(page,'renamed.json');await click(page,'Save changes');await dialogClosed(page);await page.waitForSelector('[aria-label="renamed.json"]');
  await page.click('[aria-label="renamed.json"]');
  check(await page.$eval('.entity-files__identity',el=>el.textContent.includes('renamed.json')),'File Edit renames tree and preview label');
  await context(page,'Folder source');await menu(page,'Edit folder');await input(page,'edited');await click(page,'Save changes');await dialogClosed(page);await page.waitForSelector('[aria-label="edited/nested/two.json"]');
  check(asset.folders.includes('edited/nested') && asset.attachments.some(file=>file.path==='edited/one.json') && data.bundleReads===1,'Folder Edit renames descendants without refetching bytes');
  await page.click('[aria-label="destination/a.json"]');await page.keyboard.down('Shift');await page.click('[aria-label="destination/b.json"]');await page.keyboard.up('Shift');
  await page.evaluate(()=>{const transfer=new DataTransfer(),source=document.querySelector('[aria-label="destination/a.json"]');source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));const target=document.querySelector('[aria-label="Folder edited/nested"]');target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer}));target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:transfer}));});
  await page.waitForSelector('[aria-label="edited/nested/a.json"]');
  check(asset.attachments.slice(0,2).every(file=>file.path.startsWith('edited/nested/')) && data.batchWrites.length===2,'Dragging selected group moves both files together');
  await context(page,'edited/nested/a.json');await menu(page,'Delete selected files');await page.waitForSelector('[role=dialog]');await click(page,'Cancel');await dialogClosed(page);
  check(asset.attachments.length===6,'Cancel preserves batch selection');
  await context(page,'edited/nested/a.json');await menu(page,'Delete selected files');await page.waitForSelector('[role=dialog]');await click(page,'Delete files');await dialogClosed(page);await page.waitForFunction(()=>document.querySelectorAll('.entity-file-tree__body [aria-pressed]:not([aria-expanded])').length===4);
  check(data.batchWrites.at(-1).action==='delete' && asset.attachments.length===4 && asset.attachments.some(file=>file.path==='renamed.json'),'Batch delete preserves unselected files');
  await click(page,'Add files');await page.waitForSelector('[role=dialog] input[type=file]');
  await page.$eval('[role=dialog] input[type=file]',el=>{const transfer=new DataTransfer();for(let i=0;i<25;i++)transfer.items.add(new File(['{"a":1}'],`very_long_name_number_${i}_with_extra_text_and_more.json`,{type:'application/json'}));el.files=transfer.files;el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>document.querySelectorAll('[role=dialog] .entity-files__item').length===25);
  check(await page.$$eval('[role=dialog] .entity-files__item',els=>els.every((el,i)=>getComputedStyle(el.querySelector('strong')).whiteSpace==='nowrap' && getComputedStyle(el.querySelector('strong')).textOverflow==='ellipsis' && (i===0 || els[i-1].getBoundingClientRect().bottom<=el.getBoundingClientRect().top+1))),'Long import filenames truncate to one line without overlapping rows');
  check(await page.$eval('[role=dialog] .entity-files__list',el=>el.scrollHeight>el.clientHeight),'Large imports scroll instead of squeezing rows');
  await page.screenshot({path:'/tmp/entity-file-manager-import.png',fullPage:true});await click(page,'Cancel');await dialogClosed(page);
  check(errors.length===0,'File manager has no browser errors: '+errors.join(', '));
  const member=await fixtures(browser);member.data.previewContent='{"cached":true}';member.data.assets.push({...asset,attachments:asset.attachments.map(file=>({...file}))});
  await member.page.evaluateOnNewDocument(()=>{const user=JSON.parse(localStorage.getItem('activeUser'));user.role='studio_user';user.parent_user_id='9'.repeat(24);user.permissions.model_entity={read:true,edit:false,download:true};localStorage.setItem('activeUser',JSON.stringify(user));localStorage.setItem('user-store',JSON.stringify({state:{activeUser:user},version:0}));});
  await member.page.goto(base+'/library/models-entities/'+asset._id);await member.page.waitForSelector('.entity-files__text');
  await context(member.page,'edited/one.json');
  check(await member.page.$eval('[role=menu]',el=>{const names=[...el.querySelectorAll('[role=menuitem]')].map(el=>el.textContent.trim());return names.includes('Download file') && names.includes('Select') && !names.includes('Edit file') && !names.includes('Delete file') && !names.includes('Move file');}),'Read-only context allows download/selection but hides mutations');
  await menu(member.page,'Select');check((await selected(member.page)).length===2 && member.data.batchWrites.length===0,'Read-only multi-selection performs no mutations');await member.page.close();
  console.log(`${checks} file manager browser checks passed.`);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
