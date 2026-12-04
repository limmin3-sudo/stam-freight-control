import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../data/log-mission-index.json' with {type:'json'};
import bindings from '../data/log-order-groups.json' with {type:'json'};
import liveStops from '../data/live-distinct-stops.json' with {type:'json'};
import liveCrates from '../data/live-crate-orders.json' with {type:'json'};
import {LogEvidence} from '../integration/log/state.mjs';
import {inboxCards} from '../integration/inbox-core.mjs';
import {definitionDraft} from '../mission-catalog.mjs';
import {deliveryNotice,namedCargoGoal,objectivePlaceLookup} from '../objective-text.mjs';

const objective='aa000000-0000-4000-8000-000000000001';
const stamp='<2026-11-19T12:00:00.000Z> [Notice] ';
const notices=(e,id,goal,words)=>e.ingest(stamp+`<SHUDEvent_OnNotification> Added notification "${words}" [42] to queue. missionId: [${id}], ObjectiveId: [${goal}]`);
const places=['Port Alpha','Port Bravo','Port Charlie'].map((name,i)=>({id:String(i+1),name}));

test('a later destination caption resolves a namesake only inside its own marker candidates',async()=>{
 const {objectiveLabelResolver}=await import('../integration/log/cargo-goals.mjs');
 const ports=[{id:'A',name:'Stanton Gateway'},{id:'B',name:'Nyx Gateway'},{id:'C',name:'Stanton Gateway'}];
 const name=objectivePlaceLookup(ports),goal={objectiveId:'dropoff_0',label:'스탠턴 게이트웨이'};
 const marker={objectiveId:goal.objectiveId,candidateIds:['A','B']};
 assert.equal(name(goal.label),'');
 const resolve=goals=>objectiveLabelResolver(name,goals,[marker]);
 assert.equal(resolve([goal])(goal.objectiveId,goal.label),'A');
 assert.equal(resolve([goal])('dropoff_1',goal.label),'');
 assert.equal(resolve([goal,{...goal,objectiveId:'dropoff_1'}])(goal.objectiveId,goal.label),'');
 assert.equal(resolve([goal])(goal.objectiveId,''),'');
});

test('LIVE Ruin delivery replay keeps one card and its separate 144 and 30 SCU quotas',async()=>{
 const {locationIndex}=await import('../integration/log/locations.mjs');
 const {default:data}=await import('../data/log-location-index.json',{with:{type:'json'}});
 const locations=data.locations.filter(p=>p.id).map(p=>({...p,uuid:p.id,id:p.system+':'+p.id}));
 const index=locationIndex(data),log=new LogEvidence({locations:index});
 const definition='778a8d73-2c02-4ac0-b8e6-de8088cc65d9',token='2a16b664-958f-4a08-8978-b5ee55aa17d4';
 const id=objective,source={input:'replay',generation:1},goal=(role,i)=>role+'_'+token+'_'+i;
 log.ingest('<2026-12-01T10:00:00.000Z> [CIG] build_version[13220821]',source);
 for(const [obj,pos] of [[goal('pickup',0),[-315346.452214,302409.057066,-100477.857041]],
   [goal('dropoff',1),[-25440591.121126,-23932605.059600,-10765064.143322]],
   [goal('dropoff',0),[-19162.107349,-37842.049299,6727.802807]]]){
  log.ingest(stamp+`<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [Test_CargoHauling_SingleToMulti2], contractDefinitionId[${definition}], objectiveId [${obj}], zoneHostId [11], position [x: ${pos[0]}, y: ${pos[1]}, z: ${pos[2]}]`,source);
 }
 notices(log,id,'','의뢰 수락: 여러 곳에 배송 · 회원 등급 · 중간 물량 운송 화물');
 const cards=()=>inboxCards(log.snapshot(),locations,index,catalog).cards;
 assert.equal(cards()[0].observedStops,undefined);
 for(let pass=0;pass<2;pass++){
  notices(log,id,goal('dropoff',0),'새로운 목표: 0/144 SCU의 폐기물를 스탠턴 게이트웨이에 전달하세요:');
  notices(log,id,goal('dropoff',1),'새로운 목표: 24/30 SCU의 폐기물를 피로 VI의 L4 라그랑주에 위치한 더들리 앤 딸들에 전달하세요:');
 }
 const [card]=cards();assert.equal(cards().length,1);assert.equal(card.id,id);
 const port=id=>locations.find(p=>p.id===id)?.name;
 assert.deepEqual(card.rows.map(r=>[port(r.pickupId),port(r.dropoffId),Number(r.scu)]).sort((a,b)=>a[2]-b[2]),
  [['Ruin Station','Dudley & Daughters',30],['Ruin Station','Stanton Gateway',144]]);
});

