import test from 'node:test';
import assert from 'node:assert/strict';
import {LogEvidence} from '../integration/log/state.mjs';
import {parseLogLine} from '../integration/log/parser.mjs';

const definition='fb0bb443-95a7-4425-9cd6-0275c113e8bc';
const token='605d0388-4d9f-4e18-bc46-e99c43df1b10';
const mission='00000000-0000-4000-a000-000000000001';
const peer='00000000-0000-4000-a000-000000000002';
const pickup='pickup_'+token+'_0', second='pickup_'+token+'_1', dropoff='dropoff_'+token+'_0';
const join='<Join PU> shard[private-shard] locationId[123]';
const named='<RequestLocationInventory> Player[PrivatePilot] requested inventory for Location[RR_JP_PyroNyx]';
const query='<Query Inventory> Request[22] Inventory[999999:Location:10002]';
const unstow='<CEntityComponentFreightElevatorUIProvider::FillUnstowRequest> [FreightElevatorKioskUIProvider] Kiosk[78] - Processed bindings into transfer request - Entities: 0, Location: 10002 - RequestId: 2, ItemBank: 0';
const lift=state=>'<CSCLoadingPlatformManager::OnLoadingPlatformStateChanged> [Loading Platform] Loading Platform Manager [LoadingPlatformManager_FreightElevator_Util_HangarLarge] Platform state changed to '+state;
const accepted=id=>`<SHUDEvent_OnNotification> Added notification "Contract Accepted: Freight" [2] to queue. MissionId: [${id}]`;
const marker=(id,objective,host)=>`<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [RedWind_CargoHauling_Multi2ToSingle], contractDefinitionId[${definition}], objectiveId [${objective}], zoneHostId [${host}], position [x: 1, y: 2, z: 3]`;
const complete=(id,objective)=>`<ObjectiveUpserted> Received ObjectiveUpserted push message for: mission_id ${id} - objective_id ${objective} - state MISSION_OBJECTIVE_STATE_COMPLETED - created 0 - flags=ShowInLog|`;
const candidates=['Nyx Gateway','Stanton Gateway'].map(name=>({name,system:'pyro',basis:'jump-point-relative'}));
const locations={match:()=>({status:'ambiguous',candidates}),get:()=>null};
function setup(role=pickup, build='13220821'){
  const evidence=new LogEvidence({locations});
  let line=0;
  const add=(second,body,source={})=>{
    const at=new Date(Date.UTC(2026,0,1,0,0,second)).toISOString();
    evidence.ingest('<'+at+'> '+(body.startsWith('[CIG]')?'':'[Notice] ')+body,{input:'log',generation:1,line:++line,...source});
  };
  add(0,'[CIG] build_version['+build+']'); add(0,'<AccountLoginCharacterStatus_Character> Character: - geid 12345 - accountId 444 - name PrivatePilot - state STATE_CURRENT');
  add(1,join); add(2,accepted(mission)); add(2,accepted(peer));
  add(3,marker(mission,role,'100')); add(3,marker(peer,pickup,'100'));
  const at=id=>(evidence.snapshot().contracts.find(c=>c.missionId===id)?.gatewayObjectives||[]);
  return {add,at};
}
function pickupEvidence(fixture){
  fixture.add(10,named); fixture.add(10,query); fixture.add(20,unstow); fixture.add(25,complete(mission,pickup));
}

test('a solo pickup identifies its exact PU host and the distinct pickup in this build',()=>{
  const f=setup();
  f.add(4,marker(mission,second,'200')); f.add(4,marker(peer,second,'200'));
  assert.deepEqual(f.at(peer),[]);
  pickupEvidence(f);
  assert.deepEqual(f.at(peer).map(x=>[x.objectiveId,x.name,x.basis]),[
    [pickup,'Nyx Gateway','freight-warehouse-and-zone-host'],
    [second,'Stanton Gateway','freight-warehouse-and-excluded-stop']]);
  assert.equal(f.at(peer)[1].confirmation.excludedBy.definition,definition);
  f.add(26,complete(mission,pickup));
  assert.equal(f.at(peer).length,2);
  const otherBuild=setup(pickup,'88888888');
  otherBuild.add(4,marker(mission,second,'200')); otherBuild.add(4,marker(peer,second,'200')); pickupEvidence(otherBuild);
  assert.deepEqual(otherBuild.at(peer).map(v=>v.name),['Nyx Gateway']);
});

test('query adjacency, warehouse number, solo participation, join and time bound protect peer receipts',()=>{
  for(const change of ['not-adjacent','number','session','generation','shared','other-joined','late','future']){
    const f=setup();
    if(change==='shared')f.add(5,`<MissionShared> Received share push message: missionId[${mission}], ownerId[12345]`);
    if(change==='other-joined')f.add(5,`<PlayerJoined> Received PlayerJoined push message for: mission_id ${mission} - player_id 56789`);
    f.add(10,named);
    if(change==='not-adjacent')f.add(10,'unrelated line');
    f.add(10,query,change==='generation'?{generation:2}:{});
    if(change==='session')f.add(11,join);
    f.add(20,change==='number'?unstow.replace('10002','10003'):unstow);
    if(change!=='future')f.add(change==='late'?34:25,complete(mission,pickup));
    assert.deepEqual(f.at(peer),[],change);
  }
});

test('a delivery requires the platform cycle and a matching refreshed warehouse on its other side',()=>{
  const f=setup(dropoff);
  f.add(10,named); f.add(10,query);
  f.add(16,lift('LoweringPlatform')); f.add(20,lift('ClosedIdle')); f.add(21,complete(mission,dropoff));
  assert.deepEqual(f.at(peer),[]);
  f.add(22,named); f.add(22,query);
  assert.deepEqual(f.at(peer).map(x=>x.name),['Nyx Gateway']);
  const g=setup(dropoff);
  g.add(10,named);g.add(10,query);g.add(16,lift('LoweringPlatform'));g.add(20,lift('ClosedIdle'));
  g.add(21,complete(mission,dropoff));g.add(22,named);g.add(22,query.replace('10002','10003'));
  assert.deepEqual(g.at(peer),[]);
});

test('competing same-host confirmations do not resolve a third objective and parsing drops private fields',()=>{
  const third='00000000-0000-4000-a000-000000000003';
  const f=setup();
  f.add(4,accepted(third)); f.add(4,marker(third,pickup,'100')); pickupEvidence(f);
  f.add(40,named.replace('PyroNyx','PyroStanton')); f.add(40,query.replace('10002','10003'));
  f.add(45,unstow.replace('10002','10003')); f.add(50,complete(third,pickup));
  assert.deepEqual(f.at(peer),[]);
  for (const raw of [join,query,unstow]){
    const event=parseLogLine('<2026-01-01T00:00:01.000Z> [Notice] '+raw,{line:1}).event;
    assert.ok(event);assert.doesNotMatch(JSON.stringify(event),/private-shard|999999|Kiosk|ItemBank/);
  }
});

test('a contradictory distinct-stop pair cannot pass either host to a sibling receipt',()=>{
  const grouped='00000000-0000-4000-a000-000000000003';
  const f=setup();
  f.add(4,accepted(grouped)); f.add(4,marker(grouped,pickup,'100')); f.add(4,marker(grouped,second,'200'));
  pickupEvidence(f);
  f.add(40,named); f.add(40,query); f.add(45,unstow); f.add(50,complete(grouped,second));
  assert.deepEqual(f.at(peer),[]);
});
