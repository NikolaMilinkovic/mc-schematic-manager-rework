const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { fixtures, base, click, dialogClosed } = require('./model-entities-browser.cjs');
let checks=0;
const check=(value,message)=>{assert.ok(value,message);checks++;};
async function dropFolder(page, root, target='main') {
 await page.evaluate((root,target)=>{
  function entry(node) {
   if (node.content!==undefined) return {name:node.name,isFile:true,isDirectory:false,file(resolve){queueMicrotask(()=>resolve(new File([node.content],node.name,{type:'application/json'})));}};
   return {name:node.name,isFile:false,isDirectory:true,createReader(){let read=0;return {readEntries(resolve){const chunks=[node.children.slice(0,1),node.children.slice(1)].filter(chunk=>chunk.length);queueMicrotask(()=>resolve((chunks[read++]||[]).map(entry)));}};}};
  }
  const transfer=new DataTransfer();transfer.items.add(new File(['folder'],root.name));
  const original=DataTransferItem.prototype.webkitGetAsEntry;
  DataTransferItem.prototype.webkitGetAsEntry=function(){return this.getAsFile()?.name===root.name ? entry(root) : original?.call(this);};
  try { document.querySelector(target).dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer})); }
  finally {DataTransferItem.prototype.webkitGetAsEntry=original;}
 },root,target);
}
const folder={name:'Pack',children:[{name:'manifest.json',content:'{"manifest":true}'},{name:'models',children:[{name:'dragon.geo.json',content:'{"minecraft:geometry":[]}'},{name:'animations',children:[{name:'walk.animation.json',content:'{"animations":{}}'}]}]},{name:'empty',children:[]}]};
(async()=>{
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 const temporary=await fs.mkdtemp('/tmp/entity-folder-picker-');
 try {
  const {page,data,errors}=await fixtures(browser);
  await page.goto(base+'/library/models-entities');await page.waitForSelector('.model-entities__empty');
  const validation=await page.evaluate(async()=>{
    const {importFiles}=await window.__testImport('/src/pages/model_entities/entityFileImport.ts');
    const limits={maxFiles:3,maxBytes:10,maxTotal:20};
    const file=(path,content='x')=>{const value=new File([content],path.split('/').at(-1));Object.defineProperty(value,'webkitRelativePath',{value:path});return value;};
    const rejected=(files,custom=limits)=>{try{importFiles(files,'',custom);return false;}catch{return true;}};
    return [rejected([file('../outside.json')]),importFiles([file('same.json'),file('same.json')],'',limits).skipped===1,importFiles([file('pack'),file('pack/nested.json')],'',limits).skipped===1,rejected([file('large.json','x'.repeat(11))]),rejected(Array.from({length:4},(_,i)=>file(`pack/${i}.json`))),rejected([file('pack/'+Array(101).fill('x').join('/')+'/file.json')])];
  });
  validation.forEach((value,index)=>check(value,'Folder import rejects unsafe/conflicting/oversized input '+index));
  await dropFolder(page,folder);await page.waitForSelector('[role=dialog] .entity-files__item');
  check((await page.$$('[role=dialog] .entity-files__item')).length===3,'Folder drop enumerates files across all reader batches');
  check(await page.$eval('[role=dialog] input',el=>el.value==='Pack'),'Dropped folder names the new asset');
  check(await page.$eval('[role=dialog]',el=>Boolean(el.querySelector('[aria-label="Pack/models/animations/walk.animation.json"]')) && !el.textContent.includes('Included folders')),'Review preserves nested paths without the folder summary');
  data.failFolder=true;await click(page,'Save asset and files');
  await page.waitForFunction(()=>document.querySelector('[role=dialog]')?.textContent.includes('Folder outcome unknown'));
  check(data.assets.length===1 && data.uploads.length===0,'Uncertain folder write retains one saved asset before uploading');
  await click(page,'Reload and retry files');await dialogClosed(page);await page.waitForSelector('[aria-label="Pack/models/animations/walk.animation.json"]');
  check(data.assets[0].attachments.length===3 && data.assets.length===1,'Retry imports all files into the original asset');
  check(new Set(data.folderWrites.map(write=>write.path)).size===data.folderWrites.length,'Retry skips already committed folders');
  check(data.assets[0].folders.includes('Pack/empty'),'Empty dropped folders persist');
  check(data.uploads.map(op=>op.input.expected_revision).join(',')==='2,3,4','Uploads use revisions after folder creation');
  await page.reload();await page.waitForSelector('[aria-label="Folder Pack/empty"]');
  check(Boolean(await page.$('[aria-label="Pack/models/animations/walk.animation.json"]')),'Imported hierarchy survives reopen');
  const pickerRoot=path.join(temporary,'PickerPack');
  await fs.mkdir(path.join(pickerRoot,'textures','nested'),{recursive:true});
  await fs.writeFile(path.join(pickerRoot,'root.json'),'{"root":true}');
  await fs.writeFile(path.join(pickerRoot,'textures','nested','file.json'),'{"nested":true}');
  await click(page,'Add files');await page.waitForSelector('[role=dialog] input[aria-label="Choose folder"]');
  const input=await page.$('[role=dialog] input[aria-label="Choose folder"]');
  check(await input.evaluate(el=>el.hasAttribute('webkitdirectory')),'Choose folder uses native directory input');
  await input.uploadFile(pickerRoot);await page.waitForSelector('[role=dialog] .entity-files__item');
  check((await page.$$('[role=dialog] .entity-files__item')).length===2 && await page.$eval('[role=dialog]',el=>Boolean(el.querySelector('[aria-label="PickerPack/textures/nested/file.json"]'))),'Native folder picker preserves root and subfolders');
  await dropFolder(page,{name:'ModalPack',children:[{name:'item.json',content:'{"item":true}'},{name:'empty',children:[]}]},'[role=dialog] [aria-label="Selected files"]');
  await page.waitForFunction(()=>document.querySelectorAll('[role=dialog] .entity-files__item').length===3);
  check(await page.$eval('[role=dialog]',el=>Boolean(el.querySelector('[aria-label="ModalPack/item.json"]'))),'Folder drops inside review merge recursively with picker selection');
  await page.setViewport({width:375,height:812});
  check(await page.$eval('.app-modal__content',el=>el.scrollWidth<=el.clientWidth),'Folder review fits mobile width');
  await page.setViewport({width:1440,height:960});
  await click(page,'Upload files');await dialogClosed(page);await page.waitForSelector('[aria-label="PickerPack/textures/nested/file.json"]');
  check(data.assets[0].attachments.length===6 && data.assets.length===1 && data.assets[0].folders.includes('ModalPack/empty'),'Folder picker attaches recursively to existing asset');
  await dropFolder(page,{name:'Extra',children:[{name:'child',children:[{name:'source.json',content:'{"source":true}'}]}]},'[aria-label="Folder Pack/models"]');
  await page.waitForSelector('[role=dialog] .entity-files__item');
  check(await page.$eval('[role=dialog]',el=>Boolean(el.querySelector('[aria-label="Pack/models/Extra/child/source.json"]'))),'Folder dropped onto another folder keeps destination prefix');
  await click(page,'Upload files');await dialogClosed(page);await page.waitForSelector('[aria-label="Pack/models/Extra/child/source.json"]');
  check(data.assets[0].attachments.length===7,'Nested folder drop persists all imported paths');
  await page.screenshot({path:'/tmp/entity-folder-import-desktop.png',fullPage:true});
  await page.click('[aria-label="Back to assets"]');await page.waitForSelector('.model-entities__card');
  await dropFolder(page,{name:'Empty',children:[{name:'nested',children:[]}]});await page.waitForSelector('[role=dialog]');
  await click(page,'Save asset and folders');await dialogClosed(page);await page.waitForSelector('[aria-label="Folder Empty/nested"]');
  check(data.assets.length===2 && data.assets[1].attachments.length===0 && data.assets[1].folders.includes('Empty/nested'),'Empty folder-only imports can be saved');
  check(errors.length===0,'Folder imports have no browser errors: '+errors.join(', '));
  console.log(`${checks} folder import browser checks passed.`);
 }finally{await browser.close();await fs.rm(temporary,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