test('distinct freight stops resolve both overlapping gateways without inventing a per-order allocation',()=>{
 const definitionId='fb0bb443-95a7-4425-9cd6-0275c113e8bc',token='605d0388-4d9f-4e18-bc46-e99c43df1b10';
 const ports=['Nyx Gateway','Stanton Gateway','Ruin Station'].map((name,i)=>({id:String(i+1),name,basis:'jump-point-relative'}));
 const index={match:([v])=>({status:v?'coordinate-match':'ambiguous',candidates:v?[ports[2]]:ports.slice(0,2)})};
 function project({build='13220821',host='22',file='current',definition=definitionId,includeSecond=true}={}){
  const event=(role,slot,zoneHostId,input)=>({role,objectiveId:role+'_'+token+'_'+slot,zoneHostId,position:[Number(role==='dropoff'),0,0],source:{input,generation:1}});
  const markerObservations=[event('pickup',0,'21','current'),event('dropoff',0,'23','current')];
  if(includeSecond)markerObservations.push(event('pickup',1,host,file));
  return inboxCards({contracts:[{missionId:objective,definitionId:definition,gameBuild:{status:'known',value:build},
   acceptanceObservations:[{actor:'self'}],markerObservations}]},ports,index).cards[0];
 }
 assert.deepEqual(project().observedStops,{pickup:['1','2'],dropoff:['3']});
 assert.deepEqual(project().rows,[]);
 for(const args of [{host:'0'},{host:'21'},{file:'old'},{build:'999'},{definition:objective},{includeSecond:false}]){
  assert.equal(project(args).observedStops,undefined);
 }
});

test('all currently released definitions keep separate receipts and their freight orders even if a marker lacks coordinates',()=>{
 const evidence=new LogEvidence(),expected=new Map();
 for(const [i,d] of catalog.definitions.entries()){
  if(!d.released||d.notForRelease)continue;
  const id='aa000000-0000-4000-8000-'+String(i).padStart(12,'0');
  notices(evidence,id,'','계약 수락 ： 같은 제목');
  evidence.ingest(stamp+`<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [New_Template], contractDefinitionId[${d.id}], objectiveId [pickup_test_0]`);
  expected.set(id,d);
 }
 const {cards}=inboxCards(evidence.snapshot(),[],null,catalog);
 assert.equal(cards.length,expected.size);
 for(const c of cards){
  const d=expected.get(c.id);
  assert.equal(c.observedDefinitionId,d.id);
  assert.deepEqual(c.rows.map(r=>r.commodity),d.rules.sourceConflict?[]:d.rules.orders.filter(o=>['Resource','Entity','MissionItem'].includes(o.kind)&&o.name).map(o=>o.name));
 }
});

for(const [build,profiles] of [[bindings.build,bindings.definitions],[liveStops.build,liveStops.orderGroups]]){
test('every verified group binds the correct items to its observed stop on build '+build,()=>{
 for(const [definitionId,p] of Object.entries(profiles)){
  for(const role of ['pickup','dropoff']){
   for(const group of new Set(p[role].filter(Boolean))){
    const slot=p[role].indexOf(group);
    const c={definitionId,gameBuild:{status:'known',value:build}};
    const d=definitionDraft(c,[],catalog,null,{markers:[{role,objectiveId:role+'_'+p.objective+'_'+slot,pointId:'observed'}]});
    for(const [i,g] of p[role].entries())if(g)assert.equal(d.rows[i][role+'Id'],g===group?'observed':'',definitionId+' '+role+' '+i);
   }
  }
 }
});
}

