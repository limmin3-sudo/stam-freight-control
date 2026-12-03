import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFix,movementPlot} from '../src/position-track.ts';

const fix=(at:number,x:number,z:number,frame='SolarSystem_1',local='Zone_1')=>({at,frame,xyz:[x,0,z],local:{frame:local,xyz:[x,0,z]}});

test('repeated polls, missing observations, frame changes and long gaps keep independent tracks',()=>{
 const first=[fix(1000,0,0)];
 assert.equal(appendFix(first,first[0]!),first);
 const next=appendFix(first,fix(1800,1000,0));
 assert.equal(next.length,2);
 assert.deepEqual(appendFix(next,fix(1900,1,0,'SolarSystem_2')),[fix(1900,1,0,'SolarSystem_2')]);
 const afterGap=appendFix(next,fix(7000,2,0));
 assert.deepEqual(movementPlot(afterGap,false,'XY')!.segments.map(s=>s.length),[2,1]);
 assert.deepEqual(appendFix(next,null),[]);
});

test('direct Z movement plots on XZ, local zone boundaries split the trail, and actual place observations are marked',()=>{
 const track=[{...fix(1000,0,0),place:'Lorville'},fix(1600,0,10),fix(2200,0,20,'SolarSystem_1','Zone_2')];
 const solar=movementPlot(track,false,'XZ')!;
 assert.notDeepEqual(solar.points[0],solar.points[2]);
 assert.deepEqual(solar.anchors,[{place:'Lorville',index:0}]);
 assert.deepEqual(movementPlot(track,false,'XY')!.points[0],movementPlot(track,false,'XY')!.points[2]);
 assert.equal(movementPlot(track,true,'XZ')!.points.length,1);
});

test('late details enrich only the matching video sample, keeping its original time',()=>{
 const first={frame:'SolarSystem_1',xyz:[0,0,0],at:1000};
 const rows=appendFix([first],{...first,place:'Gaslight'});
 assert.equal(rows.length,1);
 assert.equal(rows[0]!.place,'Gaslight');
 assert.equal(appendFix(rows,{...first,xyz:[1,0,0],local:{frame:'Zone_1',xyz:[1,0,0]}}),rows);
 assert.equal(appendFix(rows,first),rows);
});
