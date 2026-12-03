import test from 'node:test';
import assert from 'node:assert/strict';
import {LogEvidence} from '../integration/log/state.mjs';
import {inboxCards} from '../integration/inbox-core.mjs';
import {parseLogLine} from '../integration/log/parser.mjs';

test('a local route exposes only the projected origin, and a new session clears place evidence',()=>{
  const evidence=new LogEvidence();
  const feed=(time,text,line)=>evidence.ingest(`<2026-12-01T12:00:0${time}.000Z> ${text}`,{input:'live-log',line});
  const scope=()=>evidence.snapshot().navigation.scopes[0];
  feed(0,'[Notice] <Calculate Route> [ItemNavigation][CL][1] | NOT AUTH | TEST_1[1]|CSCItemNavigation::CalculateRoute|Projected Start Location is 허스턴 for route to destination Gaslight [Team_CGP4][QuantumTravel]',1);
  assert.deepEqual(scope().lastPlace,{kind:'projected-origin',name:'Hurston',at:'2026-12-01T12:00:00.000Z',line:1});
  feed(1,'[Notice] <RequestLocationInventory> Player[Test] requested inventory for Location[RR_P5_L2]',2);
  assert.equal(scope().lastPlace.name,'Gaslight');
  assert.equal(scope().currentPositionVerified,false);
  feed(2,'[Notice] <Update Inventory Location> Player [Test] is changing location. Landing [12] -> [0]. Location [12] -> [34]. Pending [0]',3);
  assert.equal(scope().lastPlace.changedAt,'2026-12-01T12:00:02.000Z');
  feed(3,"[Trace] @session: 'new'",4);
  assert.equal(scope().lastPlace,null);
});

const id='77777777-7777-4777-8777-777777777777',definition='ad7fe12b-b1fb-48f9-8347-8c12f8dcad79';
test('quantum routing and arrival preserve the last named observation until a new inventory request',()=>{
  const evidence=new LogEvidence();
  const feed=(at,body,line)=>evidence.ingest(`<2026-12-03T${at}Z> [Notice] ${body}`,{input:'live-log',line});
  const scope=()=>evidence.snapshot().navigation.scopes[0];
  const ship='[ItemNavigation][CL][1] | NOT AUTH | TEST_1[1]|CSCItemNavigation::';
  feed('11:04:41.718',`<Calculate Route> ${ship}CalculateRoute|Projected Start Location is 파이로 게이트웨이 for route to destination NewBabbage_LOC [Team_CGP4][QuantumTravel]`,3861);
  const origin=scope().lastPlace;
  assert.equal(origin.name,'Pyro Gateway');
  feed('11:10:51.035',`<Quantum Drive Arrived - Arrived at Final Destination> ${ship}OnQuantumDriveArrived|Quantum Drive has arrived at final destination [Team_CGP4][QuantumTravel]`,4090);
  assert.deepEqual(scope().lastPlace,origin);
  feed('11:11:29.564','<RequestLocationInventory> Player[Test] requested inventory for Location[Stanton4_NewBabbage] [Team_CoreGameplayFeatures][Inventory]',4181);
  assert.deepEqual(scope().lastPlace,{kind:'inventory',name:'New Babbage',at:'2026-12-03T11:11:29.564Z',line:4181});
  assert.equal(scope().currentPositionVerified,false);
});
const stamp='<2026-11-05T10:00:00.000Z> [Notice] ';
const accepted=stamp+`<SHUDEvent_OnNotification> Added notification "Contract Accepted: Junior small haul | from Ashland" [1] to queue. MissionId: [${id}], ObjectiveId: [pickup_test_0]`;
// Deliberately unrecognised synthetic name: this tests preservation, not a claim
// about the template emitted by any particular live game build.
const marker=(def=definition)=>stamp+`<CLocalMissionPhaseMarker::CreateMarker> missionId [${id}], contract [Unrecognised_Template], contractDefinitionId[${def}], objectiveId [pickup_test_0], zoneHostId [42], position [x: 1, y: 2, z: 3]`;
test('an accepted receipt survives an unrecognised template marker with its definition and quantity evidence',()=>{
 const e=new LogEvidence();e.ingest(accepted);assert.equal(inboxCards(e.snapshot()).cards.length,1);
 e.ingest(marker());e.ingest(stamp+`<SHUDEvent_OnNotification> Added notification "New Objective: Deliver 0/8 SCU of Processed Food to Seer's Canyon" [2] to queue. MissionId: [${id}], ObjectiveId: [dropoff_test_0]`);
 const s=e.snapshot();assert.equal(s.contracts.length,0);assert.equal(s.pendingContracts.length,1);
 const c=s.pendingContracts[0];assert.equal(c.classification,'unverified');assert.equal(c.definitionId,definition);assert.equal(c.markerObservations.length,1);assert.equal(c.quantityObservations[0].total,8);assert.equal(c.planning.allowed,false);
 assert.equal(inboxCards(s).cards.length,1);assert.equal(inboxCards(s).cards[0].rows[0].scu,8);
});
test('unknown templates retain terminal and conflicting evidence, and unaccepted markers do not create cards',()=>{
 const e=new LogEvidence();e.ingest(marker());assert.equal(inboxCards(e.snapshot()).cards.length,0);
 e.ingest(accepted);e.ingest(marker('88888888-8888-4888-8888-888888888888'));
 assert.equal(inboxCards(e.snapshot()).cards[0].conflict,true);
 const ended=new LogEvidence();ended.ingest(accepted);ended.ingest(marker());ended.ingest(stamp+`<SHUDEvent_OnNotification> Added notification "Contract Complete: Junior small haul" [3] to queue. MissionId: [${id}], ObjectiveId: [dropoff_test_0]`);
 assert.equal(inboxCards(ended.snapshot()).cards[0].ended,true);
});

