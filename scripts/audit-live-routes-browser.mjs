// Local QA only. Log prefixes and instance IDs stay in the analyst's private output.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseLogLine} from '../integration/log/parser.mjs';
import {identityResolver} from '../integration/log/participation.mjs';
import {placeName} from '../apps/control-room/src/mission-trial.ts';
import {auditShipmentFields} from './audit-live-receipts.mjs';
import {chooseInitialPartner} from './browser-partner-choice.mjs';
import {mime} from './web-files.mjs';

const [reportFile,live,privateOut,workers='4']=process.argv.slice(2);
if(!privateOut)throw Error('Usage: node scripts/audit-live-routes-browser.mjs <evidence.json or receipt report> <LIVE> <private output> [workers]');
const {chromium}=process.env.STAM_PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.STAM_PLAYWRIGHT_MODULE)):await import('playwright-core');
const {receipts}=JSON.parse(await fs.readFile(reportFile,'utf8'));
const dist=path.resolve('apps/control-room/dist'),cache=new Map(),trials=[];
await fs.mkdir(privateOut,{recursive:true});
const workspace=await fs.mkdtemp(path.join(privateOut,'prefixes-'));
const stamp=line=>line.match(/^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)>/)?.[1];
for(const [file,group] of Map.groupBy(receipts,r=>r.acceptedAtLine.split(' #')[0])){
  const source=await fs.readFile(path.join(live,file==='Game.log'?'':'logbackups',file),'utf8');
  const lines=source.split(/\n/),offsets=[0],times=[],events=new Map(),identities=[];
  for(const [i,line] of lines.entries()){
    offsets.push(offsets[i]+line.length+1);
    times.push(stamp(line));
    const {event}=parseLogLine(line.trimEnd(),{input:file,line:i+1});
    if(event?.type==='local-character-observed')identities.push(event);
    if(!event?.missionId)continue;
    if(!events.has(event.missionId))events.set(event.missionId,[]);
    events.get(event.missionId).push(event);
  }
  const identity=identityResolver(identities);
  for(const receipt of group){
    const n=Number(receipt.acceptedAtLine.split(' #')[1]);
    const confirmation=parseLogLine(lines[n-1].trimEnd(),{input:file,line:n}).event;
    assert(confirmation?.missionId&&confirmation.at===receipt.acceptedAt,'Wrong input or stale receipt report');
    const id=confirmation.missionId;
    // Stop before the target's own terminal record, even if the next event has the same millisecond.
    const terminal=events.get(id).find(e=>e.type==='participant-left'&&identity.actor(e)==='self'||
      e.type==='ended'&&identity.actor(e)!=='other'||e.type==='terminal-notice-observed'||
      e.type==='mission-state-observed'&&['MISSION_STATE_COMPLETED','MISSION_STATE_FAILED'].includes(e.state));
    for(const phase of ['accepted','lastActive']){
      const expect=receipt[phase],next=times.findIndex(t=>t&&t>expect.until);
      const limit=Math.min(next<0?lines.length:next,terminal?terminal.source.line-1:lines.length);
      assert(limit>=n,'Cutoff precedes acceptance');
      const previous=trials.at(-1);
      if(previous?.id===id&&previous.limit===limit){
        assert.deepEqual(previous.expect.rows,expect.rows);assert.deepEqual(previous.expect.visits,expect.visits);
        assert.equal(previous.expect.status,expect.status);
        previous.phases.push(phase);
      }else trials.push({source,limit,end:offsets[limit],expect,id,sample:receipt.sample,phases:[phase]});
    }
  }
}
const server=http.createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const target=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));
    if(req.method!=='GET'||!target.startsWith(dist+path.sep))throw Error();
    if(!cache.has(target))cache.set(target,await fs.readFile(target));
    const type=mime(target)||(target.endsWith('.ttf')?'font/ttf':'application/octet-stream');
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'public,max-age=86400','Content-Security-Policy':"connect-src 'self' blob: data:; object-src 'none'"}).end(cache.get(target));
  }catch{res.writeHead(404).end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const base='http://127.0.0.1:'+server.address().port;
let browser;
const results=[];
try{
  browser=await chromium.launch({executablePath:process.env.STAM_CHROME,headless:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',...(process.env.STAM_QA_CAPTURE==='1'?['--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
  console.log(trials.length,'distinct target/file-prefix pairs,',receipts.length*2,'checkpoints');
  const selection=process.env.STAM_QA_SAMPLE;
  const queue=trials.filter(t=>!selection||t.sample===selection);
  async function worker(i){
    const folder=path.join(workspace,String(i));await fs.mkdir(folder);
    const log=path.join(folder,'Game.log'),ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
    await ctx.addInitScript(()=>{localStorage.clear();sessionStorage.clear();});
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    if(process.env.STAM_QA_CAPTURE==='1')page.on('console',message=>{
      if(message.type()==='error')console.log(message.text().slice(0,300));
    });
    if(process.env.STAM_QA_CAPTURE==='1')page.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname.slice(0,160));});
    for(let t=queue.shift();t;t=queue.shift()){
      const result={id:t.id,sample:t.sample,status:t.expect.status,ok:false};
      try{
        await fs.writeFile(log,t.source.slice(0,t.end));
        await page.goto(base+'/index.html#/mission?lang=ko',{waitUntil:'domcontentloaded'});await chooseInitialPartner(page);
        await page.locator('input[accept=".log"]').setInputFiles(log);
        await page.waitForFunction(id=>JSON.parse(sessionStorage.getItem('stam.receipt-inbox.v1'))?.cards?.some(c=>c.id===id),t.id,{timeout:20000});
        const {card,position}=await page.evaluate(id=>{
          const cards=JSON.parse(sessionStorage.getItem('stam.receipt-inbox.v1')).cards.filter(c=>c.state!=='ended');
          return {card:cards.find(c=>c.id===id),position:cards.findIndex(c=>c.id===id)};
        },t.id);
        assert(card);
        assert.deepEqual(card.shipments.map(auditShipmentFields),t.expect.rows.map(r=>r.values));
        const box=page.locator('.receipt-card').nth(position).getByRole('checkbox');
        await box.waitFor();
        const launch=page.locator('.dispatch-launch');
        if(result.status==='planned'){
          assert(await box.isEnabled());await box.check();await launch.click();
          await page.waitForFunction(id=>{const f=JSON.parse(localStorage.getItem('stam.control-room.flight.v1'));return f?.plan&&f.draft.jobs.length===1&&f.draft.jobs[0].id===id;},t.id,{timeout:15000});
          const visits=await page.evaluate(()=>JSON.parse(localStorage.getItem('stam.control-room.flight.v1')).plan.visits);
          assert.deepEqual(visits.map(v=>placeName(v.locationId,1)),t.expect.visits);
          const jobs=visits.flatMap(v=>v.events.filter(e=>e.type==='pickup'||e.type==='delivery').map(e=>e.missionId));
          assert(jobs.length>=2&&jobs.every(id=>id===t.id));
          if(selection&&process.env.STAM_QA_CAPTURE==='1'&&t.phases.includes('lastActive')){
            const plan=await page.evaluate(()=>JSON.parse(localStorage.getItem('stam.control-room.flight.v1')).plan);
            const index=visits.findIndex(v=>v.events.some(e=>e.type==='delivery'));
            for(const [locale,n] of [['ko',0],['en',1]]){
              const cargo=visits[index].events.filter(e=>['pickup','delivery'].includes(e.type)).map(e=>{
                const row=card.shipments.find(s=>s.id===e.shipmentId)||card.shipments.find(s=>s.cargo[1]===e.commodity);
                return {item:row?.cargo[n]??e.commodity,action:e.type,scu:e.pickupQuantityUnknown?null:e.scu};
              });
              const route=visits.slice(index,index+3).map(v=>placeName(v.locationId,n));
              const display={mode:'flight',language:locale,lines:route,step:'delivery',stepId:'00000000-0000-4000-8000-000000000001',
                navigation:{destination:route[0],route,cargo,ship:plan.ship.name,shipArt:'',extra:0,finished:false,visitNumber:index+1,visitCount:visits.length}};
              await fs.writeFile(path.join(privateOut,selection+'-'+locale+'.json'),JSON.stringify({type:'display',display}));
            }
            await page.setViewportSize({width:1440,height:900});
            await page.evaluate(()=>{location.hash='#/map?lang=ko';});
            await page.locator('.navigation-chart[data-ready="true"] canvas[data-settled="true"]').waitFor({timeout:45000});await page.evaluate(()=>document.fonts.ready);
            await page.screenshot({path:path.join(privateOut,selection+'-route.png')});
          }
        }else{assert.equal(result.status,'needsStops');assert(await box.isDisabled());assert(await launch.isDisabled());}
        result.ok=true;
      }catch(error){result.error=String(error.message).slice(0,450);console.log('FAIL',t.sample,t.phases,result.error);}
      for(const phase of t.phases)results.push({...result,phase});
      if(results.length%30===0)console.log('checked',results.length);
      await page.goto('about:blank');
    }
    await ctx.close();
  }
  await Promise.all(Array.from({length:Number(workers)},(_,i)=>worker(i)));
  await fs.writeFile(path.join(privateOut,selection?'sample-'+selection+'.json':'browser-results.json'),JSON.stringify(results));
  for(const phase of ['accepted','lastActive']){
    const rows=results.filter(r=>r.phase===phase);
    console.log(phase,{planned:rows.filter(r=>r.ok&&r.status==='planned').length,blocked:rows.filter(r=>r.ok&&r.status==='needsStops').length,failed:rows.filter(r=>!r.ok).length});
  }
  assert(results.length&&(selection||results.length===receipts.length*2)&&results.every(r=>r.ok));
}finally{
  await browser?.close();await new Promise(resolve=>server.close(resolve));
  await fs.rm(workspace,{recursive:true,force:true});
}
