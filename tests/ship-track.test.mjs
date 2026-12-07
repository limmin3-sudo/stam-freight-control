import test from 'node:test';
import assert from 'node:assert/strict';
import atlas from '../data/log-location-index.json' with {type:'json'};
import {createShipTrack} from '../integration/log/ship-track.mjs';

const frame='SolarSystem_956073313289', build='13220821';
const gas=[-4296206925.8,-47014546914.2,17665580.6];
const nearTerminus=[-48118250307.7,48502706863.3,-315.85];
const fix=(xyz,at,f=frame)=>({frame:f,xyz,at});
test('two independent Pyro HUD captures register in the atlas without a flight plan',()=>{
  for(const [position,name,tolerance] of [[gas,'Gaslight',1000],[nearTerminus,'Terminus',500000]]){
    const t=createShipTrack(atlas);t.observe(fix(position,1000),build);
    const seen=t.snapshot(),ref=atlas.locations.find(p=>p.name===name).position;
    assert.equal(seen.system,'pyro');
    assert(Math.hypot(...seen.xyz.map((v,i)=>v-ref[i]))<tolerance);
  }
});
test('travel, stale or duplicate samples, an unknown new frame and session reset',()=>{
  const t=createShipTrack(atlas);t.observe(fix(gas,1000),build);
  t.observe(fix([1e10,1e10,0],2000),build);assert.equal(t.snapshot().system,'pyro');
  const last=t.snapshot();assert.equal(last.trail.length,2);
  t.observe(fix([0,0,0],1999),build);assert.deepEqual(t.snapshot(),last);
  t.observe(fix(gas,9000),build);assert.equal(t.snapshot().trail.length,1);
  t.observe(fix([1e10,1e10,0],9100,'SolarSystem_42'),build);
  assert.equal(t.snapshot().system,null);assert.equal(t.snapshot().trail.length,1);
  t.reset();assert.equal(t.snapshot(),null);
  t.observe(fix(gas,9200),'unknown');assert.equal(t.snapshot().system,null);
});
