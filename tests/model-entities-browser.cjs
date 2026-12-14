const assert = require('node:assert/strict');
const fs = require('node:fs');
const puppeteer = require('../../mc-schematic-manager-server/node_modules/puppeteer');
const { setup } = require('./platform-projects-browser.cjs');
const base = process.env.PLATFORM_PREVIEW_URL || 'http://127.0.0.1:5173';
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const project = 'a'.repeat(24), studio = '2'.repeat(24);
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }
async function click(page, text, selector = "button") {
  const handle = await page.waitForFunction((text, selector) => {
    const root = document.querySelector('[role=dialog]') ?? document.querySelector('main');
    return [...(root?.querySelectorAll(selector) ?? [])].find(el => (el.textContent.trim() === text || el.getAttribute('aria-label') === text) && el.getClientRects().length && !el.disabled);
  }, {}, text, selector);
  await handle.asElement().click();
}
async function fileDelete(page) {
  await page.click('.entity-files__item[aria-current="true"]',{button:'right'});
  const item=await page.waitForFunction(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()==='Delete file'));
  await item.asElement().click();
}
async function dialogClosed(page) { await page.waitForFunction(() => !document.querySelector('[role=dialog]')); }
async function fixtures(browser, mobile = false) {
  const data = { assets: [], writes: [], unknownCreate: false, conflict: false, enabled: true, keys: new Map(), count: 0, permissionWrites: [], uploads: [], uploadKeys: new Map(), failUpload: false, contentWrites: 0, bundleReads: 0, accessReads: 0, originalReads: 0, failBundle: false, moves: [], moveConflict: false, folderWrites: [], failFolder: false, uploadPathConflict: null, batchWrites: [] };
  const { page, errors } = await setup(browser, mobile, true, async request => {
    const url = new URL(request.url()), path = url.pathname, method = request.method();
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type,idempotency-key', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
    if (path === '/platform/capabilities') { await request.respond({status:200,headers,body:JSON.stringify({contract_version:1,features:{project_catalog:true,projects:true,model_entities:data.enabled,asset_files:true}})}); return true; }
    if (!path.startsWith('/model-entities') && !path.startsWith('/asset-uploads') && !path.startsWith('/mock-asset-content')) return false;
    if (method === 'OPTIONS') { await request.respond({status:204,headers}); return true; }
    let body, status=200;
    if (path.startsWith('/mock-asset-content/')) {
      data.originalReads++;
      const file=data.assets.flatMap(asset=>asset.attachments).find(file=>file._id===path.split('/').at(-1));
      await request.respond({status:200,headers:{...headers,'Content-Type':file?.media_type || 'text/plain'},body:file?.media_type==='image/png' ? data.previewImage : data.previewContent || '{"minecraft:geometry":[]}'}); return true;
    }
    if (path.endsWith('/files')) {
      data.bundleReads++;
      if (data.failBundle) {data.failBundle=false;await request.respond({status:503,headers,body:JSON.stringify({message:'Bundle transfer failed.'})});return true;}
      const asset=data.assets.find(asset=>asset._id===path.split('/')[2]);
      if (!asset || asset.revision!==Number(url.searchParams.get('revision'))) {await request.respond({status:409,headers,body:JSON.stringify({message:'Asset changed. Reload files.'})});return true;}
      const boundary='test-asset-bundle',parts=[];
      const manifest={asset_id:asset._id,revision:asset.revision,files:asset.attachments.map(file=>({id:file._id,size:file.size}))};
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="manifest"\r\n\r\n${JSON.stringify(manifest)}\r\n`));
      for (const file of asset.attachments) {
        const raw=file.media_type==='image/png' ? data.previewImage : Buffer.from(data.previewContent || '{"minecraft:geometry":[]}');
        const bytes=Buffer.alloc(file.size,32);raw.copy(bytes,0,0,file.size);
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file._id}"; filename="${file._id}"\r\nContent-Type: application/octet-stream\r\n\r\n`),bytes,Buffer.from('\r\n'));
      }
      parts.push(Buffer.from(`--${boundary}--\r\n`));
      await request.respond({status:200,headers:{...headers,'Content-Type':`multipart/form-data; boundary=${boundary}`},body:Buffer.concat(parts)});return true;
    }
    if (path.endsWith('/uploads') && method === 'GET') { body={uploads:data.uploads.filter(op=>op.assetId===path.split('/')[2] && op.state!=='complete').map(op=>({...op,...op.input}))}; } else if (path.endsWith('/uploads') && method === 'POST') {
      const input=JSON.parse(request.postData()),key=request.headers()['idempotency-key'];
      if (data.uploadPathConflict===input.path) {
        data.uploadPathConflict=null;
        const asset=data.assets.find(asset=>asset._id===path.split('/')[2]);
        asset.attachments.push({_id:'f'.repeat(24),filename:input.filename,path:input.path,role:'other',size:input.size,media_type:'text/plain'});asset.revision++;asset.file_count++;
        await request.respond({status:409,headers,body:JSON.stringify({code:'MODEL_ENTITY_REVISION_CONFLICT',message:'Asset changed. Reload before uploading.'})});return true;
      }
      let op=data.uploadKeys.get(key);
      if (!op) {
        op={upload_id:(data.uploads.length+100).toString(16).padStart(24,'0'),state:'pending',revision:null,input,assetId:path.split('/')[2]};
        data.uploads.push(op);data.uploadKeys.set(key,op);
      }
      body=op;status=201;
    } else if (path.startsWith('/asset-uploads/')) {
      const op=data.uploads.find(op=>op.upload_id===path.split('/')[2]);
      if (method==='PUT') {
        data.contentWrites++;
        if (data.failUpload) {data.failUpload=false;status=503;body={message:'Transfer outcome unknown'};}
        else {
          const asset=data.assets.find(asset=>asset._id===op.assetId);
          if(op.state!=='complete'){
            asset.revision++;asset.planned=false;asset.file_count++;
            asset.attachments.push({_id:op.upload_id,filename:op.input.filename,role:op.input.role,path:op.input.path,size:op.input.size,media_type:'text/plain'});
            op.state='complete';op.revision=asset.revision;
          }
          body=op;
        }
      } else body=op;
    } else if (path.endsWith('/access')) {
      data.accessReads++;
      body={url:base+'/mock-asset-content/'+path.split('/').at(-2)};
    } else if (path.endsWith('/attachments/batch')) {
      const asset=data.assets.find(asset=>asset._id===path.split('/')[2]),input=JSON.parse(request.postData());data.batchWrites.push(input);
      const roots=(input.folders??[]).filter(path=>!(input.folders??[]).some(other=>other!==path && path.startsWith(other+'/')));
      const inside=(path,folder)=>path===folder || path.startsWith(folder+'/');
      const chosen=asset.attachments.filter(file=>input.ids.includes(file._id) || roots.some(folder=>inside(file.path,folder)));
      const folderChanges=roots.map(path=>({path,next_path:[input.destination,path.split('/').at(-1)].filter(Boolean).join('/')}));
      const rewrite=path=>{const folder=folderChanges.find(folder=>inside(path,folder.path));return folder?folder.next_path+path.slice(folder.path.length):path;};
      const changes=chosen.map(file=>({attachment_id:file._id,path:roots.some(folder=>inside(file.path,folder))?rewrite(file.path):[input.destination,file.path.split('/').at(-1)].filter(Boolean).join('/')}));
      if(asset.revision!==input.expected_revision){status=409;body={message:'Asset changed. Reload files.'};}
      else if(input.action==='move' && (new Set(changes.map(change=>change.path.toLowerCase())).size!==changes.length || changes.some(change=>asset.attachments.some(file=>!chosen.includes(file) && file.path.toLowerCase()===change.path.toLowerCase())))){status=409;body={message:'A file already uses this path.'};}
      else {asset.revision++;if(input.action==='delete'){asset.attachments=asset.attachments.filter(file=>!chosen.includes(file));asset.folders=asset.folders.filter(path=>!roots.some(folder=>inside(path,folder)));asset.file_count=asset.attachments.length;asset.planned=!asset.file_count;body={removed:true,asset_id:asset._id,attachment_ids:chosen.map(file=>file._id),folders:asset.folders,revision:asset.revision};}else{asset.attachments.forEach(file=>{file.path=changes.find(change=>change.attachment_id===file._id)?.path??file.path;});asset.folders=[...new Set([...asset.folders.map(rewrite),...folderChanges.map(folder=>folder.next_path)])];body={asset_id:asset._id,revision:asset.revision,changes,folders:asset.folders,folder_changes:folderChanges};}}
    } else if (path.endsWith('/folders')) {
      const asset=data.assets.find(asset=>asset._id===path.split('/')[2]), input=JSON.parse(request.postData());
      data.folderWrites.push({...input,method});
      if (asset.revision!==input.expected_revision) {status=409;body={message:'Asset changed. Reload files.'};}
      else {
        asset.folders ??= [];
        if (method==='PATCH') {const original=input.path;const rewrite=value=>value===original || value.startsWith(original+'/') ? input.next_path+value.slice(original.length) : value;const changes=asset.attachments.filter(file=>file.path.startsWith(original+'/')).map(file=>({attachment_id:file._id,path:rewrite(file.path)}));asset.attachments.forEach(file=>{file.path=rewrite(file.path);});asset.folders=asset.folders.map(rewrite);asset.revision++;body={asset_id:asset._id,path:original,next_path:input.next_path,revision:asset.revision,folders:asset.folders,changes};await request.respond({status,headers,body:JSON.stringify(body)});return true;}
        if (method==='POST') {const parts=input.path.split('/');for(let i=1;i<=parts.length;i++){const folder=parts.slice(0,i).join('/');if(!asset.folders.includes(folder))asset.folders.push(folder);}}
        else asset.folders=asset.folders.filter(path=>path!==input.path);
        asset.revision++;body={asset_id:asset._id,path:input.path,revision:asset.revision};
        if (data.failFolder) {data.failFolder=false;status=503;body={message:'Folder outcome unknown'};}
      }
    } else if (/^\/model-entities\/[^/]+\/attachments\/[^/]+$/.test(path) && method === 'PATCH') {
      const asset=data.assets.find(asset=>asset._id===path.split('/')[2]), file=asset.attachments.find(file=>file._id===path.split('/')[4]),input=JSON.parse(request.postData());
      data.moves.push({id:file._id,...input});
      if (data.moveConflict || input.expected_revision!==asset.revision) {data.moveConflict=false;status=409;body={message:'Asset changed. Reload files before moving.'};}
      else if (asset.attachments.some(other=>other!==file && other.path.toLowerCase()===input.path.toLowerCase())) {status=409;body={message:'A file already uses this path.'};}
      else {file.path=input.path;asset.revision++;body={asset_id:asset._id,attachment_id:file._id,path:file.path,revision:asset.revision};}
    } else if (/^\/model-entities\/[^/]+\/attachments\/[^/]+$/.test(path) && method === 'DELETE') {
      const asset=data.assets.find(asset=>asset._id===path.split('/')[2]), fileId=path.split('/')[4],input=JSON.parse(request.postData());
      if (!asset || !asset.attachments.some(file=>file._id===fileId)) {status=404;body={message:'Attachment not found.'};}
      else if (data.removeConflict || asset.revision!==input.expected_revision) {data.removeConflict=false;status=409;body={message:'Asset changed. Close and reload files before removing.'};}
      else {asset.attachments=asset.attachments.filter(file=>file._id!==fileId);asset.revision++;asset.file_count--;asset.planned=asset.file_count===0;body={removed:true,asset_id:asset._id,attachment_id:fileId,revision:asset.revision};}
    } else if (path.startsWith('/model-entities/member-permissions/') && method === 'PUT') {
      const input=JSON.parse(request.postData()); data.permissionWrites.push(input);
      body={member_id:path.split('/').at(-1),permissions:input.permissions,revision:input.expected_revision+1};
    } else if (method === 'POST') {
      const input = JSON.parse(request.postData()), key = request.headers()['idempotency-key'];
      data.writes.push({input,key});
      let asset = data.keys.get(key);
      if (!asset) {
        asset = { _id:(++data.count).toString(16).padStart(24,'0'),studio_id:studio,...input,revision:0,created_at:'2026-12-14',last_updated:'2026-12-14',planned:true,file_count:0,attachments:[],folders:[],thumbnail:null };
        data.keys.set(key,asset); data.assets.push(asset);
      }
      body={asset,replayed:data.writes.length>1}; status=201;
      if (data.unknownCreate) {data.unknownCreate=false;status=503;body={code:'MODEL_ENTITY_WRITE_UNCERTAIN',message:'Creation unconfirmed'};}
    } else if (path === '/model-entities') {
      let assets = data.assets.filter(asset => url.searchParams.get('project') === 'all' || asset.project_id === url.searchParams.get('project'));
      if (url.searchParams.get('kind')) assets = assets.filter(asset => asset.kind === url.searchParams.get('kind'));
      if (url.searchParams.get('search')) assets=assets.filter(asset=>asset.name.includes(url.searchParams.get('search')));
      body={assets,total:assets.length,page:1,limit:24};
    } else {
      const asset=data.assets.find(asset=>asset._id===path.split('/').at(-1));
      if (!asset) {status=404;body={message:'Asset not found.'};}
      else if (method === 'PATCH') {
        const input=JSON.parse(request.postData());
        if (data.conflict || asset.revision!==input.expected_revision) {data.conflict=false;status=409;body={message:'Asset changed. Reload before saving.'};}
        else {Object.assign(asset,input,{revision:asset.revision+1});body=asset;}
      } else if (method === 'DELETE') {data.assets=data.assets.filter(row=>row!==asset);body={deleted:true,asset_id:asset._id,revision:asset.revision+1};}
      else body=asset;
    }
    await request.respond({status,headers,body:JSON.stringify(body)});
    return true;
  });
  return {page,data,errors};
}
async function name(page, value) {
  const input = await page.waitForSelector('[role=dialog] input');
  await input.click({clickCount:3}); await input.type(value);
}
if (require.main === module) (async()=>{
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 try {
  const {page,data,errors}=await fixtures(browser);
  await page.goto(base+`/projects/${project}/models-entities`);
  await page.waitForSelector('.model-entities__empty');
  check(await page.$('a[href="/library/models-entities"]'),'Library type leaf exists');
  check(await page.$(`a[href="/projects/${project}/models-entities"]`),'Project type leaf exists');
  check(!(await page.$('input[aria-label="Filter asset tags"]')), 'No model/entity tag filter');
  check(!(await page.$('input[aria-label="Filter asset kind"]')),'No forced model/entity category');
  await click(page,'New asset'); await name(page,'Bone Dragon'); check(!(await page.$('[role=dialog] .tags-input')), 'No model/entity tag input'); await click(page,'Save asset');
  await dialogClosed(page); await page.waitForSelector('.model-entities__detail-title');
  check(page.url().includes('/library/models-entities/'),'Canonical detail route');
  const returns = await page.evaluate(async()=>{
    const {loginReturnPath}=await window.__testImport('/src/lib/schematicLinks.ts');
    const model='/library/models-entities/'+'a'.repeat(24);
    return [loginReturnPath({returnTo:model})===model,loginReturnPath({returnTo:'/library/schematics/test-id'})==='/library/schematics/test-id',loginReturnPath({returnTo:'//example.com'})==='/'];
  });
  returns.forEach((value,index)=>check(value,'Login return allowlist '+index));
  check(data.assets.length===1 && data.assets[0].project_id===project,'One planned asset in captured project');
  check(await page.$eval('.model-entities',el=>el.textContent.includes('No files attached yet')),'Planned detail');
  await click(page,'Edit asset'); await name(page,'Bone Dragon Updated'); data.conflict=true; await click(page,'Save asset');
  await page.waitForSelector('[role=alert]');
  check(await page.$eval('[role=dialog]',el=>el.textContent.includes('Bone Dragon Updated') || el.querySelector('input').value==='Bone Dragon Updated'),'Conflict preserves draft');
  await click(page,'Reload latest revision'); await click(page,'Save asset'); await dialogClosed(page);
  check(data.assets[0].name==='Bone Dragon Updated','Explicit revision reload saves draft');
  await page.click('a[href="/projects/'+project+'/models-entities"]');
  await page.waitForSelector('.model-entities__card');
  const layout = await page.$eval('.model-entities__filters', el => {
    const search=el.querySelector('input').getBoundingClientRect(), toggle=el.querySelector('[aria-label="Show asset rows"]').getBoundingClientRect();
    return {sameRow:Math.abs(search.top-toggle.top)<3,size:toggle.width};
  });
  check(layout.sameRow && layout.size===36,'Search and schematic-sized layout controls share a row');
  const overlay=await page.$eval('.model-entities__card', el=>{
    const image=el.querySelector('.model-entities__image').getBoundingClientRect(),button=el.querySelector('[aria-label="Edit asset"]').getBoundingClientRect();
    const actions=el.querySelector('.model-entities__image-actions button:last-child').getBoundingClientRect(),maxInset=parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {inImage:button.left>=image.left && button.bottom<=image.bottom,bottomRight:image.right-actions.right<=maxInset && image.bottom-actions.bottom<=maxInset,icon:el.querySelector('[aria-label="Edit asset"]').textContent.trim()===''};
  });
  check(overlay.inImage && overlay.icon && overlay.bottomRight,'Card icons sit at image bottom-right');
  await page.mouse.move(0,0);await new Promise(resolve=>setTimeout(resolve,250));
  const actionsBefore=await page.$$eval('.model-entities__image-actions button',els=>els.map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,background:getComputedStyle(el).backgroundColor})));
  check(actionsBefore.length===2 && actionsBefore[0].width===actionsBefore[1].width && actionsBefore[0].height===actionsBefore[1].height && actionsBefore[0].background===actionsBefore[1].background,'Edit/delete overlay actions have equal size and background');
  await page.hover('.model-entities__card [aria-label="Edit asset"]');
  await new Promise(resolve=>setTimeout(resolve,300));
  const actionsAfter=await page.$$eval('.model-entities__image-actions button',els=>els.map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,background:getComputedStyle(el).backgroundColor})));
  check(actionsAfter[1].background===actionsBefore[1].background && actionsAfter[0].width>actionsBefore[0].width && actionsAfter[1].width===actionsBefore[1].width,'Hover animates only targeted action with schematic scaling');
  const actionStyle=await page.$eval('.model-entities__image-actions button',el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.color,s.borderRadius,s.transform,s.transition,s.width,s.height];});
  await page.evaluate(()=>{const ref=document.createElement('button');ref.id='schematic-action-reference';ref.className='schematic-card__favorite-button';Object.assign(ref.style,{position:'fixed',top:'80px',left:'600px',zIndex:1000});document.body.append(ref);});
  await page.hover('#schematic-action-reference');await new Promise(resolve=>setTimeout(resolve,250));
  const schematicActionStyle=await page.$eval('#schematic-action-reference',el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.color,s.borderRadius,s.transform,s.transition,s.width,s.height];});
  check(JSON.stringify(actionStyle)===JSON.stringify(schematicActionStyle),'Overlay hover colors, dimensions and animation exactly match schematic action');
  await page.mouse.down();await new Promise(resolve=>setTimeout(resolve,250));
  const schematicPressed=await page.$eval('#schematic-action-reference',el=>[getComputedStyle(el).transform,getComputedStyle(el).backgroundColor]);
  await page.mouse.up();await page.$eval('#schematic-action-reference',el=>el.remove());
  await page.hover('.model-entities__image-actions button');await page.mouse.down();await new Promise(resolve=>setTimeout(resolve,250));
  const actionPressed=await page.$eval('.model-entities__image-actions button',el=>[getComputedStyle(el).transform,getComputedStyle(el).backgroundColor]);
  check(JSON.stringify(actionPressed)===JSON.stringify(schematicPressed),'Overlay pressed animation exactly matches schematic action');
  await page.mouse.move(0,0);await page.mouse.up();await page.hover('.model-entities__image-actions button');await new Promise(resolve=>setTimeout(resolve,250));
  const entityHover=await page.$eval('.model-entities__card',el=>({border:getComputedStyle(el).borderColor,background:getComputedStyle(el).backgroundColor,shadow:getComputedStyle(el).boxShadow}));
  await page.evaluate(()=>{const ref=document.createElement('article');ref.id='schematic-hover-reference';ref.className='schematic-card schematic-card--clickable';Object.assign(ref.style,{position:'fixed',top:'70px',left:'400px',width:'240px',height:'160px',zIndex:1000});document.body.append(ref);});
  await page.hover('#schematic-hover-reference');await new Promise(resolve=>setTimeout(resolve,300));
  const schematicHover=await page.$eval('#schematic-hover-reference',el=>({border:getComputedStyle(el).borderColor,background:getComputedStyle(el).backgroundColor,shadow:getComputedStyle(el).boxShadow}));
  check(JSON.stringify(entityHover)===JSON.stringify(schematicHover) && entityHover.shadow!=='none','Entity card uses exact schematic hover colors and glow');
  await page.$eval('#schematic-hover-reference',el=>el.remove());
  await page.click('.model-entities__card [aria-label="Edit asset"]');await page.waitForSelector('[role=dialog]');
  check(!page.url().includes('/library/models-entities/'),'Card icon edit does not open detail');
  await click(page,'Cancel');await dialogClosed(page);
  const search=await page.$('input[aria-label="Search assets"]');
  await search.type('No such asset');
  await page.waitForSelector('.model-entities__empty');
  check(page.url().includes('search=No+such+asset'),'Search updates without Enter');
  await search.click({clickCount:3});await page.keyboard.press('Backspace');
  await page.waitForSelector('.model-entities__card');
  await page.click('button[aria-label="Show asset rows"]'); await page.waitForSelector('.model-entities__row');
  check(true,'Rows mode');
  await page.click('button[aria-label="Open Bone Dragon Updated"]');
  await page.waitForSelector('.model-entities__detail-title');
  await click(page,'Delete asset');
  await page.waitForSelector('[role=dialog]');
  const entrance=await page.evaluate(async()=>{
    const frames=[];
    for(let i=0;i<18;i++){
      const el=document.querySelector('.action-confirm-modal__content');
      if(el)frames.push({opacity:Number(getComputedStyle(el).opacity),transform:getComputedStyle(el).transform});
      await new Promise(requestAnimationFrame);
    }
    return frames;
  });
  check(entrance.some(frame=>frame.opacity<0.99 && frame.transform!=='none'),'Delete modal animates on first mount');
  await click(page,'Delete asset'); await dialogClosed(page);
  await page.waitForSelector('.model-entities__empty'); check(data.assets.length===0,'Delete returns to browser');
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await click(page,'New asset');await page.waitForSelector('[role=dialog]');
  check(await page.$eval('.app-modal__content',el=>Number(getComputedStyle(el).opacity)===1),'Reduced-motion modal opens without animation');
  await click(page,'Cancel');await dialogClosed(page);
  await page.emulateMediaFeatures([]);
  data.unknownCreate=true;
  await click(page,'New asset'); await name(page,'Retry Dragon'); await click(page,'Save asset');
  await page.waitForSelector('[role=alert]');
  check(await page.$eval('[role=dialog] input',el=>el.disabled),'Unknown create freezes input');
  await click(page,'Save asset'); await dialogClosed(page);
  check(data.writes.at(-1).key===data.writes.at(-2).key && data.assets.length===1,'Unknown retry keeps key and creates once');
  await page.screenshot({path:'/tmp/model-entities-detail-desktop.png',fullPage:true});
  await page.goto(base+`/projects/${project}/models-entities`); await page.waitForSelector('.model-entities__card');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.model-entities__card')).opacity==='1');
  await page.screenshot({path:'/tmp/model-entities-browser-desktop.png',fullPage:true});
  await page.setViewport({width:375,height:812});
  await page.waitForSelector('button[aria-label="Open navigation"]');
  check(await page.$eval('.model-entities',el=>el.scrollWidth<=el.clientWidth),'Mobile fits');
  await page.screenshot({path:'/tmp/model-entities-browser-mobile.png',fullPage:true});
  check(errors.length===0,'No page errors: '+errors.join(', '));
  await page.setViewport({width:1440,height:960});
  await page.goto(base+'/profile/'+'1'.repeat(24));
  await click(page,'View models and entities','label');
  await click(page,'Save models & entities access for Builder');
  await page.waitForFunction(()=>document.body.textContent.includes('Models & Entities access: Builder'));
  check(data.permissionWrites.length===1 && data.permissionWrites[0].permissions.read===true && data.permissionWrites[0].expected_revision===0,'Guarded model grant editor');
  await page.goto(base+`/projects/${project}/models-entities`); await page.waitForSelector('.model-entities__card');
  data.enabled=false;
  await page.reload(); await page.waitForFunction(()=>document.body.textContent.includes('workspace is unavailable'));
  check(!(await page.$('a[href="/library/models-entities"]')),'Disabled capability hides leaf');
  await page.close();
  const dropped=await fixtures(browser);
  await dropped.page.goto(base+`/projects/${project}/models-entities`);
  await dropped.page.waitForSelector('.model-entities__empty');
  await dropped.page.evaluate(()=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File(['{"minecraft:geometry":[]}'],'bone_dragon.geo.json',{type:'application/json'}));
    transfer.items.add(new File(['{"animations":{}}'],'bone_dragon.animation.json',{type:'application/json'}));
    window.dispatchEvent(new DragEvent('dragenter',{bubbles:true,dataTransfer:transfer}));
    window.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  });
  await dropped.page.waitForSelector('[role=dialog] .entity-files__item');
  check((await dropped.page.$$('[role=dialog] .entity-files__item')).length===2,'Multi-file drop opens one creation flow');
  check(!(await dropped.page.$('[role=dialog] input[value=entity]')),'Creation has no model/entity choice');
  await dropped.page.waitForFunction(()=>document.querySelector('[role=dialog] pre')?.textContent.includes('minecraft:geometry'));
  check(true,'Local JSON preview before save');
  await dropped.page.waitForFunction(()=>getComputedStyle(document.querySelector('.app-modal__content')).opacity==='1');
  await dropped.page.screenshot({path:'/tmp/entity-drop-review-desktop.png',fullPage:true});
  dropped.data.failUpload=true;
  await click(dropped.page,'Save asset and files');
  await dropped.page.waitForFunction(()=>document.querySelector('[role=dialog]')?.textContent.includes('Transfer outcome unknown'));
  check(dropped.data.assets.length===1 && dropped.data.uploads.length===1,'Partial failure retains one saved asset');
  await click(dropped.page,'Reload and retry files');
  await dialogClosed(dropped.page);
  await dropped.page.waitForSelector('[aria-label="Attached files"]');
  check(!(await dropped.page.$eval('[aria-label="Attached files"]',el=>el.textContent.includes('Files ·') || [...el.querySelectorAll('.entity-file-tree__body > div')].length>0)),'Flat file list without role headings or repeated counts');
  const split=await dropped.page.$('[role=separator]');
  await split.focus();const before=await split.evaluate(el=>Number(el.getAttribute('aria-valuenow')));
  await dropped.page.keyboard.press('ArrowRight');
  check(await split.evaluate((el,before)=>Number(el.getAttribute('aria-valuenow'))>before,before),'Keyboard resizes file workspace');
  const paneBefore=await dropped.page.$eval('.entity-split__panes > :first-child',el=>el.getBoundingClientRect().width);
  const bounds=await split.boundingBox();await dropped.page.mouse.move(bounds.x+bounds.width/2,bounds.y+20);await dropped.page.mouse.down();await dropped.page.mouse.move(bounds.x+80,bounds.y+20);await dropped.page.mouse.up();
  check(await split.evaluate((el,before)=>Number(el.getAttribute('aria-valuenow'))>before+2,before),'Pointer drag resizes file workspace');
  check(await dropped.page.$eval('.entity-split__panes > :first-child',(el,before)=>el.getBoundingClientRect().width>before+15,paneBefore),'Dragging changes actual pane widths');
  check(dropped.data.assets.length===1 && dropped.data.assets[0].attachments.length===2,'Retry attaches both files to original asset');
  check(dropped.data.uploads.map(op=>op.input.expected_revision).join(',')==='0,1','Sequential intents use latest asset revisions');
  await dropped.page.waitForSelector('.entity-files__text');
  check(await dropped.page.$eval('.entity-files__text',el=>el.textContent.includes('minecraft:geometry')),'Saved file preview works');
  const batchCount=dropped.data.bundleReads;
  await click(dropped.page,'bone_dragon.animation.json');await dropped.page.waitForSelector('.entity-files__text');
  await click(dropped.page,'bone_dragon.geo.json');await dropped.page.waitForSelector('.entity-files__text');
  check(dropped.data.bundleReads===batchCount && dropped.data.accessReads===0 && dropped.data.originalReads===0,'Switching files uses memory without further network fetches');
  const workspace=await dropped.page.evaluate(()=>{
    const rect=selector=>document.querySelector(selector).getBoundingClientRect();
    const title=rect('.model-entities__detail-title');
    const viewer=rect('.entity-files__viewer'),download=rect('[aria-label="Download file"]'),filename=rect('.entity-files__identity'),preview=rect('.entity-files__text'),body=rect('.library__body');
    return {titleAboveList:title.bottom<rect('.entity-file-tree__body').top && title.right<viewer.left && getComputedStyle(document.querySelector('.entity-file-tree__header')).borderBottomStyle==='solid',downloadOnly:!document.querySelector('.entity-files__actions [aria-label=\"Remove file\"]'),downloadRight:download.left>=filename.right && download.right>=viewer.right-2 && download.top<filename.bottom,previewFills:preview.height>400 && Math.abs(preview.bottom-body.bottom)<4};
  });
  check(workspace.titleAboveList,'Asset title sits above left file list with divider');
  check(workspace.downloadRight,'Download sits in right-aligned filename/size controls');
  check(workspace.downloadOnly,'Preview controls expose Download without a trash button');
  check(workspace.previewFills,'Saved preview fills remaining workspace height');
  await dropped.page.screenshot({path:'/tmp/entity-files-desktop.png',fullPage:true});
  await dropped.page.setViewport({width:375,height:812});
  check(await dropped.page.$eval('.model-entities',el=>el.scrollWidth<=el.clientWidth),'Attached file browser fits mobile');
  await dropped.page.screenshot({path:'/tmp/entity-drop-detail-mobile.png',fullPage:true});
  check(dropped.errors.length===0,'Drop flow has no browser errors: '+dropped.errors.join(', '));
  await dropped.page.setViewport({width:1440,height:960});
  await click(dropped.page,'Add files');
  fs.writeFileSync('/tmp/entity-recovery.json','{"minecraft:geometry":[]}');
  await (await dropped.page.waitForSelector('[role=dialog] input[type=file]')).uploadFile('/tmp/entity-recovery.json');
  await dropped.page.waitForSelector('[role=dialog] .entity-files__item');
  dropped.data.failUpload=true;
  await click(dropped.page,'Upload files');
  await dropped.page.waitForFunction(()=>document.querySelector('[role=dialog]')?.textContent.includes('Transfer outcome unknown'));
  const recoveredAsset=dropped.data.assets[0]._id;
  await dropped.page.goto(base+'/library/models-entities/'+recoveredAsset);
  await dropped.page.waitForFunction(()=>document.body.textContent.includes('Unfinished uploads'));
  check(true,'Reload discovers unfinished upload intents');
  await (await dropped.page.$('input[type=file]')).uploadFile('/tmp/entity-recovery.json');
  await dropped.page.waitForSelector('[role=dialog] .entity-files__item');
  await click(dropped.page,'Upload files');await dialogClosed(dropped.page);
  await dropped.page.waitForFunction(()=>document.querySelector('[aria-label="Attached files"]')?.textContent.includes('entity-recovery.json'));
  check(dropped.data.assets.length===1 && dropped.data.assets[0].attachments.length===3,'Reselection resumes old operation after reload without duplicate asset');
  check(dropped.data.uploads.length===3,'Reload recovery reuses upload identity');
  dropped.data.previewContent=Array.from({length:500},(_,i)=>`  "line-${i}": ${i},`).join('\n');
  dropped.data.assets[0].attachments.forEach(file=>{file.size=Buffer.byteLength(dropped.data.previewContent);});
  await dropped.page.reload();await dropped.page.waitForFunction(()=>document.querySelector('.entity-files__text')?.textContent.includes('line-499'));
  check(await dropped.page.$eval('.entity-files__text',el=>el.scrollHeight>el.clientHeight && el.clientHeight>400 && el.getBoundingClientRect().bottom<=document.querySelector('.library__body').getBoundingClientRect().bottom+2),'Long JSON scrolls inside full-height preview');
  dropped.data.previewImage=Buffer.from(await dropped.page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=1600;const ctx=canvas.getContext('2d');ctx.fillStyle='#0d6';ctx.fillRect(0,0,640,1600);return canvas.toDataURL('image/png').split(',')[1];}),'base64');
  const imageFile=dropped.data.assets[0].attachments[1];
  imageFile.filename='tall-texture.png';imageFile.path='textures/tall-texture.png';imageFile.media_type='image/png';imageFile.size=dropped.data.previewImage.length;
  await dropped.page.reload();await dropped.page.waitForSelector('.entity-files__item');
  await click(dropped.page,'textures/tall-texture.png');await dropped.page.waitForFunction(()=>document.querySelector('.entity-files__image img')?.complete);
  check(await dropped.page.$eval('.entity-files__image',el=>el.querySelector('img').getBoundingClientRect().height<=el.clientHeight && el.getBoundingClientRect().bottom<=document.querySelector('.library__body').getBoundingClientRect().bottom+2),'Tall PNG fits available preview height');
  await dropped.page.click('.entity-files__item[aria-pressed]:not([aria-expanded])');
  await fileDelete(dropped.page);await dropped.page.waitForSelector('[role=dialog]');
  await click(dropped.page,'Cancel');await dialogClosed(dropped.page);
  check(dropped.data.assets[0].attachments.length===3,'Cancel keeps selected file');
  dropped.data.removeConflict=true;
  await fileDelete(dropped.page);await dropped.page.waitForSelector('[role=dialog]');await click(dropped.page,'Remove file');
  await dropped.page.waitForFunction(()=>document.querySelector('[role=dialog]')?.textContent.includes('Asset changed.'));
  check(dropped.data.assets[0].attachments.length===3,'Stale removal preserves files');
  await click(dropped.page,'Close and reload files');await dialogClosed(dropped.page);await dropped.page.waitForSelector('.entity-files__item');
  const removedName=await dropped.page.$eval('.entity-files__identity',el=>el.firstChild.textContent);
  await fileDelete(dropped.page);await dropped.page.waitForSelector('[role=dialog]');await click(dropped.page,'Remove file');await dialogClosed(dropped.page);
  await dropped.page.waitForFunction(()=>document.querySelectorAll('[aria-label="Attached files"] .entity-files__item[aria-pressed]:not([aria-expanded])').length===2);
  check(dropped.data.assets[0].attachments.length===2 && dropped.data.assets[0].attachments.every(file=>file.filename!==removedName),'Individual removal retains other attachments');
  check(await dropped.page.$eval('.entity-files__identity',(el,name)=>!el.textContent.includes(name),removedName),'Removing selected file selects remaining file');
  await dropped.page.close();
  const member=await fixtures(browser);
  await member.page.evaluateOnNewDocument(()=>{
    const user=JSON.parse(localStorage.getItem('activeUser'));
    user.role='studio_user'; user.parent_user_id='9'.repeat(24);
    user.permissions.model_entity={read:true,create:false,edit:false,delete:false};
    localStorage.setItem('activeUser',JSON.stringify(user));
    localStorage.setItem('user-store',JSON.stringify({state:{activeUser:user},version:0}));
  });
  await member.page.goto(base+'/library/models-entities');
  await member.page.waitForSelector('.model-entities__empty');
  check(!(await member.page.$eval('.model-entities',el=>el.textContent.includes('New asset'))),'Read-only member cannot create');
  check(member.errors.length===0,'Read-only member page has no errors');
  await member.page.close();
  console.log(`${checks} model/entity browser checks passed.`);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

module.exports = { fixtures, click, dialogClosed, base, project };