test('receipt preservation has no company/title whitelist and accepts HUD formatting around the acceptance prefix',()=>{
 for(const company of ['Red Wind Linehaul','Covalex','Ling Family','Dead Saints'])for(const language of ['Contract Accepted','계약 수락']){
  const e=new LogEvidence();e.ingest(accepted.replace('Contract Accepted: Junior small haul | from Ashland',`<font color="#abc">${language}</font>: ${company} contract`));
  assert.equal(inboxCards(e.snapshot()).cards.length,1,company+' before marker');
  e.ingest(marker());const cards=inboxCards(e.snapshot()).cards;assert.equal(cards.length,1,company+' after marker');assert.equal(cards[0].title,company+' contract');
 }
});

test('both observed hauling template families are recognised without a company restriction',()=>{
 for(const template of ['HaulCargo_SingleToMulti_Interstellar_Bulk_AltUnpro_Trit','RedWind_Pyro_SmallGrade_Solar_HH_TradepostToStation_Silicon_CargoHauling_Multi2ToSingle','RedWind_Pyro_SmallGrade_Solar_HH_TradepostToOutpost_ProcessedFood_CargoHauling_SingleToMulti3','OtherCompany_CargoHauling_SingleToMulti'])assert.equal(parseLogLine(marker().replace('Unrecognised_Template',template),{}).event.hauling,true,template);
 for(const template of ['SalvageCargo','Combat_Template','NotCargoHauling'])assert.equal(parseLogLine(marker().replace('Unrecognised_Template',template),{}).event.hauling,false,template);
});

test('Korean request acceptance and quantity-first delivery notifications form one receipt',()=>{
 const e=new LogEvidence();
 e.ingest(accepted.replace('Contract Accepted: Junior small haul | from Ashland','의뢰 수락: 테스트 운송: '));
 e.ingest(accepted.replace('Contract Accepted: Junior small haul | from Ashland','새로운 목표: 0/24 SCU의 질소를 파이로 시스템에 전달하세요: ').replace('pickup_test_0','dropoff_test_0'));
 const cards=inboxCards(e.snapshot()).cards;
 assert.equal(cards.length,1);
 assert.equal(cards[0].title,'테스트 운송');
 assert.equal(cards[0].rows[0].scu,24);
 assert.equal(cards[0].rows[0]._dropoffText,'파이로 시스템');
});

test('STAM 2.6.8 distinguishes acceptance, goal completion, contract endings and credit awards',()=>{
 const notice=label=>accepted.replace('Contract Accepted: Junior small haul | from Ashland',label);
 const e=new LogEvidence();
 for(const prefix of ['의뢰 가능','계약 철회','목표 달성']) e.ingest(notice(prefix+': 테스트'));
 assert.equal(inboxCards(e.snapshot()).cards.length,0);
 e.ingest(notice('의뢰 수락: 시험 의뢰'));
 e.ingest(notice('목표 달성: 8/8 SCU의 질소를 로어빌( LORVILLE )에 전달하세요'));
 const card=inboxCards(e.snapshot(),[{id:'l',name:'Lorville'}]).cards[0];
 assert.equal(card.koreanTitle,'시험 의뢰');
 assert.equal(card.ended,false);
 assert.equal(card.rows[0].dropoffId,'l');
 assert.equal(card.rows[0].scu,8);
 e.ingest(notice('의뢰 완료: 시험 의뢰'));
 assert.equal(inboxCards(e.snapshot()).cards[0].ended,true);
 assert.equal(parseLogLine(notice('계약 실패: 시험 의뢰'),{}).event.completion,'Fail');
 const award=parseLogLine(notice('12,000에게 aUEC 수여됨'),{}).event;
 assert.equal(award.type,'credit-award-observed');
 assert.equal(award.amount,12000);
 const pods=parseLogLine(notice('새로운 목표: 0/4 냉동 포드를 로어빌로 운송하세요'),{}).event;
 assert.equal(pods.unit,'count');
 assert.equal(pods.total,4);
});

test('formatting tags and spaced quantities preserve a Korean cargo goal and qualified terminal name',()=>{
 const evidence=new LogEvidence();evidence.ingest(accepted);
 const goal='새 목표: Pyro III의 L3 Lagrange에 위치한 Patch City에 <b>0</b> / <b>18</b> SCU의 Hydrogen을(를) 배달하세요';
 evidence.ingest(accepted.replace('Contract Accepted: Junior small haul | from Ashland',goal).replace('pickup_test_0','dropoff_test_1'));
 const [card]=inboxCards(evidence.snapshot(),[{id:'planet',type:'Planet',name:'Pyro III'},{id:'patch',name:'Patch City'}]).cards;
 assert.deepEqual(card.rows.map(r=>[r.commodity,r.dropoffId,r.scu]),[['Hydrogen','patch',18]]);
});
