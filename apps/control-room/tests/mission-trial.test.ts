import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDraft, itinerary, jobVolume, samples, shipmentUnit } from '../src/mission-trial.ts';

test('cryopod order counts retain their units in both locales and across saved receipts', () => {
  const freight=samples[0]?.shipments[0];
  assert.ok(freight);
  const pod={...freight,cargoShape:'cryopod'};
  assert.equal(shipmentUnit([pod],false,4),'포드');
  assert.equal(shipmentUnit([pod],true,1),'pod');
  assert.equal(shipmentUnit([{...freight,cargo:['냉동포드','CryoPod']}],true,4),'pods');
  assert.equal(shipmentUnit([pod,freight],true),'planned SCU');
  assert.equal(shipmentUnit([freight],false),'SCU');
});

test('split deliveries retain contract ownership, quantities and unload destinations', () => {
  const contract = samples.find(sample=>sample.id==='outpost')!;
  const other = samples.find(sample=>sample.id==='supply')!;
  const jobs = [contract,other];
  const stops = itinerary({...emptyDraft(),jobs});
  assert.deepEqual(stops.map(s=>s.place), ['hurston','arccorp','microtech','crusader','arccorp','microtech']);
  assert.equal(jobVolume(contract),24);
  for (const job of jobs) for (const row of job.shipments) {
    const movements=stops.flatMap(stop=>stop.tasks.filter(t=>t.job.id===job.id && t.shipment.id===row.id)
      .map(t=>[stop.place,t.load,t.shipment.scu]));
    assert.deepEqual(movements,[[row.from,true,row.scu],[row.to,false,row.scu]]);
  }
});
