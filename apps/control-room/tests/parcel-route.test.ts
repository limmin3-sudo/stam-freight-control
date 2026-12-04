import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyDraft, jobVolume, receiptRouteLabel, shipmentScu} from '../src/mission-trial.ts';
import type {Job} from '../src/mission-trial.ts';
import {calculateFlight, missionFor} from '../src/flight-engine.mjs';
import {quantityPlan} from '../src/mission-quantities.mjs';
import {quantityBasis} from '../src/quantity-basis.ts';
import {planningPartner} from '../src/partner-policy.ts';
import {reviewReceipt} from '../src/receipt-edit.mjs';
import {blankRun, completeStep, startRun} from '../src/flight-session.ts';

test('issued parcel resource volumes stay with their own contract; no cargo boxes are synthesized',()=>{
  const jobs:Job[]=[1,2].map((itemCount,index)=>({
    id:'parcel-fixture-'+index,title:['같은 제목','Same title'],pay:0,
    shipments:[{id:'shipment-'+index,cargo:['철','Iron'],from:'hurston',to:'arccorp',scu:0,
      parcelContents:{itemCount,scuPerItem:0.125,scu:itemCount*0.125,resource:'Iron',occupancy:{unit:'microSCU',value:121441}}}]
  }));
  for(const job of jobs){
    const expected=job.shipments[0]!.parcelContents!.scu;
    const quantity=quantityPlan(missionFor(job));
    assert.equal(shipmentScu(job.shipments[0]!),expected);
    assert.equal(jobVolume(job),expected);
    assert.equal(quantity.scu,expected);
    assert.equal(quantity.deliveries[0]?.total,expected);
    assert.equal(quantity.deliveries[0]?.confirmed,true);
    assert.equal(quantity.ready,false);
    assert.equal(quantityBasis(job,'en'),'Parcel contents at issue · Grid layout unknown');
    assert.equal(quantityBasis(job,'ko'),'지급 시 소포 내용물 확인 · 격자 배치 미확인');
    assert.equal(receiptRouteLabel(job,true),'Route ready');
    const receipt={...job,state:'incomplete' as const,signature:'parcel-fixture'};
    const saved=reviewReceipt(receipt,receipt,false);
    assert.equal(shipmentScu(saved.shipments[0]!),expected);
    assert.equal(quantityPlan(missionFor(saved),false).ready,false);
  }
  const partner=planningPartner(jobs,'navigator');
  assert.equal(partner,'operator');
  const draft={...emptyDraft(),partner,jobs};
  const plan=calculateFlight(draft);
  assert.equal(plan.mode,'simple');
  assert.equal(plan.peak,0.375);
  assert.equal(plan.initialPacking.boxes.length,0);
  for(const type of ['pickup','delivery']){
    const handled=plan.visits.flatMap(v=>v.events).filter(e=>e.type===type);
    assert.deepEqual(jobs.map(j=>handled.find(e=>e.missionId===j.id)?.scu),[0.125,0.25]);
    assert(handled.every(e=>!e.containers));
  }
  let run=startRun(blankRun(plan));
  let seenPickup=false;
  while(!run.finished){
    const visit=plan.visits[run.index]!;
    run=completeStep(plan,run);
    assert.deepEqual(run.aboard,[]);
    if(visit.events.some(e=>e.type==='pickup')){
      seenPickup=true;
      assert.equal(run.loadScu,0.375);
    }
  }
  assert(seenPickup);
  assert.equal(run.loadScu,0);
  // An explicitly requested grid calculation must never turn fractional contents into a whole crate.
  assert.throws(()=>calculateFlight({...draft,partner:'navigator'}));
});