test('the two three-item delivery groups occupy marker slots 0 and 3 on LIVE',()=>{
 const definitionId='461d27cf-9431-4391-89e9-288b3a424385';
 const group=liveStops.orderGroups[definitionId];
 assert.match(liveStops.profiles[liveStops.definitions[definitionId]],/ dropoff\/0\/3$/);
 const markers=[0,3].map((slot,i)=>({role:'dropoff',objectiveId:'dropoff_'+group.objective+'_'+slot,pointId:['beach','mesa'][i]}));
 const project=(build,list)=>definitionDraft({definitionId,gameBuild:{status:'known',value:build}},[],catalog,null,{markers:list});
 assert.deepEqual(project(liveStops.build,markers).rows.map(r=>[r.dropoffId,r.scu]),
  [['beach',32],['beach',32],['beach',20],['mesa',32],['mesa',32],['mesa',20]]);
 assert.ok(!project('99999999',markers)?.rows.some(r=>r.dropoffId==='mesa'));
});

test('a Covalex Delivery Pilot receipt gets fixed full crates and only its observed stops',()=>{
 const definitionId='3a4eb649-a0ca-459f-ac38-c550ef29159e', title='Covalex delivery';
 const {objective}=liveCrates.profiles[liveCrates.definitions[definitionId]];
 const marker=(role,pointId)=>({role,pointId,objectiveId:role+'_'+objective+'_0'});
 const draft=(build,markers)=>definitionDraft({definitionId,title,gameBuild:{status:'known',value:build}},
  [],catalog,null,{markers});
 const receipt=draft(liveCrates.build,[marker('pickup','source')]);
 assert.equal(receipt.source,'datacore');
 assert.deepEqual(receipt.rows.map(r=>[r.commodity,r.pickupId,r.dropoffId,r.scu,r.maxBoxSize]),
  [['MedGel','source','',1,1],['Medical Supplies','source','',1,1],['Processed Food','source','',1,1]]);
 assert.deepEqual(draft(liveCrates.build,[marker('pickup','source'),marker('dropoff','destination')]).rows.map(r=>r.dropoffId),
  ['destination','destination','destination']);
 assert.equal(draft('99999999',[]),null);
});

test('same-build broker resource bounds reach the receipt and keep the two destination orders distinct',()=>{
 const definitionId='05b77939-c3b0-4c2e-bb7e-77379f548ea6',token='2c480515-accc-4f08-8943-7dd18e6f18ed';
 const markers=[
  {role:'pickup',objectiveId:'pickup_'+token+'_0',pointId:'source'},
  {role:'dropoff',objectiveId:'dropoff_'+token+'_1',pointId:'second'}
 ];
 const project=(build,observations)=>definitionDraft({definitionId,gameBuild:{status:'known',value:build}},
  [],catalog,null,{markers:observations});
 const receipt=project('13220821',markers);
 assert.equal(receipt.source,'datacore');
 assert.deepEqual(receipt.rows.map(r=>[r.commodity,r.pickupId,r.dropoffId,r.scu,r._quantityBounds]),
  [['Aluminum','source','','',{min:3,max:6,unit:'SCU'}],['Aluminum','source','second','',{min:3,max:6,unit:'SCU'}]]);
 assert.deepEqual(project('13220821',[...markers,{role:'dropoff',objectiveId:'dropoff_'+token+'_0',pointId:'first'}])
  .rows.map(r=>r.dropoffId),['first','second']);
 assert.equal(project('99999999',markers),null);
});

test('an anonymous resource pool is named by the accepted definition and awaits its delivery counter',()=>{
 const definitionId='0366d1ca-40fc-41af-a6bf-a335fe4b51e4',token='40f05bec-6022-4463-b75f-ea9c795befc1';
 const c={definitionId,missionId:objective,gameBuild:{status:'known',value:'13220821'},
  acceptanceObservations:[{actor:'self'}]};
 const project=more=>inboxCards({contracts:[{...c,...more}]},places,null,catalog).cards[0];
 const row=card=>card.rows.find(r=>r.commodity==='Neon');
 assert.equal(row(project({})).scu,'');
 assert.deepEqual(row(project({}))._catalog.objectives,[token]);
 const goal={objectiveId:'dropoff_'+token+'_2',total:2,unit:'SCU',notification:'New Objective: Deliver 0/2 SCU of Neon to Port Bravo'};
 const updated=project({quantityObservations:[goal]});
 assert.equal(row(updated).scu,2);
 assert.equal(updated.rows.filter(r=>r.commodity==='Neon').length,1);
});

