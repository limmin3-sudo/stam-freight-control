import test from 'node:test';
import assert from 'node:assert/strict';
import {inboxCards} from '../integration/inbox-core.mjs';
import {receiptCategory} from '../integration/log/read-assist.mjs';
import freight from '../data/live-freight-types.json' with {type:'json'};

const mission='10000000-0000-4000-8000-000000000001';
const token='20000000-0000-4000-8000-000000000002';
const marker=role=>({role,objectiveId:role+'_'+token+'_0'});
function receipt(definitionId,build,markerObservations,accepted=true) {
 const contract={missionId:mission,title:'New contract',definitionId,gameBuild:{status:'known',value:build},
  acceptanceObservations:accepted?[{actor:'self'}]:[],markerObservations};
 return inboxCards({pendingContracts:[contract]}).cards[0];
}
test('untranslated dedicated freight is recognized before any stops arrive, only on its own build',()=>{
 const id=freight.ids[0];
 const card=receipt(id,freight.build,[]);
 assert.equal(card.freightSource,'definition');
 assert.equal(receiptCategory({...card,title:['',''],shipments:[]}), 'freight');
 assert.equal(card.observedStops,undefined);
 assert.equal(receipt(id,'1',[]).freightSource,undefined);
 assert.equal(receipt(id,freight.build,[],false),undefined);
});
test('a new template can be recognized by paired freight order markers, scoped to the same order',()=>{
 const pickup=marker('pickup'), delivery=marker('dropoff');
 assert.equal(receipt(mission,'1',[pickup,delivery]).freightSource,'objectives');
 assert.equal(receipt(mission,'1',[pickup,{...delivery,objectiveId:delivery.objectiveId.replace('_0','_1')}]).freightSource,undefined);
 assert.equal(receipt(mission,'1',[pickup]).freightSource,undefined);
});

test('a multi-stop definition waits for the second delivery even before individual quantities arrive',()=>{
 const id='05b77939-c3b0-4c2e-bb7e-77379f548ea6', order='2c480515-accc-4f08-8943-7dd18e6f18ed';
 const places=['Source','First','Second'].map((name,i)=>({id:String(i),name}));
 const index={match:([i])=>({status:'coordinate-match',candidates:[places[i]]})};
 const event=(role,slot,place)=>({role,objectiveId:role+'_'+order+'_'+slot,position:[place,0,0]});
 function card(markerObservations){
  return inboxCards({contracts:[{missionId:mission,definitionId:id,gameBuild:{status:'known',value:freight.build},
   acceptanceObservations:[{actor:'self'}],markerObservations}]},places,index).cards[0];
 }
 const first=[event('pickup',0,0),event('dropoff',0,1)];
 assert.equal(card(first).observedStops,undefined);
 const complete=[...first,event('dropoff',1,2)];
 assert.deepEqual(card(complete).observedStops,{pickup:['0'],dropoff:['1','2']});
 assert.equal(card([...complete,event('pickup',1,2)]).conflict,true);
});
