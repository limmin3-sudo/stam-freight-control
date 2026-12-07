import {test} from 'node:test';
import assert from 'node:assert/strict';
import {travelCrossing} from '../src/travel-crossing.mjs';
import type {FlightPlan} from '../src/flight-types';
import type {Run} from '../src/flight-session';

const run={index:0,jump:0} as Run;
const fix=(at:number,x:number,system='pyro',session='one')=>({at,xyz:[x,0,0],system,session});
function plan(types:string[],jump=false){
 return {visits:[{locationId:'port',events:types.map(type=>({type})),jumps:jump?[{entryId:'port',exitId:'exit'}]:[]}],
  points:[{id:'port',system:'pyro',position:[0,0,0]},{id:'exit',system:'stanton',position:[0,0,0]}]} as unknown as FlightPlan;
}
test('departure and waypoint need opposite crossings at the planned stop',()=>{
 assert.ok(travelCrossing(plan(['departure']),run,fix(1000,2800),fix(1500,3400),1510));
 assert.ok(travelCrossing(plan(['waypoint']),run,fix(1000,3400),fix(1500,2800),1510));
 assert.equal(travelCrossing(plan(['waypoint']),run,fix(1000,3400),fix(1500,2800,'stanton'),1510),false);
 assert.equal(travelCrossing(plan(['departure']),run,fix(1000,2800),fix(1500,3400),7000),false);
});
test('crossing a freight stop never confirms cargo, even with a departure event',()=>{
 for(const events of [['pickup'],['delivery'],['departure','pickup'],['pickup','delivery']]){
  for(const [a,b] of [[2800,3400],[3400,2800]] as const)assert.equal(travelCrossing(plan(events),run,fix(1000,a),fix(1500,b),1510),false);
 }
});
test('a gate transit can span a telemetry gap and needs matching entry, exit and session',()=>{
 const p=plan(['delivery'],true),entry=fix(1000,2000),exit=fix(95000,2500,'stanton');
 assert.ok(travelCrossing(p,run,entry,exit,95100));
 for(const invalid of [fix(95000,2500,'pyro'),fix(95000,900000,'stanton'),fix(95000,2500,'stanton','two')])
  assert.equal(travelCrossing(p,run,entry,invalid,95100),false);
 assert.equal(travelCrossing(p,run,fix(1000,900000),exit,95100),false);
});
