import test from 'node:test';
import assert from 'node:assert/strict';
import {readFrame,readOfferFrame,withScreens} from '../src/contract-screen.ts';
import {matchOfferedFrame} from '../src/contract-offer.ts';
import {emptyDraft,placeName,receiptRouteLabel,routeReady,type Job} from '../src/mission-trial.ts';
import {calculateFlight} from '../src/flight-engine.mjs';

const header='Junior Rank - Small Cargo Haul    Contract Availability';
const image=new Blob([],{type:'image/jpeg'});
const now=Date.UTC(2026,11,1),id='10000000-0000-4000-8000-000000000001';
const job:Job={id,state:'incomplete',signature:'local',title:['운송','Junior Rank - Small Cargo Haul'],pay:0,shipments:[],
 rewardUnknown:true,offerAcceptance:{at:new Date(now).toISOString(),title:'Junior Rank - Small Cargo Haul'}};
const redWind='PICK UP\nFreight elevator at Lorville\nDROP OFF\nFreight elevator at Orison.\nMax crate size: 32 SCU.';
const covalex='Pick up Titanium from a freight elevator at Lorville and deliver it to a freight elevator at Orison.';
const offer=(description:string)=>readOfferFrame(header,image,description);
test('a singular LIVE offer description attaches to its acceptance and plans the two visits without a weight',()=>{
 const f=offer(redWind)!;
 assert.ok(f?.offerTab);assert.equal(f.goals.length,0);
 assert.equal(readFrame(header,image,redWind),null);
 const exposure={view:1,capturedAt:now-350,lastSeenAt:now-100,knownIds:[],frame:f};
 assert.equal(matchOfferedFrame([exposure],[job],now)[0]?.job.id,id);
 const card=withScreens(job,[f,f]),row=card.shipments[0]!;
 assert.equal(card.shipments.length,1);assert.deepEqual([placeName(row.from,1),placeName(row.to,1)],['Lorville','Orison']);
 assert.deepEqual(row.cargo,['','']);assert.equal(row.scu,0);assert.equal(card.state,'incomplete');
 assert.equal(receiptRouteLabel(card,true),'Route ready · Check goods, quantity');
 const plan=calculateFlight({...emptyDraft(),jobs:[card]},{mode:'simple'});
 const stops=plan.visits.flatMap(v=>v.events.filter(e=>e.type==='pickup'||e.type==='delivery').map(e=>[placeName(v.locationId,1),e.type,e.missionId]));
 assert.deepEqual(stops,[['Lorville','pickup',id],['Orison','delivery',id]]);
});
test('paired Covalex prose attaches one recognized commodity and keeps exact log row quantities and IDs',()=>{
 const f=offer(covalex)!;
 assert.equal(withScreens(job,[f]).shipments[0]?.cargo[1],'Titanium');
 assert.equal(withScreens({...job,singleDeliveryScu:16},[f]).shipments[0]?.scu,16);
 assert.equal(withScreens(job,[offer(covalex.replace('Titanium','Assorted stuff'))!]).shipments[0]?.cargo[1],'');
 const goods:[string,string]=['티타늄','Titanium'];
 const rows=[7,11].map((scu,i)=>({id:'real-'+i,from:'',to:'',cargo:goods,scu}));
 const card=withScreens({...job,shipments:rows},[f]);
 assert.deepEqual(card.shipments.map(r=>[r.id,r.cargo[1],r.scu]),[['real-0','Titanium',7],['real-1','Titanium',11]]);
 assert.ok(routeReady(card));assert.deepEqual(card.mission?.cargo.map(r=>r.scu),[7,11]);
 const placeholder={id:'existing-empty',cargo:['',''] as [string,string],from:'',to:'',scu:0};
 assert.ok(routeReady(withScreens({...job,mission:{cargo:[]},shipments:[placeholder]},[f])));
});
test('a cropped or contradictory multi-stop offer cannot supply a complete route',()=>{
 const f=offer(covalex)!;
 assert.equal(offer(covalex.replace('Titanium','cargo')),null);
 assert.equal(offer(covalex.replace('Orison','Unknown depot')),null);
 assert.equal(offer(covalex+' '+covalex.replace('Orison','Area18')),null);
 for(const raw of [{...job,multipleFreightStops:true as const},{...job,observedStops:{pickup:['arccorp'],dropoff:[]}},
  {...job,shipments:[{id:'known',from:'arccorp',to:'',cargo:['',''] as [string,string],scu:3}]}]){
  assert.deepEqual(withScreens(raw,[f]),raw);
 }
});
test('the web reproduces the bound route from the relayed text and description',()=>{
 const f=offer(redWind)!,restored=readOfferFrame(f.header,image,f.offerDescription!,f.text)!;
 assert.deepEqual(withScreens(job,[restored]),withScreens(job,[f]));
});
