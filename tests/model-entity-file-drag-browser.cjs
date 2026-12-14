const assert = require('node:assert/strict');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { fixtures, base, click } = require('./model-entities-browser.cjs');
let checks = 0;
const check = (value, message) => { assert.ok(value, message);checks++; };
function seed(data) {
 const asset = {_id:'c'.repeat(24),studio_id:'2'.repeat(24),project_id:null,name:'Drag Dragon',description:'',kind:'entity',revision:1,created_at:'2026-12-14',last_updated:'2026-12-14',planned:false,file_count:2,folders:['source','target','target/nested'],attachments:['test_robot.json','source/test_robot.json'].map((path,i)=>({_id:String(i+3).repeat(24),filename:'test_robot.json',path,size:25,role:'geometry',media_type:'text/plain'}))};
 data.assets.push(asset);return asset;
}
async function drag(page, path, destination) {
 await page.evaluate((path, destination) => {
  const source=[...document.querySelectorAll('.entity-files__item[aria-pressed]')].find(el=>el.getAttribute('aria-label')===path);
  window.fileTransfer = new DataTransfer();
  source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:window.fileTransfer}));
 },path,destination);
 await page.waitForSelector(destination);
 await page.$eval(destination,el=>el.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:window.fileTransfer})));
 check(await page.$eval(destination,el=>el.closest('[data-drop-target]')!==null),'Move destination highlights');
 if(destination.includes('Asset folders and files')) check(await page.$eval('.entity-file-tree__header',el=>!el.hasAttribute('data-drop-target') && getComputedStyle(el).outlineStyle==='none' && getComputedStyle(document.querySelector('.entity-file-tree__body')).outlineStyle==='solid'),'Root highlights list border without highlighting title');
 if(destination.includes('Asset folders and files')) await page.screenshot({path:'/tmp/entity-root-list-drop.png',fullPage:true});
 await page.evaluate((path,destination)=>{
  const source=[...document.querySelectorAll('.entity-files__item[aria-pressed]')].find(el=>el.getAttribute('aria-label')===path);
  document.querySelector(destination).dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:window.fileTransfer}));
  source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:window.fileTransfer}));
 },path,destination);
}
(async()=>{
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 try {
  const {page,data,errors}=await fixtures(browser),asset=seed(data);
  await page.goto(base+'/library/models-entities/'+asset._id);await page.waitForSelector('.entity-files__text');
  check(await page.$eval('[aria-label="test_robot.json"]',el=>el.draggable),'Editable files are draggable');
  const bundles=data.bundleReads;
  await page.setDragInterception(true);
  await (await page.$('[aria-label="test_robot.json"]')).dragAndDrop(await page.$('[aria-label="Folder target"]'));
  await page.setDragInterception(false);await page.waitForSelector('[aria-label="target/test_robot.json"]');
  check(true,'Native browser file drag completes');
  check(data.assets[0].attachments[0].path==='target/test_robot.json','Root file moves into folder');
  check(await page.$eval('[aria-label="target/test_robot.json"]',el=>el.getAttribute('aria-pressed')==='true'),'Move preserves selected file');
  await drag(page,'target/test_robot.json','[aria-label="Folder target"]');
  check(data.moves.length===1,'Dropping in same folder sends no mutation');
  await page.click('[aria-label="Folder target/nested"]');
  await drag(page,'target/test_robot.json','[aria-label="Folder target/nested"]');await page.waitForSelector('[aria-label="target/nested/test_robot.json"]');
  check(await page.$eval('[aria-label="Folder target/nested"]',el=>el.getAttribute('aria-expanded')==='true'),'Dropped file reveals collapsed target folder');
  await drag(page,'target/nested/test_robot.json','[aria-label="Asset folders and files"]');await page.waitForSelector('[aria-label="test_robot.json"]');
  check(data.assets[0].attachments[0].path==='test_robot.json','Root drop target moves file out of nested folders');
  await drag(page,'source/test_robot.json','[aria-label="Asset folders and files"]');await page.waitForFunction(()=>document.body.textContent.includes('A file already uses this path.'));
  check(data.assets[0].attachments[1].path==='source/test_robot.json' && Boolean(await page.$('[aria-label="source/test_robot.json"]')),'Name collision preserves original paths');
  await drag(page,'source/test_robot.json','[aria-label="Folder target"]');await page.waitForSelector('[aria-label="target/test_robot.json"]');
  check(data.moves.at(-1).expected_revision===4 && data.assets[0].revision===5,'Repeated moves use latest confirmed revision');
  check(data.bundleReads===bundles && data.accessReads===0 && data.contentWrites===0,'Moves retain original cached bytes without upload or refetch');
  check(!(await page.$('[role="dialog"]')),'Internal move does not open upload workflow');
  data.moveConflict=true;
  await drag(page,'target/test_robot.json','[aria-label="Folder source"]');await page.waitForFunction(()=>document.body.textContent.includes('Asset changed. Reload files before moving.'));
  check(data.assets[0].attachments[1].path==='target/test_robot.json','Revision conflict preserves original location');
  await click(page,'Reload files');await page.waitForSelector('[aria-label="target/test_robot.json"]');await page.waitForSelector('.entity-files__text');
  check(data.bundleReads===bundles+1,'Explicit reload recovers failed move');
  await page.reload();await page.waitForSelector('[aria-label="target/test_robot.json"]');
  check(true,'Moved paths survive asset reopen');
  check(errors.length===0,'File drag has no browser errors: '+errors.join(', '));
  await page.close();
  const member=await fixtures(browser),memberAsset=seed(member.data);
  await member.page.evaluateOnNewDocument(()=>{
   const user=JSON.parse(localStorage.getItem('activeUser'));user.role='studio_user';user.parent_user_id='9'.repeat(24);user.permissions.model_entity={read:true,edit:false,download:true};
   localStorage.setItem('activeUser',JSON.stringify(user));localStorage.setItem('user-store',JSON.stringify({state:{activeUser:user},version:0}));
  });
  await member.page.goto(base+'/library/models-entities/'+memberAsset._id);await member.page.waitForSelector('.entity-files__item[aria-pressed]');
  check(await member.page.$$eval('.entity-files__item[aria-pressed]',els=>els.every(el=>!el.draggable)),'Read-only files cannot be dragged');
  await member.page.close();
  console.log(`${checks} file drag browser checks passed.`);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
