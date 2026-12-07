import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeRequest,priceRequest,routeReply,wantsJoke} from '../src/navigation-requests.ts';
import {emptyDraft,samples} from '../src/mission-trial.ts';
import {calculateFlight} from '../src/flight-engine.mjs';
import {findPorts} from '../src/port-search.mjs';
import {validateFlight} from '../src/flight-backup.ts';
import {blankRun} from '../src/flight-session.ts';
import ko from '../../../desktop/voices/navigation-chatter-ko.json' with {type:'json'};
import en from '../../../desktop/voices/navigation-chatter-en.json' with {type:'json'};

test('flight requests distinguish waypoints, named destination and route optimization',()=>{
 assert.deepEqual(routeRequest('가스라이트에서 터미너스를 거쳐 루인 스테이션으로 경로 짜줘'),{kind:'plan',from:'가스라이트',via:['터미너스'],to:'루인 스테이션'});
 for(const phrase of ['경로에 터미너스를 추가해줘','터미너스를 경로에 추가해줘','터미너스 추가해줘','add 터미너스 to my route'])assert.deepEqual(routeRequest(phrase),{kind:'add',to:'터미너스'});
 for(const phrase of ['최적경로 짜줘','남은 경로 최적화해줘','optimize my remaining route'])assert.equal(routeRequest(phrase)?.kind,'optimize');
 assert.equal(routeRequest('계약 추가해줘'),null);
 assert.equal(routeRequest('경로에 터미너스 추가하지 마'),null);
});

test('Gaslight, Terminus and Ruin Station resolve to actual places and make a restorable free route',()=>{
 const queries=[['가스라이트','Gaslight'],['터미너스','Terminus'],['루인 스테이션','Ruin Station']];
 const ids=queries.map(([q,n])=>{const hit=findPorts(q!).find(p=>p.name===n);assert.ok(hit,q);return hit.id;});
 const [start,...stops]=ids,draft={...emptyDraft(),partner:'navigator' as const};
 for(const optimizeStops of [undefined,stops]){
  const plan=calculateFlight(draft,{startId:start,manualStops:stops,optimizeStops});
  assert.deepEqual(plan.visits.filter(v=>v.events.some(e=>e.type==='waypoint')).map(v=>v.locationId),stops);
  assert.equal(plan.startId,start);validateFlight({version:1,draft,plan,run:blankRun(plan)});
 }
 const draftCargo={...draft,jobs:[samples[0]!].map(j=>structuredClone(j))};
 const cargo=calculateFlight(draftCargo,{optimizeStops:[ids[1]!]});
 const events=cargo.visits.flatMap(v=>v.events.map(e=>e.type));
 assert.ok(events.includes('waypoint'));assert.ok(events.indexOf('delivery')>events.indexOf('pickup'));
});

test('listed stops create a question and accept complete replies only',()=>{
 for(const input of ['가스라이트 루인 터미너스','가스라이트, 루인 스테이션, 터미너스','Gaslight Ruin Station Terminus']){
  const request=routeRequest(input);assert.equal(request?.kind,'list',input);if(request?.kind==='list')assert.equal(request.names.length,3);
 }
 assert.equal(routeRequest('가스라이트 루인에서 끝내')?.kind,'list');
 for(const reply of ['네','응','어','엉','오케이','그래','예스','네, 그렇게 해 주세요','yes please do','오케이 진행해줘'])assert.equal(routeReply(reply),true,reply);
 for(const reply of ['아니요','취소','no','오케이 말고 취소'])assert.equal(routeReply(reply),false,reply);
 for(const reply of ['네?','어디야','네 근데 루인은 빼고','그래도 기다려','maybe'])assert.equal(routeReply(reply),undefined,reply);
});
test('shortest open route and explicit endpoint',async()=>{
 const {orderByDistance}=await import('../src/stop-distance.mjs');
 const position={A:0,B:2,C:85,D:80};
 const distance=(a:string,b:string)=>Math.abs(position[a as keyof typeof position]-position[b as keyof typeof position]);
 assert.deepEqual(orderByDistance('A',['C','B','D','B'],undefined,distance),['B','D','C']);
 const fixed=orderByDistance('A',['B','D','C'],'B',distance);assert.equal(fixed.at(-1),'B');assert.equal(new Set(fixed).size,3);
});
test('market questions and individual jokes',()=>{
 assert.equal(priceRequest('티타늄 어디서 팔아?')?.side,'sell');
 assert.equal(priceRequest('티타늄 매입가와 판매가 32 SCU')?.side,'both');
 assert.equal(priceRequest('티타늄 매입가와 판매가 32 SCU')?.amount,32);
 assert.equal(priceRequest('이익 얼마야'),null);
 assert.equal(wantsJoke('아재개그 하나 해줘'),true);
 for(const [locale,rows] of Object.entries({ko,en})){assert.equal(rows.length,100);assert.equal(new Set(rows.map(j=>j.text)).size,100);assert.ok(rows.every(j=>j.id.startsWith(locale+'-dad-')));}
});