import test from 'node:test';
import assert from 'node:assert/strict';
import {matchOfferedFrame,offerRetentionMs,type OfferedFrame} from '../src/contract-offer.ts';
import {readFrame,withScreens} from '../src/contract-screen.ts';
import type {Job} from '../src/mission-trial.ts';
import {routeReady,placeName,emptyDraft} from '../src/mission-trial.ts';
import {calculateFlight} from '../src/flight-engine.mjs';

const epoch=Date.UTC(2026,11,1);
const id='10000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002';
const title='Junior Rank - Small Cargo Haul';
function offer(view:number,start:number,stop:number,amount=17):OfferedFrame{
 const body='Reward       a 65,250\n'+title+'    Contract Availability\nPRIMARY OBJECTIVES\nDeliver 0/'+amount+
  ' SCU of Food to Orison.\nCollect Food from Lorville.';
 const frame=readFrame(body,new Blob(['test'],{type:'image/jpeg'}))!;
 return {frame:{...frame,offerTab:true},view,capturedAt:epoch+start,lastSeenAt:epoch+stop,knownIds:[]};
}
function receipt(ms:number,uuid=id):Job{
 return {id:uuid,signature:'acceptance-'+uuid,state:'incomplete',shipments:[],pay:0,rewardUnknown:true,
  title:['카탈로그의 제목','Catalogue fallback title'],offerAcceptance:{at:new Date(epoch+ms).toISOString(),title}};
}
const pairs=(o:OfferedFrame[],j:Job[],now=2_500)=>matchOfferedFrame(o,j,epoch+now).map(m=>[m.offer.view,m.job.id]);

test('visible offer precedes a local HUD acceptance whose card has no stops or goods',()=>{
 const screen=offer(1,0,700),job=receipt(810);
 assert.deepEqual(pairs([screen],[job]),[[1,id]]);
 const ready=withScreens(job,[screen.frame!]);
 assert.equal(ready.id,job.id);assert.equal(routeReady(ready),true);
 assert.deepEqual(ready.shipments.map(r=>[placeName(r.from,1),placeName(r.to,1),r.scu]),[['Lorville','Orison',17]]);
 const plan=calculateFlight({...emptyDraft(),jobs:[ready]},{mode:'simple'});
 assert.deepEqual(plan.visits.flatMap(v=>v.events.filter(e=>e.type==='pickup'||e.type==='delivery').map(e=>[e.missionId,e.type,e.scu])),
  [[id,'pickup',17],[id,'delivery',17]]);
});
test('rapid lookalike offers and undecoded screens cannot claim a unique-on-arrival title',()=>{
 const a=offer(1,0,500,17),b=offer(2,850,1100,28),job=receipt(1180);
 assert.deepEqual(pairs([a,b],[job]),[]);
 assert.deepEqual(pairs([a,{...b,frame:undefined}],[job]),[]);
 assert.deepEqual(pairs([a,b],[{...job,singleDeliveryScu:28}]),[[2,id]]);
 assert.deepEqual(pairs([a,b],[{...job,singleDeliveryScu:30}]),[]);
 assert.deepEqual(pairs([a,{...b,frame:{...b.frame!,missionId:other}}],[receipt(1180,other)]),[[2,other]]);
});
test('separate acceptances of identically titled offers keep their instance quantities',()=>{
 const a=offer(1,0,200,17),b=offer(2,3500,3800,28);
 const jobs=[receipt(280),receipt(3950,other)];
 const found=matchOfferedFrame([a,{...b,knownIds:[id]}],jobs,epoch+4100);
 assert.deepEqual(found.map(({offer,job})=>[job.id,withScreens(job,[offer.frame!]).shipments[0]?.scu]),[[id,17],[other,28]]);
});
test('a screen cannot be reused by simultaneous or ended lookalike receipts',()=>{
 const a=offer(1,0,500),first=receipt(620),second=receipt(700,other);
 assert.deepEqual(pairs([a],[first,second]),[]);
 assert.deepEqual(pairs([a],[{...first,state:'ended'},second]),[]);
});
test('only a fresh, proven offer and a new matching explicit local acceptance are eligible',()=>{
 const a=offer(1,100,500),f=a.frame!,j=receipt(620);
 for(const job of [receipt(50),receipt(2600),{...j,state:'conflict' as const},{...j,offerAcceptance:undefined},
  {...j,offerAcceptance:{...j.offerAcceptance!,title:'Another offer'}},{...j,rewardUnknown:false,pay:100},
  {...j,directEvidence:{from:'',to:'',cargo:'Aluminum'}}])assert.deepEqual(pairs([a],[job],3000),[]);
 for(const view of [{...a,knownIds:[id]},{...a,frame:{...f,offerTab:false,acceptedTab:true}},
  {...a,frame:{...f,missionId:other}}, {...a,frame:{...f,goals:[],continuations:[]}}])assert.deepEqual(pairs([view],[j]),[]);
 assert.deepEqual(pairs([a],[j],offerRetentionMs+5000),[]);
});