test('a fixed resource order outside the board list keeps its DataCore name and exact quota',()=>{
 const draft=definitionDraft({definitionId:'44cdae98-2ad6-4efe-8e27-d2bcadf4caf8',
  gameBuild:{status:'known',value:'13220821'}},[],catalog,null);
 assert.deepEqual(draft.rows.map(r=>[r.commodity,r.scu]),[
  ['Ship Decoy Countermeasures',128],['Ship Ammunition - Size 4',96],['Medical Supplies',96]
 ]);
});

test('uncounted pickups and deliveries join by mission and order, independent of language, replay and arrival order',()=>{
 const e=new LogEvidence();
 const goal=(role,i)=>role+'_'+objective+'_'+i;
 for(const id of ['bb000000-0000-4000-8000-000000000001','cc000000-0000-4000-8000-000000000001']){
  notices(e,id,goal('dropoff',1),'목표 달성: Port Charlie에 물 전달:');
  notices(e,id,goal('pickup',1),'새로운 목표: Port Bravo에서 물 수령:');
  notices(e,id,goal('dropoff',0),'New Objective: Deliver Water to Port Bravo');
  notices(e,id,goal('pickup',0),'New Objective: Collect Water from Port Alpha');
  notices(e,id,goal('pickup',0),'New Objective: Collect Water from Port Alpha');
  notices(e,id,'','Contract Accepted: Support');
 }
 const {cards}=inboxCards(e.snapshot(),places);
 assert.equal(cards.length,2);
 for(const c of cards)assert.deepEqual(c.rows.map(r=>[r.pickupId,r.dropoffId,r.scu]).sort(),[['1','2',''],['2','3','']]);
});

test('LIVE Korean courier objective captions supply both stops without a coordinate marker',()=>{
 const e=new LogEvidence(),id='bb000000-0000-4000-8000-000000000001';
 const goal=role=>role+'_'+objective+'_0';
 notices(e,id,'','의뢰 수락: 택배');
 notices(e,id,goal('dropoff'),'새로운 목표: 수소를 Port Charlie로 배송하세요.');
 notices(e,id,goal('pickup'),'새로운 목표: 수소 수거 · 위치: Port Bravo');
 const [card]=inboxCards(e.snapshot(),places).cards;
 assert.deepEqual(card.rows.map(r=>[r.commodity,r.pickupId,r.dropoffId,r.scu]),[['Hydrogen','2','3','']]);
 for (const text of ['수소를 Port Bravo에서 수거하세요.','수소를 Port Bravo에서 수집하세요.','Pick Up Hydrogen At Port Bravo']) {
  assert.deepEqual(namedCargoGoal(text),{role:'pickup',commodity:'Hydrogen',place:'Port Bravo'});
 }
 for (const text of ['수소를 Port Charlie에 배송하세요.','수소 에서 Port Charlie 에 배송 드롭오프','Drop Off Hydrogen At Port Charlie']) {
  assert.deepEqual(namedCargoGoal(text),{role:'dropoff',commodity:'Hydrogen',place:'Port Charlie'});
 }
 assert.equal(namedCargoGoal('새로운 목표: 복귀하세요:'),null);
 assert.equal(namedCargoGoal('새로운 목표: 수소 수거 · 위치: ~mission(Location)'),null);
});

