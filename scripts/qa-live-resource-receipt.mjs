// Synthetic acceptance and objective updates, never real user logs or server offers.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {startLogService} from '../integration/log/live-server.mjs';
import {placeName} from '../apps/control-room/src/mission-trial.ts';
import locations from '../data/log-location-index.json' with {type:'json'};
import {chooseInitialPartner} from './browser-partner-choice.mjs';
import {mime} from './web-files.mjs';

const [buildDirectory, outputDirectory] = process.argv.slice(2);
if (!outputDirectory) throw Error('Usage: node scripts/qa-live-resource-receipt.mjs <control-room dist> <private results directory>');
const {chromium} = await import(process.env.STAM_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.STAM_PLAYWRIGHT_MODULE) : 'playwright-core');
const dist = path.resolve(buildDirectory);
await fs.mkdir(outputDirectory, {recursive:true});
const run = await fs.mkdtemp(path.join(outputDirectory, 'aluminum-'));
const log = path.join(run,'Game.log');
const ids = ['e0000000-0000-4000-a000-000000000009','e0000000-0000-4000-a000-000000000011'];
const definition = '06e34d56-3f9b-4212-b5aa-afe8964c8367';
const order = '15673386-5207-4e10-b666-1501dc122714';
const template = 'HaulCargo_AToB_RefinedOre_Aluminium_Stanton4_SmallGrade';
const stops = ['Shubin Mining Facility SM0-10','Port Tressler'];
const objects = Object.fromEntries(locations.locations.filter(p=>p.id).map(p=>[p.id,p]));
function marker(id, role, name) {
  const matches = locations.locations.filter(p=>p.system==='stanton' && p.name===name);
  assert.equal(matches.length,1);
  const point = matches[0], parent = objects[point.parentId];
  const [x,y,z] = point.position.map((value,index)=>value-parent.position[index]);
  return '<CLocalMissionPhaseMarker::CreateMarker> missionId ['+id+'], contract ['+template+'], contractDefinitionId['+definition+'], objectiveId ['+role+'_'+order+'_0], zoneHostId [42], position [x: '+x+', y: '+y+', z: '+z+']';
}
let sequence = 0;
function line(text) {
  const at = new Date(Date.UTC(2026,11,4,10,0,sequence++)).toISOString();
  return '<'+at+'> '+text+'\n';
}
const accepted = id=>'<SHUDEvent_OnNotification> Added notification "Contract Accepted: Aluminum freight check" [1] to queue. MissionId: ['+id+']';
const update = (id,scu)=>line('[Notice] <SHUDEvent_OnNotification> Added notification "New Objective: Deliver 0/'+scu+' SCU of Aluminum to '+stops[1]+'" [2] to queue. MissionId: ['+id+'], ObjectiveId: [dropoff_'+order+'_0]');
let initial = line('[CIG] build_version[13220821]');
for (const id of ids) {
  initial += line('[Notice] '+accepted(id))+line('[Notice] '+marker(id,'pickup',stops[0]))+line('[Notice] '+marker(id,'dropoff',stops[1]));
}
await fs.writeFile(log,initial);
const bridge = await startLogService({file:log,webBundle:{async read(url) {
  const file = path.resolve(dist,'.'+(url==='/' ? '/index.html' : url));
  if (!file.startsWith(dist+path.sep)) return null;
  try { return {type:mime(file),body:await fs.readFile(file)}; } catch { return null; }
}}});
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.STAM_CHROME,headless:true,args:[
    '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'
  ]});
  async function openWeb() {
    const ctx = await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
    await ctx.route('**/*',route=>route.request().url().startsWith(bridge.origin+'/') ? route.continue() : route.abort());
    await ctx.addInitScript(token=>sessionStorage.setItem('stam-local-log-pairing',token),bridge.token);
    const page = await ctx.newPage();
    await page.goto(bridge.origin+'/index.html#/mission?lang=en');
    await chooseInitialPartner(page);
    await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('stam.receipt-inbox.v1'))?.cards.length===2);
    return page;
  }
  async function cards(page) {
    const data = await page.evaluate(()=>JSON.parse(sessionStorage.getItem('stam.receipt-inbox.v1')).cards);
    return ids.map(id=>{
      const found = data.filter(c=>c.id===id);
      assert.equal(found.length,1);
      assert.equal(found[0].shipments.length,1);
      const row = found[0].shipments[0];
      const rule = found[0].mission.cargo[0];
      assert.equal(rule._catalog.source,'datacore');
      assert.equal(rule._catalog.id,definition);
      assert.deepEqual(rule._catalog.objectives,[order]);
      assert.deepEqual(rule._quantityBounds,{min:6,max:12,unit:'SCU'});
      const route = [placeName(row.from,1),placeName(row.to,1)];
      assert.deepEqual(route,stops);
      assert.equal(row.cargo[1],'Aluminum');
      return {id,scu:row.scu||null,route,bounds:rule._quantityBounds};
    });
  }
  async function selectAndPlan(page) {
    const boxes = page.locator('.receipt-card').getByRole('checkbox');
    assert.equal(await boxes.count(),2);
    for(const box of await boxes.all()) await box.check();
    await page.locator('.dispatch-launch').click();
    await page.waitForFunction(()=>{const f=JSON.parse(localStorage.getItem('stam.control-room.flight.v1'));return f?.plan&&f.draft.jobs.length===2;});
    const result = await page.evaluate(()=>JSON.parse(localStorage.getItem('stam.control-room.flight.v1')));
    const visits = result.plan.visits.map(v=>placeName(v.locationId,1));
    assert.deepEqual(visits,['Lorville',...stops]);
    const work = result.plan.visits.map(v=>v.events.filter(e=>['pickup','delivery'].includes(e.type))
      .map(({type,missionId,commodity,scu})=>({type,missionId,commodity,scu}))).filter(events=>events.length);
    assert.equal(work.length,2);
    for (const [index, events] of work.entries()) {
      assert.deepEqual(events.map(e=>e.missionId).sort(),[...ids].sort());
      assert(events.every(e=>e.type===(index===0?'pickup':'delivery')));
    }
    const jobs = ids.map(id=>({id,scu:result.draft.jobs.find(j=>j.id===id).shipments[0].scu||null}));
    return {visits,jobs,work};
  }
  const page = await openWeb();
  const before = await cards(page);
  assert.deepEqual(before.map(r=>r.scu),[null,null]);
  const beforePlan = await selectAndPlan(await openWeb());
  assert.deepEqual(beforePlan.jobs.map(r=>r.scu),[null,null]);

  async function waitAmount(id,scu) {
    await page.waitForFunction(({id,scu})=>JSON.parse(sessionStorage.getItem('stam.receipt-inbox.v1'))?.cards.find(c=>c.id===id)?.shipments[0]?.scu===scu,{id,scu});
  }
  await fs.appendFile(log,update(ids[0],9));
  await waitAmount(ids[0],9);
  assert.deepEqual((await cards(page)).map(r=>r.scu),[9,null]);
  await fs.appendFile(log,update(ids[1],11)+update(ids[0],9));
  await waitAmount(ids[1],11);
  const after = await cards(page);
  assert.deepEqual(after.map(r=>r.scu),[9,11]);

  const displayedCards = await page.locator('.receipt-card').allTextContents();
  assert(displayedCards.some(t=>/\b9\s*SCU/i.test(t)));
  assert(displayedCards.some(t=>/\b11\s*SCU/i.test(t)));
  const afterPlan = await selectAndPlan(page);
  assert.deepEqual(afterPlan.jobs.map(r=>r.scu),[9,11]);
  for (const events of afterPlan.work) {
    assert.deepEqual(ids.map(id=>events.find(e=>e.missionId===id).scu),[9,11]);
    assert(events.every(e=>e.commodity==='Aluminum'));
  }
  const summary = {source:'Synthetic log on production Navigator bridge and web. Test-injected stops and instance quantities. No real acceptance.',build:'13220821',definition,order,before,after,beforePlan,afterPlan};
  await fs.writeFile(path.join(run,'result.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify({result:path.join(run,'result.json'),before:before.map(r=>r.scu),after:after.map(r=>r.scu),visits:afterPlan.visits,work:afterPlan.work}));
} finally {
  await browser?.close();
  await bridge.close();
}
