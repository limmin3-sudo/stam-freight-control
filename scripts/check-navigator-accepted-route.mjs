// Windows analyst replay. The application never receives a browser File object.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseLogLine} from '../integration/log/parser.mjs';
import {identityResolver} from '../integration/log/participation.mjs';
import {placeName,routeReady} from '../apps/control-room/src/mission-trial.ts';
import {receiptCategory} from '../integration/log/read-assist.mjs';
import {mime} from './web-files.mjs';

const [live,report,dist,output]=process.argv.slice(2);
if(process.platform!=='win32'||!output)throw Error('Windows usage: node scripts/check-navigator-accepted-route.mjs <LIVE log snapshot> <private evidence.json> <web dist> <output directory>');
const game=path.resolve(live),out=path.resolve(output),rel=path.relative(game,out);
if(!rel||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel))throw Error('Use an output directory outside the LIVE tree');
const {chromium}=await import(process.env.STAM_PLAYWRIGHT_MODULE?pathToFileURL(process.env.STAM_PLAYWRIGHT_MODULE):'playwright-core');
const site='https://limmin3-sudo.github.io/stam-freight-control/', api='http://127.0.0.1:23458';
const inboxKey='stam.receipt-inbox.v1',flightKey='stam.control-room.flight.v1',pairingKey='stam-local-log-pairing';
const {receipts}=JSON.parse(await fs.readFile(report,'utf8'));
const receipt=receipts.find(r=>r.sample==='R024'),nextReceipt=receipts.find(r=>r.sample==='R025');
assert(receipt&&nextReceipt,'Expected the documented 139-acceptance snapshot');
const sourceOf=r=>r.acceptedAtLine.split(' #');
const [file,number]=sourceOf(receipt),[secondFile,secondNumber]=sourceOf(nextReceipt);
assert(file===path.basename(file)&&file===secondFile);
const source=file==='Game.log'?path.join(game,file):path.join(game,'logbackups',file);
const lines=(await fs.readFile(source,'utf8')).split('\n');
const parse=(line,i)=>parseLogLine(line.trimEnd(),{line:i,input:file}).event;
function acceptedId(r,n){
  const event=parse(lines[Number(n)-1],Number(n));
  assert(event?.missionId&&event.at===r.acceptedAt,'Mismatched receipt file or line');
  return event.missionId;
}
const id=acceptedId(receipt,number),secondId=acceptedId(nextReceipt,secondNumber);
assert(id!==secondId);
const time=line=>line.match(/^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)>/)?.[1];
function cutoff(until){
  const end=lines.findIndex(line=>time(line)>until);
  return end===-1?lines.length:end;
}
const observed=lines.map((line,i)=>parse(line,i+1)).filter(Boolean);
const actor=identityResolver(observed.filter(e=>e.type==='local-character-observed')).actor;
const terminal=observed.find(e=>e.missionId===id&&(e.type==='participant-left'&&actor(e)==='self'||
  e.type==='ended'&&actor(e)!=='other'||e.type==='terminal-notice-observed'||
  e.type==='mission-state-observed'&&['MISSION_STATE_FAILED','MISSION_STATE_COMPLETED'].includes(e.state)));
const first=Number(number)-1,accepted=cutoff(receipt.accepted.until);
const last=Math.min(cutoff(receipt.lastActive.until),terminal?terminal.source.line-1:lines.length);
const second=cutoff(nextReceipt.accepted.until);
assert(first<accepted&&accepted<last&&last<Number(secondNumber)&&Number(secondNumber)<=second);
const slice=(start,end)=>lines.slice(start,end).join('\n')+'\n';
const expectedRows=phase=>phase.rows.map(r=>r.values);
const result={build:'13220821',sample:receipt.sample,nextSample:nextReceipt.sample};