test('LIVE Korean native resource quota joins the observed pickup and named destination',()=>{
 const e=new LogEvidence(),id='bb000000-0000-4000-8000-000000000001';
 notices(e,id,'','의뢰 수락: 수송');
 notices(e,id,'pickup_'+objective+'_0','새로운 목표: 수소를 Port Alpha에서 수집하세요.');
 notices(e,id,'dropoff_'+objective+'_0','새로운 목표: 납품: 2/7 SCU · 화물: 수소 · 목적지: Port Charlie.');
 const [card]=inboxCards(e.snapshot(),places).cards;
 assert.deepEqual(card.rows.map(r=>[r.commodity,r.pickupId,r.dropoffId,r.scu]),[['Hydrogen','1','3',7]]);
 assert.equal(deliveryNotice('납품: 0/7 SCU · 화물: 수소 · 목적지: ~mission(Destination)'),null);
});

test('different exact stations retain their own codes and conflicting names never choose a clinic',()=>{
 const lookup=objectivePlaceLookup([{name:'HUR-L3 Thundering Express Station',id:'station'},{name:'HUR-L3 Thundering Express Station Clinic',id:'clinic'}]);
 assert.equal(lookup('HUR-L3 썬더링 익스프레스 스테이션 [Thundering Express]'),'station');
 assert.equal(lookup('MIC-L3 썬더링 익스프레스 스테이션 [Thundering Express]'),'');
});

test('DataBank-only stops reach the same receipt as HUD acceptance without a cargo counter or a known template',()=>{
 const e=new LogEvidence(),id='bb000000-0000-4000-8000-000000000001';
 notices(e,id,'','Contract Accepted: Unknown freight contract');
 for(const [role,slot] of [['pickup',0],['pickup',1],['dropoff',2]]){
  const pos=slot+1;
  e.ingest(stamp+`<CObjectiveMarkerComponent::AddToPlayerDataBank> Marker[9] - Added to DataBank of Player: Pilot[123] - ZonePos: x: ${pos}, y: 1, z: 1, missionId[${id}], objectiveId[${role}_${objective}_${slot}]`);
 }
 const index={match:([pos])=>({status:'coordinate-match',candidates:[places[pos-1]]})};
 const [card]=inboxCards(e.snapshot(),places,index).cards;
 assert.deepEqual(card.observedStops,{pickup:['1','2'],dropoff:['3']});
 assert.deepEqual(card.rows,[]);
});

test('Lagrange frames resolve orbital stations by their measured three-dimensional offset',async()=>{
 const {locationIndex}=await import('../integration/log/locations.mjs');
 const {default:data}=await import('../data/log-location-index.json',{with:{type:'json'}});
 const index=locationIndex(data);
 for(const [station,frame] of [['Checkmate','PYR2 L4'],['Patch City','PYR3 L3'],['Gaslight','PYR5 L2'],['HUR-L3 Thundering Express Station','HUR L3']]){
  const p=data.locations.find(x=>x.name===station),f=data.locations.find(x=>x.name===frame);
  const pos=p.position.map((v,i)=>v-f.position[i]);
  const result=index.match(pos);assert.equal(result.status,'coordinate-match');
  assert.equal(result.candidates[0].id,p.id);
  assert.equal(index.match([pos[0]+3,...pos.slice(1)]).status,'unmatched');
 }
});

test('explicit direct acceptance itinerary works without markers, shipment rows or volume',()=>{
 const e=new LogEvidence(),id='bb000000-0000-4000-8000-000000000001';
 notices(e,id,'','Contract Accepted: Direct Cargo | Port Alpha > Port Charlie [50 Rep]');
 const [card]=inboxCards(e.snapshot(),places).cards;
 assert.deepEqual(card.observedStops,{pickup:['1'],dropoff:['3']});
 assert.equal(card.rows.length,0);
});

test('counted pickup text can provide the origin before a localised delivery counter arrives',()=>{
 const e=new LogEvidence(),id='bb000000-0000-4000-8000-000000000001';
 notices(e,id,'','Contract Accepted: Seasonal shipment');
 notices(e,id,'pickup_'+objective+'_0','New Objective: Collect 0/9 SCU of Hydrogen from Port Bravo');
 notices(e,id,'dropoff_'+objective+'_0','새로운 목표: Port Alpha에 수소 0/9 SCU 전달');
 const [card]=inboxCards(e.snapshot(),places).cards;
 assert.deepEqual(card.rows.map(r=>[r.pickupId,r.dropoffId,r.scu]),[['2','1',9]]);
});

