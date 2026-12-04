import test from 'node:test';
import assert from 'node:assert/strict';
import {offerSession} from '../src/contract-offer-session.ts';
import {readFrame,withScreens} from '../src/contract-screen.ts';
import {emptyDraft,placeName,type Job} from '../src/mission-trial.ts';
import {calculateFlight} from '../src/flight-engine.mjs';

function scenario(){
 const frame={...readFrame('Junior Rank - Small Cargo Haul\nPrimary Objectives\nDeliver 0/17 SCU of Hydrogen to Orison.\nCollect Hydrogen from Lorville.',new Blob())!,offerTab:true};
 const at=Date.now()-800;
 const sample={view:1,at,tab:'offer' as const};
 const job:Job={id:'ee000000-0000-4000-8000-000000000001',title:[frame.title,frame.title],state:'incomplete',signature:'receipt',
  shipments:[],pay:0,rewardUnknown:true,offerAcceptance:{at:new Date(at+200).toISOString(),title:frame.title}};
 return {sample,frame,job};
}
test('OCR finishing after the click attaches once to the receipt, even when the screen has closed',async()=>{
 const {sample,frame,job}=scenario();
 let jobs:Job[]=[];
 const saved:string[]=[];
 const session=offerSession(()=>jobs,async j=>{saved.push(j.id);},()=>{},assert.fail);
 session.sample(sample);
 session.sample({...sample,at:sample.at+250,view:2,tab:'unknown'});
 jobs=[job];
 await session.reconcile();
 assert.deepEqual(saved,[]);
 session.decoded(frame,sample);
 await session.reconcile();
 await session.reconcile();
 assert.deepEqual(saved,[job.id]);
 session.stop();
});
test('stopping capture or losing the live log discards unaccepted and in-flight screens',async()=>{
 for(const loseLog of [false,true]){
  const {sample,frame,job}=scenario();
  let jobs:Job[]|undefined=[];
  const saved:string[]=[];
  const session=offerSession(()=>jobs,async j=>{saved.push(j.id);},()=>{},assert.fail);
  session.sample(sample);
  if(loseLog){jobs=undefined;await session.reconcile();}
  else session.stop();
  jobs=[job];session.decoded(frame,sample);
  await session.reconcile();
  assert.deepEqual(saved,[]);
  session.stop();
 }
});

test('two delivery rows for the same commodity retain their own quantities on the receipt and route',async()=>{
 const {sample,job}=scenario();
 const text=[job.offerAcceptance!.title,'Primary Objectives',
  'Deliver 0/15 SCU of Titanium to Orison.','Collect Titanium from Lorville.',
  'Deliver 0/25 SCU of Titanium to Area18.','Collect Titanium from Lorville.'].join('\n');
 const frame={...readFrame(text,new Blob())!,offerTab:true};
 let jobs:Job[]=[];
 const saved:Job[]=[];
 const session=offerSession(()=>jobs,async(j,f)=>{saved.push(withScreens(j,[f]));},()=>{},assert.fail);
 session.sample(sample);session.decoded(frame,sample);
 jobs=[job];await session.reconcile();
 assert.equal(saved.length,1);
 const card=saved[0]!;
 assert.deepEqual(card.shipments.map(row=>[placeName(row.from,1),placeName(row.to,1),row.cargo[1],row.scu]),[
  ['Lorville','Orison','Titanium',15],['Lorville','Area18','Titanium',25]]);
 const plan=calculateFlight({...emptyDraft(),jobs:[card]},{mode:'simple'});
 const drops=plan.visits.flatMap(visit=>visit.events.filter(e=>e.type==='delivery').map(e=>[e.missionId,e.scu]));
 assert.deepEqual(drops.sort((a,b)=>Number(a[1])-Number(b[1])),[[job.id,15],[job.id,25]]);
 session.stop();
});