async function portInUse(){
  const socket=net.connect(23458,'127.0.0.1');
  try{await once(socket,'connect');return true;}
  catch(error){if(error.code==='ECONNREFUSED')return false;throw error;}
  finally{socket.destroy();}
}
if(await portInUse())throw Error('Port 23458 is already in use. Existing processes were left running.');
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'stam-accepted-route-'));
const appData=path.join(temporary,'roaming'),folder=path.join(temporary,'StarCitizen','LIVE'),log=path.join(folder,'Game.log');
let child,exited,browser;
async function startBridge(){
  const launcher=path.join(appData,'rsilauncher','logs');
  await fs.mkdir(launcher,{recursive:true});
  await fs.writeFile(path.join(launcher,'log.log'),JSON.stringify({'[main][info] ':'[Launcher::launch] Launching Star Citizen LIVE from ('+folder+')'})+',\n');
  const offline=path.join(temporary,'offline.mjs');
  await fs.writeFile(offline,"globalThis.fetch=async()=>{throw Error('Offline QA');};\n");
  child=spawn(process.env.STAM_NODE_RUNTIME||process.execPath,[
    '--import',pathToFileURL(offline).href,fileURLToPath(new URL('../desktop/bridge.mjs',import.meta.url)),'--auto'
  ],{env:{...process.env,APPDATA:appData},windowsHide:true,stdio:['pipe','pipe','ignore']});
  exited=once(child,'exit');
  const control=createInterface({input:child.stdout});
  let timeout;
  try{
    const ready=await Promise.race([
      new Promise((resolve,reject)=>control.on('line',line=>{
        const data=JSON.parse(line);
        if(data.type==='ready')resolve(data);
        if(data.type==='error'||data.type==='discovery')reject(Error('Unexpected discovery or startup state'));
      })),
      exited.then(()=>{throw Error('Bridge exited before it was ready');}),
      new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Timed out starting bridge')),20000);})
    ]);
    assert(path.resolve(ready.file)===path.resolve(log),'Automatic discovery must choose the replay LIVE');
  }finally{clearTimeout(timeout);}
}
async function stopBridge(){
  if(!child)return;
  if(child.exitCode===null&&!child.signalCode)child.stdin.end('stop\n');
  await exited;child=null;
}