test('a known pickup and delivery do not hide a second unresolved pickup', () => {
 const evidence = new LogEvidence();
 const id = 'bb000000-0000-4000-8000-000000000001';
 notices(evidence, id, '', 'Contract Accepted: Unknown freight contract');
 for (const [role, slot] of [['pickup', 0], ['pickup', 1], ['dropoff', 2]]) {
  evidence.ingest(stamp + `<CObjectiveMarkerComponent::AddToPlayerDataBank> Marker[9] - Added to DataBank of Player: Pilot[123] - ZonePos: x: ${slot + 1}, y: 1, z: 1, missionId[${id}], objectiveId[${role}_${objective}_${slot}]`);
 }
 const index = {match: ([position]) => position === 2
  ? {status: 'unmatched', candidates: []}
  : {status: 'coordinate-match', candidates: [places[position - 1]]}};
 assert.equal(inboxCards(evidence.snapshot(), places, index).cards[0].observedStops, undefined);
 notices(evidence, id, 'pickup_' + objective + '_1', 'New Objective: Collect Hydrogen from Port Bravo');
 assert.deepEqual(inboxCards(evidence.snapshot(), places, index).cards[0].observedStops, {pickup: ['1', '2'], dropoff: ['3']});
});

test('a gateway pickup is resolved by its own completion and recent inventory in the same log', async () => {
 const {locationIndex} = await import('../integration/log/locations.mjs');
 const {default: data} = await import('../data/log-location-index.json', {with: {type: 'json'}});
 const index = locationIndex(data);
 const point = name => data.locations.find(p => p.system === 'pyro' && p.name === name);
 const offset = (name, parent) => point(name).position.map((v, i) => v - point(parent).position[i]);
 const gateway = offset('Stanton Gateway', 'Pyro-Stanton Jump Point');
 assert.deepEqual(index.match(gateway).candidates.map(p => p.name).sort(), ['Nyx Gateway', 'Stanton Gateway']);
 const id = 'bb000000-0000-4000-8000-000000000001';
 const definition = 'bb000000-0000-4000-8000-000000000002';
 const pickup = 'pickup_' + objective + '_0';
 const evidence = new LogEvidence();
 notices(evidence, id, '', 'Contract Accepted: Unknown freight contract');
 for (const [goal, pos] of [[pickup, gateway], ['dropoff_' + objective + '_0', offset('Ruin Station', 'Terminus')]]) {
  evidence.ingest(stamp + `<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [Other_CargoHauling_Direct], contractDefinitionId[${definition}], objectiveId [${goal}], zoneHostId [12], position [x: ${pos[0]}, y: ${pos[1]}, z: ${pos[2]}]`, {file: 'current.log'});
 }
 const receipt = () => inboxCards(evidence.snapshot(), [point('Ruin Station'), point('Stanton Gateway')], index).cards[0];
 const inventory = (seconds, file) => evidence.ingest(`<2026-11-19T12:00:${seconds}.000Z> [Notice] <RequestLocationInventory> Player[Pilot] requested inventory for Location[RR_JP_PyroStanton]`, {file});
 inventory('15', 'other.log');
 inventory('25', 'current.log');
 assert.equal(receipt().observedStops, undefined);
 evidence.ingest(`<2026-11-19T12:00:32.000Z> [Notice] <ObjectiveUpserted> Received ObjectiveUpserted push message for: mission_id ${id} - objective_id ${pickup} - state MISSION_OBJECTIVE_STATE_COMPLETED - created 0 - flags=ShowInLog|`, {file: 'current.log'});
 assert.equal(receipt().observedStops, undefined);
 inventory('15', 'current.log');
 assert.deepEqual(receipt().observedStops, {pickup: [point('Stanton Gateway').id], dropoff: [point('Ruin Station').id]});
 evidence.ingest('<2026-11-19T12:00:28.000Z> [Notice] <RequestLocationInventory> Player[Pilot] requested inventory for Location[RR_JP_PyroNyx]', {file: 'current.log'});
 assert.equal(receipt().observedStops, undefined);
});

