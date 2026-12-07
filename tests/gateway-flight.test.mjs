import {test} from 'node:test';
import assert from 'node:assert/strict';
import atlas from '../data/log-location-index.json' with {type:'json'};
import links from '../data/navigation-jumps.json' with {type:'json'};
import catalog from '../data/atc-stations.json' with {type:'json'};
import {fixedStationLocator,orbitalMarker} from '../integration/log/atc-stations.mjs';
import {passageMotion} from '../integration/log/passage-motion.mjs';

test('gateway proximity follows the physical station in the registered system',()=>{
  const locate=fixedStationLocator();
  for(const st of catalog.stations.filter(p=>p.systemMeters)){
    const origin=st.systemMeters;
    for(const distance of [25.1,21,19.9,7.1,6.9,0.7]){
      const ship={system:st.system,frame:'test',xyz:[origin[0]+distance*1000,...origin.slice(1)],at:10};
      const fix=locate(ship,catalog.build);
      if(distance>25)assert.equal(fix,null);
      else{assert.equal(fix?.id,st.id);assert.ok(Math.abs(fix.km-distance)<0.001);}
      assert.equal(locate(ship,'unknown'),null);
    }
  }
  const aperture=atlas.locations.find(p=>p.name==='Pyro-Stanton Jump Point');
  assert.equal(locate({system:'pyro',xyz:aperture.position,at:99},catalog.build),null);
});

test('opposite inventory endpoints in the same ship and session confirm one jump',()=>{
  const track=passageMotion(new Map(),links);
  const line=(stamp,place)=>'<2026-12-07T'+stamp+'Z> [Notice] <RequestLocationInventory> Player[pilot] requested inventory for Location['+place+'] [Team_CoreGameplayFeatures][Inventory]';
  const from=line('15:40:22.571','RR_JP_PyroStanton'),to=line('15:44:16.514','RR_JP_StantonPyro');
  track.observeLog(from,'ship');assert.equal(track.jump(),null);
  track.observeLog(to,'ship');assert.equal(track.jump()?.to,'stanton');
  const first=track.jump();track.observeLog(to,'ship');assert.equal(track.jump(),first);
  track.reset();track.observeLog(from,'ship');track.observeLog(to,'another ship');assert.equal(track.jump(),null);
  track.reset();track.observeLog(from,'ship');track.observeLog(line('15:42:01.000','Other'),'ship');track.observeLog(to,'ship');assert.equal(track.jump(),null);
});

test('all six body-relative markers are identified with the correct signed axes',()=>{
  for(const [i,axis] of [[0,0,1],[0,0,-1],[0,1,0],[0,-1,0],[1,0,0],[-1,0,0]].entries()){
    const rows=[{frame:'pyro6',xyz:axis.map(v=>v*424366)}];
    assert.equal(orbitalMarker(rows)?.name,'OM-'+(i+1));
    assert.equal(orbitalMarker([{frame:'pyro6',xyz:axis.map(v=>v*500000)}]),null);
  }
});