try{
  await fs.mkdir(folder,{recursive:true});await fs.writeFile(log,slice(0,first));
  browser=await chromium.launch({executablePath:process.env.STAM_CHROME,headless:true,args:[
    '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'
  ]});
  const context=await browser.newContext({serviceWorkers:'block',permissions:['local-network-access'],reducedMotion:'reduce'});
  const apiRequests=[];
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.href.startsWith(site)){
      const name=decodeURIComponent(url.pathname.slice(new URL(site).pathname.length))||'index.html';
      const asset=path.resolve(dist,name);
      if(!asset.startsWith(path.resolve(dist)+path.sep))return route.abort();
      try{return await route.fulfill({body:await fs.readFile(asset),contentType:mime(name)||'application/octet-stream'});}
      catch{return route.fulfill({status:404,body:''});}
    }
    if(url.origin===api){apiRequests.push(url.pathname);return route.continue();}
    return route.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(30000);
  await page.goto(site+'#/mission?lang=ko');await page.waitForSelector('.mission-screen,.dispatch-setup');
  await startBridge();
  await page.waitForFunction(k=>JSON.parse(sessionStorage.getItem(k))?.phase==='loaded',inboxKey,{timeout:45000});
  async function activeCard(target){
    return page.evaluate(({target,k})=>{
      const active=JSON.parse(sessionStorage.getItem(k)).cards.filter(c=>c.state!=='ended');
      const matches=active.filter(c=>c.id===target);
      return {count:matches.length,position:active.findIndex(c=>c.id===target),card:matches[0]};
    },{target,k:inboxKey});
  }
  async function waitCard(target,quantity){
    await page.waitForFunction(({target,k,quantity})=>{
      const matches=JSON.parse(sessionStorage.getItem(k))?.cards.filter(c=>c.id===target&&c.state!=='ended');
      return matches?.length===1&&(quantity===null||matches[0].shipments[0]?.scu===quantity);
    },{target,k:inboxKey,quantity},{timeout:45000});
    return activeCard(target);
  }
  const values=({card})=>card.shipments.map(s=>[placeName(s.from,1),placeName(s.to,1),s.cargo[1],s.scu||null]);
  async function preview(row){
    await page.waitForFunction(({from,to})=>{
      const stops=[...document.querySelectorAll('[data-received-route] [data-route-stop]')];
      return stops.some(s=>s.dataset.routeStop===from&&s.textContent.includes('수거'))&&
        stops.some(s=>s.dataset.routeStop===to&&s.textContent.includes('배송'));
    },{from:row.from,to:row.to},{timeout:45000});
    const ids=await page.locator('[data-received-route] [data-route-stop]').evaluateAll(stops=>stops.map(s=>s.dataset.routeStop));
    return ids.map(place=>placeName(place,1));
  }
  assert.equal((await activeCard(id)).count,0);
  await fs.appendFile(log,slice(first,accepted));const before=await waitCard(id,null);
  result.before=values(before);assert.deepEqual(result.before,expectedRows(receipt.accepted));
  const row=before.card.shipments[0];
  result.preview={accepted:await preview(row)};

  await fs.appendFile(log,slice(accepted,last));const after=await waitCard(id,28);
  result.after=values(after);assert.deepEqual(result.after,expectedRows(receipt.lastActive));
  result.preview.updated=await preview(row);
  const originalPair=await page.evaluate(k=>sessionStorage.getItem(k),pairingKey);
  await page.reload();await waitCard(id,28);result.preview.reloaded=await preview(row);
  await stopBridge();await startBridge();
  await page.waitForFunction(({k,previous})=>{
    const next=sessionStorage.getItem(k);return next&&next!==previous;
  },{k:pairingKey,previous:originalPair},{timeout:30000});
  const restart=await waitCard(id,28);assert.deepEqual(values(restart),result.after);
  result.preview.reconnected=await preview(row);
  result.cards=[before.count,after.count,restart.count];

  // Receipt and itinerary were already visible. Open that exact itinerary via the normal map.
  const received=await page.evaluate(k=>JSON.parse(sessionStorage.getItem(k)).cards,inboxKey);
  const readyIds=received.filter(job=>job.state!=='ended'&&receiptCategory(job)==='freight'&&routeReady(job)).map(job=>job.id).sort();
  await page.locator('[data-received-route]').getByRole('button',{name:'이 경로를 지도에서 열기'}).click();
  await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k))?.plan,flightKey);
  await page.waitForFunction(()=>location.hash.includes('/map'));
  const state=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),flightKey);
  assert(!state.run?.started);
  assert(readyIds.includes(id));
  assert.deepEqual(state.draft.jobs.map(job=>job.id).sort(),readyIds);
  result.mappedContracts=readyIds.length;
  result.visits=state.plan.visits.map(v=>placeName(v.locationId,1));
  assert.deepEqual(result.visits,result.preview.reconnected);
  const work=state.plan.visits.flatMap(v=>v.events).filter(e=>e.missionId===id&&['pickup','delivery'].includes(e.type));
  result.work=work.map(e=>[e.type,e.scu]);
  assert.deepEqual(result.work,[['pickup',28],['delivery',28]]);
  await page.evaluate(()=>location.hash='#/mission?lang=ko');await fs.appendFile(log,slice(last,second));
  result.next=values(await waitCard(secondId,23));
  assert.deepEqual(result.next,expectedRows(nextReceipt.accepted));
  assert(apiRequests.includes('/api/pair')&&apiRequests.includes('/api/snapshot'));
  assert((await fs.readFile(log,'utf8'))===slice(0,second));
  await fs.mkdir(out,{recursive:true});
  await fs.writeFile(path.join(out,'navigator-route.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}finally{
  await browser?.close();await stopBridge();
  if(path.dirname(temporary)===path.resolve(os.tmpdir())&&path.basename(temporary).startsWith('stam-accepted-route-')){
    await fs.rm(temporary,{recursive:true,force:true});
  }
}
