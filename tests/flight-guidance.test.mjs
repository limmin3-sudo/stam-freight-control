import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {hangarPose,hangarRequestContext} from '../integration/log/atc-stations.mjs';
import {flightChannel,hangarReceiptAt} from '../integration/log/live-server.mjs';

test('request direction uses the location measured before the game confirms it',()=>{
  const track=hangarRequestContext(),t=10000;
  const pose=hangarPose('Zone: Hangar_SmallFront_RestStop_Pyro_973938469563 Pos: 0.03m -34.43m 9.69m');
  assert.ok(pose);
  assert.deepEqual(hangarPose('Zone: Hangar SmallFront RestStop Pyro 973938469563 Pos: 0.03m -34.43m 9.69m'),pose);
  track.observe(t,pose,null);track.observe(t+1800,pose,null);
  assert.equal(track.direction(t+2000),'departure');
  assert.equal(track.direction(t+8000),'unknown');
  track.observe(t+2700,null,null);
  assert.equal(track.direction(t+3000),'departure');
  track.observe(t+3400,pose,null,'air');
  assert.equal(track.direction(t+3500),'unknown');
  track.clear();track.observe(t,null,{id:'station',km:7.2});track.observe(t+1800,null,{id:'station',km:6.9});
  assert.equal(track.direction(t+2000),'landing');
  track.observe(t+3000,null,{id:'station',km:7.1});
  assert.equal(track.direction(t+3300),'unknown');
  assert.equal(track.direction(t+2000),'landing');
  const line='<2026-12-07T13:22:17.345Z> [Notice] <SHUDEvent_OnNotification> Added notification "격납고 요청 완료: "';
  assert.equal(hangarReceiptAt(line),Date.parse('2026-12-07T13:22:17.345Z'));
  assert.equal(hangarReceiptAt(line.replace('<SHUDEvent_OnNotification>','<UpdateNotificationItem>')),0);
});

test('Korean ship membership detects Galaxy boarding again after the observed leave wording',()=>{
  const line=message=>'<2026-12-07T13:21:33.879Z> [Notice] <SHUDEvent_OnNotification> Added notification "'+message;
  const join=line("당신은 채널 'RSI Galaxy : pilot'에 참여했습니다.");
  const key=flightChannel(join,null);
  assert.match(key,/^b0be76e37891abfb\//);
  assert.equal(flightChannel(line("당신이 채널 'RSI Galaxy : other'을 떠났습니다"),key),key);
  assert.equal(flightChannel(line("당신이 채널 'RSI Galaxy : pilot'을 떠났습니다"),key),null);
  assert.equal(flightChannel(join,null),key);
});

import {flightGuidance,gaslightOrigin,positionSample,quantumMotion} from '../integration/log/flight-guidance.mjs';

test('quantum speech follows individual legs, rejects an isolated bad fix and resets on a gap',()=>{
  const motion=quantumMotion(),events=[];
  let at=0,last=null;
  function fly(xs){
    for(const x of xs){
      motion.observe({at:at+=500,frame:'SolarSystem_1',xyz:[x,0,0]});
      const event=motion.latest();
      if(event&&event!==last)events.push(event.kind);
      last=event;
    }
  }
  fly([0,100,200,300,1e8,400,500,600,700]);
  assert.deepEqual(events,[]);
  fly([1e6,2e6,3e6,3e6,3e6,3e6,3e6,4e6,5e6,6e6,6e6,6e6,6e6]);
  assert.deepEqual(events,['start','end','start','end']);
  fly([7e6,8e6]);at+=6000;fly([9e6,9e6,9e6,9e6]);
  assert.deepEqual(events,['start','end','start','end','start']);
});

const atlas=JSON.parse(await readFile(new URL('../data/log-location-index.json',import.meta.url)));
const station=gaslightOrigin(atlas),start=Date.parse('2026-12-03T12:34:53.337Z');
const display={mode:'flight',navigation:{startedAt:start-1000,targetVisit:2,visitNumber:1,destinationId:'pyro:beaadc7f-9f3c-4a2d-8dd6-f56d57de1c60'}};
const scope={build:'13220821',generation:1,sessionAt:new Date(start-60000).toISOString(),target:{phase:'selected'}};
const fix=(range,at)=>({frame:'SolarSystem_926508131115',at,xyz:[1,2,3],p5l2:[station[0]+range*1000,...station.slice(1)]});

test('arrival requires a new matching log observation after arming, and a selected distant target cannot move the player',()=>{
  const update=flightGuidance(),t=start+10000;
  assert.equal(update(display,scope,null,station,start),display);
  const end={...scope,target:{phase:'arrived',arrivalAt:new Date(t).toISOString()}};
  assert.equal(update(display,end,null,station,t).flightNotice.kind,'quantum');
  assert.equal(update(display,end,null,station,t+11000),display);
  assert.equal(flightGuidance()(display,end,null,station,t),display);
  assert.equal(display.positionObservation,undefined);
});
test('20 km crossing once per actual destination visit, mixed frames, stale observations and other builds',()=>{
  const update=flightGuidance();
  assert.equal(update(display,scope,fix(20.02,start),station,start),display);
  const t=start+1000;
  for(const [s,f] of [[scope,{...fix(20,t),frame:'SolarSystem_99'}],[{...scope,build:'other'},fix(20,t)],[scope,fix(9.9,start-100)]]){
    assert.equal(update(display,s,f,station,t),display);
  }
  const first=update(display,scope,fix(20,t),station,t).flightNotice;
  assert.equal(first.kind,'approach');
  assert.equal(first.stationDestination,true);
  const next={...display,navigation:{...display.navigation,visitNumber:2}};
  update(next,scope,fix(20.01,t+11000),station,t+11000);
  assert.equal(update(next,scope,fix(9.8,t+12000),station,t+12000),next);
  const revisit={...next,navigation:{...next.navigation,visitNumber:3,targetVisit:3}};
  assert.equal(update(revisit,scope,fix(9.8,t+20000),station,t+20000).flightNotice.kind,'approach');
});
test('simultaneous arrival and approach share one cue; same-frame updates cannot rewrite solar XYZ',()=>{
  const update=flightGuidance(),t=start+2000;
  update(display,scope,null,station,start);
  const end={...scope,target:{phase:'arrived',arrivalAt:new Date(t).toISOString()}};
  const close=fix(9,t);
  assert.equal(update(display,end,close,station,t).flightNotice.kind,'quantum-approach');
  assert.deepEqual(positionSample({...close,place:'Gaslight'},t,close).place,'Gaslight');
  assert.equal(positionSample({...close,xyz:[99,2,3]},t,close),null);
  assert.equal(positionSample({...close,at:t+1},t,null),null);
});
