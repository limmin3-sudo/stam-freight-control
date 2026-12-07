import {test} from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../data/atc-stations.json' with {type:'json'};
import {matchingFrames,nearbyStation,stationRows,nearStantonBody,planetStationRows} from '../integration/log/atc-stations.mjs';

test('each LIVE station is found 5 km away in its own parent frame, without a route or quantum event',()=>{
  assert.equal(new Set(catalog.stations.map(s=>s.id)).size,42);
  for(const st of catalog.stations){
    const xyz=st.meters.slice();xyz[1]+=5000;
    const row={frame:st.parent[0],xyz},sample={at:123,stationFrames:[row]};
    const fix=nearbyStation(sample,'13220821');
    assert.equal(fix?.id,st.id,st.name);
    assert.equal(fix.km,5);
    assert.deepEqual(fix.offset,[0,5,0]);
    assert.equal(fix.frame,st.parent[0]);
    assert.equal(nearbyStation(sample,'unsupported'),null);
  }
});

test('Gaslight external-pad range on either side of the notice and ATC thresholds',()=>{
  const gas=catalog.stations.find(s=>s.name==='Gaslight');
  for(const km of [21,19.8,7.2,6.9,.66]){
    const xyz=gas.meters.map((v,i)=>(v+(i===0?km*1000:0))/1000);
    const text='Zone: P5_L2 Pos: '+xyz.map(v=>v.toFixed(4)+'km').join(' ');
    const rows=stationRows(text);
    const fix=nearbyStation({stationFrames:matchingFrames(rows,rows)},catalog.build);
    assert.equal(fix?.name,'Gaslight');
    assert.ok(Math.abs(fix.km-km)<.001);
  }
  const a=stationRows('Zone: pDvro6 Pos: -298.5402km 314.3776km -88.7516km');
  const b=stationRows('Zone: pvrob Pos: -298.5402km 314.3776km -88.7516km',a);
  assert.equal(nearbyStation({stationFrames:matchingFrames(a,b)},catalog.build)?.name,'Ruin Station');
  assert.deepEqual(stationRows('Zone: pvrob Pos: 1m 1m 1m'),[]);
});

test('independent body coordinates near Seraphim must agree with the ship distance and height above Crusader',()=>{
  const st=catalog.stations.find(s=>s.name==='Seraphim Station');
  for(const distance of [23,19.8,7.2,6.8]){
    const xyz=st.meters.map((v,i)=>i===0?v+distance*1000:v);
    const body=nearStantonBody([-18962176000-xyz[1],-2664960000+xyz[0],xyz[2]]);
    const text='Planet:stanton2 (Load Complete)\nCamPos Planet Zone: '+xyz.join(' ');
    const rows=planetStationRows(text,body);
    assert.ok(Math.abs(nearbyStation({stationFrames:rows},catalog.build).km-distance)<.001);
    assert.deepEqual(planetStationRows(text.replace('stanton2','stanton1'),body),[]);
    assert.deepEqual(planetStationRows(text,{...body,z:body.z+1000}),[]);
    assert.deepEqual(planetStationRows(text,{...body,horizontal:body.horizontal+1000}),[]);
  }
  assert.equal(nearStantonBody([0,0,0]),null);
});
test('Gaslight captured station frame and ambiguous, conflicting, or unknown observations',()=>{
  const rows=stationRows('Zone: P5_L2 Pos: -19125.9409km 10433.0548km 17665.5806km');
  let sample={stationFrames:matchingFrames(rows,rows)};
  assert(Math.abs(nearbyStation(sample,'13220821').km-.529159)<.00001);
  assert.deepEqual(matchingFrames(rows,[{...rows[0],xyz:[0,0,0]}]),[]);
  assert.deepEqual(matchingFrames(rows,[...rows,...rows]),[]);
  assert.equal(nearbyStation({stationFrames:[...rows,{frame:'rs_ext_pyro5_l2',xyz:[10000,0,0]}]},'13220821'),null);
  assert.equal(nearbyStation({stationFrames:[{frame:'root',xyz:[0,0,0]}]},'13220821'),null);
  assert.equal(stationRows('Selected target P5_L2 Pos: 0m 0m 0m').length,0);
});
