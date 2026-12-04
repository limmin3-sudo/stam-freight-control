// Browser regression for the local Navigator reader and the web mission console.
// Only the game window and game events are fixtures. OCR, file watching, the
// screen relay, the receipt projection and the route worker run normally.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {startLogService} from '../integration/log/live-server.mjs';
import {mime} from './web-files.mjs';
import {placeName} from '../apps/control-room/src/mission-trial.ts';

const [webDir,readerDir,language='en',speed='buffered',fixture='objectives']=process.argv.slice(2);
const manifest=fixture==='manifest';
if(!readerDir||!['en','ko'].includes(language)||!['buffered','fast'].includes(speed)||!['objectives','manifest'].includes(fixture)||manifest&&language!=='en')
 throw Error('Usage: node scripts/check-offer-before-acceptance.mjs <web dist> <built contract-reader directory> [en|ko] [buffered|fast] [objectives|manifest (en only)]');
const {chromium}=await import(process.env.STAM_PLAYWRIGHT_MODULE?pathToFileURL(process.env.STAM_PLAYWRIGHT_MODULE):'playwright-core');
const ko=language==='ko';
const title=ko?'신입 등급 화물 운송':'Direct Cargo Haul';
const id='c011ec70-0000-4000-8000-000000000017';
const cache='stam.receipt-inbox.v1';
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'stam-offer-read-'));
const log=path.join(tmp,'Game.log');
function line(message){return '<'+new Date().toISOString()+'> '+message+'\n';}
function serve(root,index){
 return async name=>{
  const base=path.resolve(root),target=path.resolve(base,(name||'').replace(/^\/+/, '')||index);
  if(!target.startsWith(base+path.sep))return null;
  try{return {type:mime(target)||'application/octet-stream',body:await fs.readFile(target)};}catch{return null;}
 };
}
// This replaces the OS picker in the test browser. Nothing injects OCR text,
// receipt fields or routes into the application.
function installGameWindow({ko,title,manifest}){
 navigator.mediaDevices.getDisplayMedia=async()=>{
  const image=document.createElement('canvas');image.width=1920;image.height=1080;
  const ctx=image.getContext('2d');
  let opened=true;
  const font=ko?'"Malgun Gothic",sans-serif':'Arial,sans-serif';
  function write(text,x,y,size){
   ctx.fillStyle='#ffffff';ctx.font='500 '+size+'px '+font;ctx.fillText(text,x,y);
  }
  function draw(){
   ctx.fillStyle='#071522';ctx.fillRect(0,0,image.width,image.height);
   if(!opened)return;
   ctx.fillStyle='#208170';ctx.fillRect(652,55,108,90);
   write(ko?'제안':'Offers',662,108,23);
   write(ko?'수락됨':'Accepted',820,108,23);
   write(title,670,216,34);
   write(ko?'보상: 73,500 aUEC':'Reward: 73,500 aUEC',1370,246,25);
   if(ko){
    write('주요 목표',1210,339,28);
    write('납품: 0/17 SCU',1210,411,31);
    write('화물: 수소',1210,469,31);
    write('목적지: 가스라이트',1210,527,31);
    write('수소를 로어빌에서 수집하세요.',1210,585,31);
   }else if(manifest){
    // Only the offer description names the two stops. Container size is not a load.
    write('Pick up Hydrogen from a freight elevator',635,355,25);
    write('at Lorville and deliver it to a freight',635,387,25);
    write('elevator at Gaslight.',635,419,25);
    write('Maximum container size: 32 SCU.',635,515,25);
   }else{
    write('Primary Objectives',1210,339,29);
    write('Deliver 0/17 SCU of Hydrogen to Gaslight.',1210,411,31);
    write('Collect Hydrogen from Lorville',1210,481,31);
   }
   ctx.fillStyle='#194751';ctx.fillRect(1500,833,365,66);
   write(ko?'제안 수락하기':'Accept Offer',1550,877,32);
  }
  draw();
  const stream=image.captureStream(10),track=stream.getVideoTracks()[0];
  const settings=track.getSettings.bind(track);
  track.getSettings=()=>({...settings(),displaySurface:'window'});
  const timer=setInterval(draw,100);
  addEventListener('pagehide',()=>clearInterval(timer),{once:true});
  window.closeGameOffer=()=>{opened=false;draw();};
  return stream;
 };
}
async function waitLive(page){
 await page.waitForFunction(k=>JSON.parse(sessionStorage.getItem(k))?.phase==='loaded',cache);
 assert.equal(await page.evaluate(k=>JSON.parse(sessionStorage.getItem(k)).cards.length,cache),0);
}
let bridge,browser;
try{
 await fs.writeFile(log,line('[CIG] build_version[13220821]')+line('<AccountLoginCharacterStatus_Character> Character: - geid 12345 - accountId 444 - name Fixture - state STATE_CURRENT'));
 bridge=await startLogService({file:log,intervalMs:100,screenBundle:serve(readerDir,'contract-reader.html'),webBundle:{read:serve(webDir,'index.html')}});
 browser=await chromium.launch({executablePath:process.env.STAM_CHROME,headless:true,args:['--autoplay-policy=no-user-gesture-required','--disable-background-networking','--disable-background-timer-throttling','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function open(role){
  // Separate storage profiles force the screenshot through the Navigator relay.
  const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===bridge.origin?r.continue():r.abort());
  await ctx.addInitScript(token=>sessionStorage.setItem('stam-local-log-pairing',token),bridge.token);
  if(role==='reader')await ctx.addInitScript(installGameWindow,{ko,title,manifest});
  const page=await ctx.newPage();page.setDefaultTimeout(45000);
  await page.goto(bridge.origin+(role==='reader'?'/contract-reader/?lang='+language:'/index.html#/mission?lang='+language));
  await waitLive(page);
  return page;
 }
 const web=await open('web'),reader=await open('reader');
 let releaseOcr;
 const holdOcr=new Promise(resolve=>{releaseOcr=resolve;});
 if(speed==='fast')await reader.route('**/ocr/tesseract.min.js',async route=>{
  // Make the log snapshot arrive before OCR can possibly finish.
  await holdOcr;
  await route.continue();
 });
 const frozen=reader.waitForRequest(req=>req.url().endsWith('/ocr/tesseract.min.js'));
 const start=reader.getByRole('button',{name:ko?'게임 계약 화면 읽기':'Read game contracts',exact:true});
 await start.click();
 await frozen;
 if(speed==='buffered')await reader.locator('[data-offer-buffered="true"]').waitFor({timeout:60000});
 assert.equal(await web.locator('[data-received-route]').count(),0);
 assert.equal(await web.evaluate(k=>JSON.parse(sessionStorage.getItem(k)).cards.length,cache),0);
 const stored=await reader.evaluate(()=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('stam.contract-screens',1);
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result,read=db.transaction('frames').objectStore('frames').count();
   read.onsuccess=()=>{resolve(read.result);db.close();};read.onerror=()=>reject(read.error);
  };
 }));
 assert.equal(stored,0,'An unaccepted offer must stay out of the persistent screen archive');
 const relayed=await reader.evaluate(async()=>{const r=await fetch('/api/screens?after=0',{headers:{Authorization:'Bearer '+sessionStorage.getItem('stam-local-log-pairing')}});return (await r.json()).frames.length;});
 assert.equal(relayed,0,'An unaccepted offer must not be sent to the web');
 // Close directly to ordinary gameplay. The accepted-contract screen is never shown.
 await reader.evaluate(()=>window.closeGameOffer());
 await fs.appendFile(log,line('[Notice] <SHUDEvent_OnNotification> Added notification "'+(ko?'계약 수락: ':'Contract Accepted: ')+title+'" [1] to queue. MissionId: ['+id+'], ObjectiveId: []'));
 await web.waitForFunction(({cache,id})=>JSON.parse(sessionStorage.getItem(cache)).cards.some(c=>c.id===id),{cache,id});
 const raw=await web.evaluate(({cache,id})=>JSON.parse(sessionStorage.getItem(cache)).cards.find(c=>c.id===id),{cache,id});
 releaseOcr();
 assert(!raw.shipments.some(row=>row.from||row.to||row.scu),'Log fixture must leave both ends and the quantity unknown');
 try{
  await web.locator('[data-received-route] [data-route-stop]').first().waitFor({timeout:65000});
 }catch(e){
  console.error('Reader status:',await reader.locator('[role=status]').allTextContents());
  console.error('Reader contract:',await reader.locator('article').allTextContents());
  throw e;
 }
 const stops=await web.locator('[data-route-stop]').evaluateAll(rows=>rows.map(row=>({id:row.dataset.routeStop,text:row.textContent})));
 const visits=stops.map(v=>placeName(v.id,1));
 // The preview can show a departure entry at the same site as the first pickup.
 const tasks=stops.filter(v=>ko?/수거|배송/.test(v.text):/Pickup|Delivery/i.test(v.text));
 assert.deepEqual(tasks.map(v=>placeName(v.id,1)),['Lorville','Gaslight']);
 await web.locator('[data-received-route] button').click();
 const key='stam.control-room.flight.v1';
 await web.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k))?.plan,key);
 const flight=await web.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 assert.deepEqual(flight.draft.jobs.map(j=>j.id),[id]);
 const job=flight.draft.jobs[0];
 assert(job.title.includes(title));
 assert.equal(job.pay,73500);
 assert.equal(job.rewardUnknown,false);
 assert.equal(job.shipments.length,1);
 const row=job.shipments[0];
 assert.deepEqual([row.from,row.to],tasks.map(v=>v.id));
 assert.equal(row.scu,manifest?0:17);
 assert(row.cargo.some(g=>['Hydrogen','수소'].includes(g)));
 const work=flight.plan.visits.flatMap(v=>v.events.filter(e=>e.type==='pickup'||e.type==='delivery'));
 assert.deepEqual(work.map(e=>[e.type,e.missionId]),[['pickup',id],['delivery',id]]);
 if(manifest){
  assert(work.every(e=>e.scu==null||e.scu===0));
  assert.deepEqual(job.reservations||{},{});
  assert.equal(flight.plan.initialPacking.boxes.length,0);
  assert(flight.plan.visits.every(v=>!v.packing.boxes.length));
 }else assert.deepEqual(work.map(e=>e.scu),[17,17]);
 assert(!flight.run?.started);
 console.log(JSON.stringify({source:'synthetic game window and log; real OCR, Navigator relay, web and planner',fixture,language,speed,title,reward:job.pay,visits,item:row.cargo[0],scu:row.scu||null,cards:flight.draft.jobs.length}));
}finally{
 await browser?.close();await bridge?.close();
 // The test creates only its own log inside this fresh temporary directory.
 await fs.unlink(log).catch(e=>{if(e.code!=='ENOENT')throw e;});
 await fs.rmdir(tmp);
}
