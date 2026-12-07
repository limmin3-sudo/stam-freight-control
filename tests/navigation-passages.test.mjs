import test from 'node:test';
import assert from 'node:assert/strict';
import {passageMotion} from '../integration/log/passage-motion.mjs';
import {approachAdvice,daylight} from '../apps/control-room/src/approach-advice.mjs';
import {stationRows,terminusPosition} from '../integration/log/atc-stations.mjs';
import atlas from '../data/locations.json' with {type:'json'};
import almanac from '../data/navigation-bodies.json' with {type:'json'};
import links from '../data/navigation-jumps.json' with {type:'json'};

test('pair a physical jump entry and exit, with session reset and wrong exit protection',()=>{
  assert.deepEqual(links,atlas.jumps);
  const points=new Map(atlas.locations.map(p=>[p.id,p])),passage=passageMotion(points,links);
  const sample=(id,at)=>{const p=points.get(id);passage.observe({system:p.system,xyz:p.position},{at},null);};
  sample(links[0].from,2000);sample(links[0].to,22000);
  assert.equal(passage.latest().kind,'jump');
  sample(links[0].to,24000);assert.equal(passage.latest().at,22000);
  passage.reset();sample(links[0].from,25000);sample(links[1].from,26000);
  assert.equal(passage.latest(),null);
});
test('a two minute stop requires continuous local fixes and ordinary flight rearms it',()=>{
  const passage=passageMotion(new Map(),[]);
  const sample=(at,x)=>passage.observe({system:'pyro'}, {at,local:{frame:'Zone_1',xyz:[x,0,0]}},null);
  sample(1000,0);sample(2000,10);assert.equal(passage.latest().kind,'flight');
  sample(125000,10);assert.equal(passage.latest().kind,'flight');
  for(let t=126000;t<=247000;t+=1000)sample(t,10);
  assert.equal(passage.latest().kind,'stop');assert.equal(passage.latest().seconds,120);
  sample(248000,40);assert.equal(passage.latest().kind,'flight');
});
test('Terminus physical frames distinguish the station from the first waypoint',()=>{
  const rows=stationRows('Zone: pyro6 Pos: -298.54km 314.377km -88.7516km');
  const result=terminusPosition(rows,12,'13220821');
  assert.ok(result.stationKm>20&&result.stationKm<25);
  assert.ok(terminusPosition([{frame:'pyro6',xyz:[0,0,600000]}],34,'13220821').stationKm>25);
  assert.equal(terminusPosition(rows,12,'other'),null);
  assert.equal(terminusPosition(stationRows('Zone: rs_ext_pyro6_leo_973938469563 Pos: 2m 3m 4m'),22,'13220821').stationKm,Math.hypot(2,3,4)/1000);
});
test('approach geometry and estimated light on opposite sides of a real rotation period',()=>{
  const b=almanac.bodies.Hurston,r=b.radiusKm*1000;
  const body={type:'Planet',id:'body',name:'Hurston',system:'stanton',position:[0,0,0]};
  const point=(id,x,y,z)=>({type:'Outpost',id,name:id,qt:true,system:'stanton',parentId:'body',position:[x,y,z]});
  const route=approachAdvice({locations:[body,point('via',0,3*r,0)]},{system:'stanton',xyz:[-2*r,0,0]},point('destination',2*r,0,0));
  assert.equal(route.via.id,'via');assert.equal(route.body.id,body.id);
  const a=b.sunLongitude*Math.PI/180,site=point('site',r*Math.cos(a),r*Math.sin(a),0),epoch=Date.parse(almanac.epoch);
  assert.equal(daylight(site,body,epoch),'day');assert.equal(daylight(site,body,epoch+b.hours*1800000),'night');
  assert.equal(daylight(site,null,epoch),null);
});
