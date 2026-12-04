import test from 'node:test';import assert from 'node:assert/strict';
import {planRoute,makeShipments} from '../engine.mjs';
import {missionSCU,quantitiesReady} from '../delivery-totals.mjs';
import {cardReady,cardCertainty,InboxSelection,withDeliveryTotal,withObservedDeliveryTotals} from '../integration/inbox-core.mjs';
import {LogEvidence} from '../integration/log/state.mjs';
import {projectReceipts} from '../integration/log/project-receipts.mjs';
import parcels from '../data/live-parcel-orders.json' with {type:'json'};
import {readFileSync} from 'node:fs';
const locations=['p1','p2','q','d','e'].map((id,i)=>({id,name:id,system:'stanton',type:'Manmade',position:[i*10000,0,0]})),data={locations,jumps:[]},ship={id:'reservation-test',name:'32 SCU test hold',grids:[{w:8,h:2,l:2,x:0,y:0,z:0,maxBoxSize:32}]};
const pool=(id='pool',total=22)=>({id,title:'Delivery total',cargo:['p1','p2'].map(pickupId=>({commodity:'Aluminum',scu:16,_scuEstimated:true,_quantityBounds:{unit:'SCU',min:1,max:16},maxBoxSize:4,_maxBoxSource:'wiki',pickupId,dropoffId:'d',boxes:[]})),_deliveryTotals:[{dropoffId:'d',scu:total}]});
const exact={id:'exact',cargo:[{commodity:'Hydrogen',scu:8,pickupId:'q',dropoffId:'e',boxes:[{size:8,count:1}]}]};
test('a delivery total is actual quantity evidence without inventing the pickup split',()=>{
 const m=pool(),card={id:m.id,rows:m.cargo,deliveryTotals:m._deliveryTotals};assert.equal(missionSCU(m),22);assert.equal(quantitiesReady(m),true);assert.equal(cardReady(card,locations),true);assert.equal(cardCertainty(card),'quantity');assert.deepEqual(m.cargo.map(c=>c.scu),[16,16]);
 const selection=new InboxSelection(locations);selection.useUpperBounds=false;const raw={...card,signature:'receipt'};selection.sync([raw]);selection.saveDeliveryDrafts([{...m,_logInbox:{signature:'receipt'}}]);assert.equal(selection.ready(selection.effective(raw)),true);assert.equal(selection.toggle(m.id,true),true);
});
test('a delivery objective at the combined bounds determines the required share of each pickup',()=>{
 const m=pool();
 m.cargo[0]._quantityBounds={unit:'SCU',min:2,max:12};
 m.cargo[1]._quantityBounds={unit:'SCU',min:5,max:16};
 for(const [total,expected] of [[7,[2,5]],[28,[12,16]]]){
  const result=withDeliveryTotal(m,'d',total);
  assert.deepEqual(result.cargo.map(row=>row.scu),expected);
  assert.ok(result.cargo.every(row=>!row._scuEstimated&&!row._scuAssumed));
 }
 assert.ok(withDeliveryTotal(m,'d',8).cargo.every(row=>row._scuEstimated));
 assert.throws(()=>withDeliveryTotal(m,'d',29),/outside-bounds/);
 const partial=structuredClone(m);partial.cargo[0].scu=7;delete partial.cargo[0]._scuEstimated;
 assert.throws(()=>withDeliveryTotal(partial,'d',10),/outside-bounds/);
 assert.deepEqual(withDeliveryTotal(partial,'d',19).cargo.map(row=>row.scu),[7,12]);
 assert.deepEqual(m.cargo.map(row=>row.scu),[16,16]);
});
test('item-count bounds do not constrain SCU',()=>{
 const m=pool();m.cargo[0]._quantityBounds={unit:'items',min:3,max:3};
 const result=withDeliveryTotal(m,'d',4);
 assert.ok(result.cargo.every(row=>row._scuEstimated));
 assert.deepEqual(result._deliveryTotals,[{dropoffId:'d',scu:4}]);
});
test('observed totals preserve commodity boundaries before reserving a mixed destination',()=>{
 const rows=['Water','Hydrogen'].flatMap(commodity=>['a','b'].map(pickupId=>({
  pickupId,dropoffId:'d',commodity,scu:'',_quantityBounds:{unit:'SCU',min:2,max:5}
 })));
 const hint=(commodity,scu)=>({commodity,scu,dropoffId:'d'});
 const project=(...quantityHints)=>withObservedDeliveryTotals({rows,quantityBoundsVerified:true,quantityHints});
 const partial=project(hint('Water',10));
 assert.deepEqual(partial.cargo.map(r=>r.scu),[5,5,'','']);
 assert.deepEqual(partial._deliveryTotals,[]);
 const complete=project(hint('Water',10),hint('Hydrogen',7));
 assert.deepEqual(complete.cargo.map(r=>r.scu),[5,5,'','']);
 assert.deepEqual(complete._deliveryTotals,[{dropoffId:'d',scu:17}]);
 assert.deepEqual(project(hint('Water',10),hint('Water',9)).cargo,rows);
 rows[1].dropoffId='';assert.deepEqual(project(hint('Water',5)).cargo,rows);
});
test('an observed total cannot overwrite a confirmed row or use an application limit as a game bound',()=>{
 const row={commodity:'Water',scu:6,dropoffId:'d'};
 const quantityHints=[{commodity:'Water',scu:9,dropoffId:'d'}];
 const conflict=withObservedDeliveryTotals({rows:[row],quantityHints});
 assert.equal(conflict.cargo[0].scu,6);assert.deepEqual(conflict._deliveryTotals,[]);
 const rows=[{...row,scu:''},{...row,scu:''}];
 const unbounded=withObservedDeliveryTotals({rows,quantityHints:[{...quantityHints[0],scu:20000}]});
 assert.deepEqual(unbounded.cargo,rows);
 for(const r of rows)r._quantityBounds={min:3,max:4,unit:'SCU'};
 const otherBuild=withObservedDeliveryTotals({rows,quantityHints:[{...quantityHints[0],scu:8}]});
 assert.deepEqual(otherBuild.cargo,rows);
});
test('fractional mission items keep their issued contents apart from whole-SCU cargo sums at the same destination',()=>{
 const parcel={commodity:'Iron',scu:'',dropoffId:'d',_quantityBounds:{unit:'items',min:1,max:1},
  _parcelContents:{itemCount:1,scuPerItem:.125,scu:.125,resource:'Iron',occupancy:{unit:'microSCU',value:121441}}};
 const rows=[parcel,{commodity:'Water',scu:'',dropoffId:'d'}];
 const mixed=withObservedDeliveryTotals({rows,quantityHints:[{commodity:'Water',scu:4,dropoffId:'d'}]});
 assert.equal(mixed.cargo[1].scu,4);assert.deepEqual(mixed.cargo[0],parcel);
 assert.deepEqual(mixed._deliveryTotals,[]);assert.throws(()=>withDeliveryTotal(mixed,'d',6));
});
test('Covalex four-resource parcel includes Iodine and the FTL hand parcel preserves both physical units',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline projection');});
 const receipt=async(definitionId,build='13220821')=>(await projectReceipts({contracts:[{
  missionId:'bb000000-0000-4000-8000-000000000025',gameBuild:{status:'known',value:build},
  definitionId,title:'Test contract',acceptanceObservations:[{actor:'self'}]
 }]})).cards[0];
 const crates=await receipt('9c9ad8ac-46b5-453f-8c7b-037db9a1d08b');
 assert.deepEqual(crates.shipments.map(row=>[row.cargo[1],row.scu]),[['Astatine',1],['Fluorine',1],['Organics',1],['Iodine',1]]);
 const iron=await receipt('0d41bca1-0bd1-4aad-bf63-9436567a221a');
 assert.deepEqual(iron.shipments[0].parcelContents,{itemCount:1,scuPerItem:.125,scu:.125,resource:'Iron',
  occupancy:{unit:'microSCU',value:121441},immutable:true});
 assert.equal(iron.shipments[0].scu,0);assert.deepEqual(iron.shipments[0].boxes,[]);
 assert.equal((await receipt('0d41bca1-0bd1-4aad-bf63-9436567a221a','99999999')).shipments.some(r=>r.parcelContents),false);
});
test('four scenario-gated priority parcel definitions are separate from the 37 board definitions and require the matching build',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline projection');});
 const board=new Set(readFileSync(new URL('../docs/live-freight-13220821/availability-candidates.tsv',import.meta.url),'utf8')
  .trim().split(/\r?\n/).slice(1).map(line=>line.split('\t')[0]));
 const all=Object.keys(parcels.definitions),external=all.filter(id=>!board.has(id)).sort();
 assert.equal(all.length,41);assert.equal(all.filter(id=>board.has(id)).length,37);
 assert.deepEqual(external,['13cb853a-e19f-4f69-bb20-75481e23f257','1e3f6bbe-a68c-481a-b906-78c8c45dadd4',
  'e58a968a-5288-485e-aa7a-8c74d0aea8c6','f4a3c08e-3840-4a25-a01e-e914823780ff']);
 const contracts=external.map((definitionId,i)=>({missionId:'bb000000-0000-4000-8000-'+String(i).padStart(12,'0'),
  definitionId,gameBuild:{status:'known',value:'13220821'},title:'Priority package',acceptanceObservations:[{actor:'self'}]}));
 const current=await projectReceipts({contracts});
 assert.equal(current.cards.length,4);
 for(const card of current.cards){
  assert.equal(card.shipments.length,1);
  assert.deepEqual(card.shipments[0].parcelContents,{itemCount:1,scuPerItem:.125,scu:.125,resource:'Medical Supplies',
   occupancy:{unit:'microSCU',value:117987},immutable:true});
 }
 const otherBuild=await projectReceipts({contracts:contracts.map(c=>({...c,gameBuild:{status:'known',value:'99999999'}}))});
 assert.ok(otherBuild.cards.every(c=>c.shipments.every(s=>!s.parcelContents)));
});
test('a named goal updates a five-parcel order once, retaining ambiguous choices on contradictory or foreign objectives',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline projection');});
 const goal='b45f7931-a214-48fd-baae-7a93de290bf2';
 const contract={missionId:'bb000000-0000-4000-8000-000000000026',gameBuild:{status:'known',value:'13220821'},
  definitionId:'01c7e2d6-e1bf-4109-aad2-bf89d1c063d0',title:'Test contract',acceptanceObservations:[{actor:'self'}]};
 const notice=(role,item,slot=0)=>({objectiveId:role+'_'+goal+'_'+slot,notification:role==='pickup'
  ?'New Objective: Collect '+item+' from Gaslight':'New Objective: Deliver '+item+' to Ruin Station'});
 const project=async(objectiveNotices)=>(await projectReceipts({contracts:[{...contract,objectiveNotices}]})).cards[0];
 const [base]=(await project([])).shipments;
 assert.equal(base.cargo[1],'');assert.equal(base.parcelContents.resource,null);
 assert.equal(base.parcelContents.itemCount,5);assert.equal(base.parcelContents.scu,.625);
 const resolved=await project([notice('pickup','Maze'),notice('dropoff','Maze')]);
 assert.equal(resolved.shipments.length,1);
 assert.equal(resolved.shipments[0].cargo[1],'Maze');assert.equal(resolved.shipments[0].parcelContents.resource,'Maze');
 const conflict=await project([notice('pickup','Maze'),notice('dropoff','Neon')]);
 assert.equal(conflict.shipments.length,1);assert.equal(conflict.shipments[0].parcelContents.resource,null);
 const foreign=await project([notice('pickup','Maze',1)]);
 assert.equal(foreign.shipments.find(r=>r.parcelContents).parcelContents.resource,null);
});
test('three-pickup LIVE markers and a partial HUD counter project the required volume for this instance',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline projection');});
 const stamp='<2026-12-01T00:00:00.000Z>',template='RedWind_Pyro_SupplyGrade_Solar_CFP_StationToRuin_Carbon_CargoHauling_Multi3ToSingle';
 const objective='7f261002-d641-49e9-bcdf-61c256727fcb',definition='76e68462-cba1-47d7-8f4b-3c323fb7112e';
 const points=[['pickup',0,-21100599.776927,-9275477.447967,-9518769.19755],
  ['pickup',1,-19125581.19675,10432690.747529,17665446.105198],['pickup',2,10905193.962445,4250544.723749,1357701.060931],
  ['dropoff',0,-315346.452214,302409.057066,-100477.857041]];
 // Same definition and game marker locations as R042. Mission UUIDs and
 // numerator/denominator variants below are synthetic regression inputs.
 const state=new LogEvidence();state.ingest(stamp+' [CIG] build_version[13220821]');
 for(const total of [132,48]){
  const id='bb000000-0000-4000-8000-'+String(total).padStart(12,'0');
  const hud=(message,goal)=>state.ingest(stamp+' [Notice] <SHUDEvent_OnNotification> Added notification "'+message+'" [1] to queue. MissionId: ['+id+'], ObjectiveId: ['+goal+']');
  hud('Contract Accepted: Carbon haul','');
  for(const [role,slot,x,y,z] of points)state.ingest(stamp+' [Notice] <CLocalMissionPhaseMarker::CreateMarker> missionId ['+id+'], contract ['+template+'], contractDefinitionId['+definition+'], objectiveId ['+role+'_'+objective+'_'+slot+'], zoneHostId [42], position [x: '+x+', y: '+y+', z: '+z+']');
  hud('새로운 목표: 11/'+total+' SCU의 탄소를 루인 정거장 (파이로 VI 궤도)에 전달하세요: ','dropoff_'+objective+'_0');
 }
 const {cards}=await projectReceipts(state.snapshot());
 assert.equal(cards.length,2);
 const full=cards.find(card=>card.id.endsWith('048')),partial=cards.find(card=>card.id.endsWith('132'));
 assert.deepEqual(full.shipments.map(s=>s.scu),[16,16,16]);
 assert.ok(full.shipments.every(s=>s.from&&s.to));
 assert.deepEqual(partial.shipments.map(s=>s.scu),[0,0,0]);
 assert.deepEqual(Object.values(partial.reservations),[132]);
});
test('reserve the destination total exactly once, from whichever pickup is visited first',()=>{
 for(const order of [['q','p1','p2','d','e'],['q','p2','p1','d','e']]){const m=pool(),before=structuredClone(m),plan=planRoute(data,[m,exact],'q',{ship,unknownBox:4,manualStops:order});assert.equal(plan.peak,30);for(const pickup of ['p1','p2'])assert.equal(plan.visits.find(v=>v.locationId===pickup).load,30);assert.equal(plan.visits.find(v=>v.locationId==='d').load,8);assert.equal(plan.visits.at(-1).load,0);assert.equal(plan.visits.flatMap(v=>v.events).filter(e=>e.type==='delivery'&&e.missionId==='pool').reduce((n,e)=>n+e.scu,0),22);assert.deepEqual(m,before);}
});
test('every pickup is required before releasing the pooled delivery reservation',()=>{
 assert.throws(()=>planRoute(data,[pool()],'p1',{ship,manualStops:['p1','d','p2']}),/픽업|배송|거점/);
 const plan=planRoute(data,[pool()],'p1',{ship});const route=plan.visits.map(v=>v.locationId);assert.ok(route.indexOf('d')>route.indexOf('p1'));assert.ok(route.indexOf('d')>route.indexOf('p2'));assert.equal(plan.peak,22);
});
test('identical goods and destinations retain independent mission reservations',()=>{
 const {shipments}=makeShipments([pool('one',22),pool('two',18)],new Map(locations.map(l=>[l.id,l])),{}),a=shipments.find(s=>s.missionId==='one').reservation.boxes,b=shipments.find(s=>s.missionId==='two').reservation.boxes;assert.equal(a.reduce((n,b)=>n+b.size,0),22);assert.equal(b.reduce((n,b)=>n+b.size,0),18);assert.ok(a.every(x=>b.every(y=>x.boxId!==y.boxId)));assert.ok(a.every(x=>x.missionId==='one'));assert.ok(b.every(x=>x.missionId==='two'));
});
test('replanning a partly collected reservation preserves its occupied cells',()=>{
 const m=pool(),first=planRoute(data,[m,exact],'q',{ship,manualStops:['q','p2','p1','d','e']}),stop=first.visits.findIndex(v=>v.locationId==='p2'),done=first.visits.slice(0,stop+1).flatMap(v=>v.events),aboard=first.visits[stop].packing.boxes,resume={picked:done.filter(e=>e.type==='pickup').map(e=>e.shipmentId),delivered:done.filter(e=>e.type==='delivery').map(e=>e.shipmentId),aboard};const next=planRoute(data,[m,exact],'p2',{ship,resume,manualStops:['p1','d','e']});assert.deepEqual(next.initialPacking.boxes.map(b=>[b.boxId,b.bin,b.cell,b.dims]).sort((a,b)=>a[0].localeCompare(b[0])),aboard.map(b=>[b.boxId,b.bin,b.cell,b.dims]).sort((a,b)=>a[0].localeCompare(b[0])));assert.equal(next.peak,30);assert.equal(next.visits.at(-1).load,0);
});
test('partial known allocations, multiple destinations and manual delivery boxes preserve exact totals',()=>{
 const m=pool();delete m.cargo[0]._scuEstimated;m.cargo[0].scu=6;m.cargo.push({...exact.cargo[0]});m.destinationBoxes=[{pickupId:null,dropoffId:'d',boxes:[{size:4,count:5},{size:2,count:1}],origin:'manual'}];assert.equal(missionSCU(m),30);const {shipments}=makeShipments([m],new Map(locations.map(l=>[l.id,l])),{ship});const jobs=shipments.filter(s=>s.reservation);assert.equal(jobs.find(s=>s.pickupId==='p1').scu,6);assert.equal(jobs.find(s=>s.pickupId==='p2').scu,null);assert.equal(jobs[0].reservation.boxes.reduce((n,b)=>n+b.size,0),22);assert.equal(jobs[0].estimated,false);assert.equal(planRoute(data,[m],'q',{ship}).visits.at(-1).load,0);
});
test('contradictory delivery totals cannot confirm quantities and capacity overflow is explicit',()=>{
 const m=pool();delete m.cargo[0]._scuEstimated;m.cargo[0].scu=8;m._deliveryTotals[0].scu=7;assert.equal(quantitiesReady(m),false);m._deliveryTotals.push({dropoffId:'d',scu:22});assert.equal(quantitiesReady(m),false);assert.throws(()=>planRoute(data,[pool('too-large',33)],'p1',{ship}),/한 번에 예약/);
});
test('pooled cryopods retain one SCU per pod and half-height stacking',()=>{
 const m=pool('pods',3);for(const c of m.cargo){c._cargoShape='cryopod';c.commodity='Cryopod';}const p=planRoute(data,[m],'p1',{ship}),boxes=p.visits.find(v=>v.locationId==='p1').packing.boxes;assert.equal(p.peak,3);assert.equal(boxes.length,3);assert.ok(boxes.every(b=>b.size===1&&b._cargoShape==='cryopod'&&b.dims[1]===.5));assert.equal(p.visits.at(-1).load,0);
});
test('legacy aboard cargo is never silently converted or discarded by a new aggregate reservation',()=>{
 const m=pool();assert.throws(()=>planRoute(data,[m],'p1',{ship,resume:{picked:['pool:0:0'],delivered:[],aboard:[{missionId:'pool',boxId:'pool:0:0',size:4,bin:0,cell:[0,0,0],dims:[1,2,2]}]}}),/상자 위치가 달라/);
});