test('duplicate labels preserve separate objective markers and their assigned quantities', () => {
 const id = 'bb000000-0000-4000-8000-000000000011';
 const definition = 'bb000000-0000-4000-8000-000000000012';
 const evidence = new LogEvidence();
 const ports = [...places.slice(0, 2), {id: '3', name: 'Nyx Gateway'}];
 const index = {match: ([x]) => ({status: 'coordinate-match', candidates: [ports[x - 1]]})};
 notices(evidence, id, '', 'Contract Accepted: Multi-stop freight');
 for (const [role, slot, x] of [['pickup', 0, 1], ['dropoff', 0, 2], ['dropoff', 1, 3]]) {
  evidence.ingest(stamp + `<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [Other_CargoHauling_SingleToMulti2], contractDefinitionId[${definition}], objectiveId [${role}_${objective}_${slot}], zoneHostId [${x}], position [x: ${x}, y: 1, z: 1]`);
 }
 const current = () => inboxCards(evidence.snapshot(), ports, index).cards[0];
 notices(evidence, id, 'dropoff_' + objective + '_1', 'New Objective: Deliver 0/15 SCU of Waste to Port Bravo');
 assert.equal(current().conflict, true, 'one conflicting display name cannot determine the stop');
 notices(evidence, id, 'dropoff_' + objective + '_0', 'New Objective: Deliver 0/10 SCU of Waste to Port Bravo');
 const card = current();
 assert.equal(card.conflict, false);
 assert.deepEqual(card.rows.map(r => [r.pickupId, r.dropoffId, r.scu]).sort(), [['1','2',10], ['1','3',15]]);
});

test('the duplicate gateway label remains unassigned until corroboration identifies the delivery', () => {
 const id = 'bb000000-0000-4000-8000-000000000013';
 const definition = 'bb000000-0000-4000-8000-000000000014';
 const source = {file: 'current.log'};
 const proofPoint = (id, name) => ({id, name, basis: 'jump-point-relative'});
 const ports = [places[0], proofPoint('2','Stanton Gateway'), proofPoint('3','Nyx Gateway')];
 const evidence = new LogEvidence();
 const objectives = [`pickup_${objective}_0`, `dropoff_${objective}_0`, `dropoff_${objective}_1`];
 const index = {match: ([x]) => x === 3
  ? {status: 'ambiguous', candidates: ports.slice(1)}
  : {status: 'coordinate-match', candidates: [ports[x - 1]]}};
 notices(evidence, id, '', 'Contract Accepted: Multi-stop freight');
 for (const [i, goal] of objectives.entries()) {
  evidence.ingest(stamp + `<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [Other_CargoHauling_SingleToMulti2], contractDefinitionId[${definition}], objectiveId [${goal}], zoneHostId [${i + 1}], position [x: ${i + 1}, y: 1, z: 1]`, source);
 }
 notices(evidence, id, objectives[1], 'New Objective: Deliver 0/10 SCU of Waste to Stanton Gateway');
 notices(evidence, id, objectives[2], 'New Objective: Deliver 0/15 SCU of Waste to Stanton Gateway');
 const current = () => inboxCards(evidence.snapshot(), ports, index).cards[0];
 assert.equal(current().rows.find(r => r.scu === 15).dropoffId, '');
 assert.equal(current().observedStops, undefined);
 const inventory = seconds => evidence.ingest(`<2026-11-29T12:00:${seconds}.000Z> [Notice] <RequestLocationInventory> Player[Pilot] requested inventory for Location[RR_JP_PyroNyx]`, source);
 inventory('20');
 evidence.ingest(`<2026-11-29T12:00:32.000Z> [Notice] <ObjectiveUpserted> Received ObjectiveUpserted push message for: mission_id ${id} - objective_id ${objectives[2]} - state MISSION_OBJECTIVE_STATE_COMPLETED - created 0 - flags=ShowInLog|`, source);
 assert.equal(current().rows.find(r => r.scu === 15).dropoffId, '');
 inventory('34');
 assert.equal(current().conflict, false);
 assert.deepEqual(current().rows.map(r => [r.dropoffId, r.scu]).sort(), [['2',10], ['3',15]]);
});
