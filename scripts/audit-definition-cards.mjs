// Offline acceptance probe. The only game-specific inputs for each synthetic card
// are its build, contract definition ID and internal name. No measured quantities
// or actual players' receipts are used.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {LogEvidence} from '../integration/log/state.mjs';
import {index, projectReceipts} from '../integration/log/project-receipts.mjs';

const [evidencePath, candidateTable, outputPath, quantityTable, verify] = process.argv.slice(2);
if (!outputPath) throw Error('Expected private evidence.json, availability-candidates.tsv and a TSV output path');
if (verify && verify !== '--verify-board') throw Error('Unknown verification option');
const {scope, definitions} = JSON.parse(fs.readFileSync(evidencePath,'utf8'));
const candidates = new Set(fs.readFileSync(candidateTable,'utf8').trim().split(/\r?\n/).slice(1).map(row => row.split('\t')[0]));
const expected = new Map();
if (quantityTable) {
  for (const row of fs.readFileSync(quantityTable, 'utf8').trim().split(/\r?\n/).slice(1)) {
    const columns = row.split('\t');
    expected.set(columns[0], JSON.parse(columns[7]));
  }
  if (expected.size !== definitions.length) throw Error('Different static-audit and reception populations');
}
const source = {input:'synthetic',generation:1};
const time = '2000-01-01T12:00:00.000Z';
const marker = [24.125, -79.25, 98.0625];
if (index.match(marker,{gameBuild:{status:'known',value:scope.build}}).candidates.length) throw Error('Synthetic coordinate must have no location match');
const safe = value => String(value ?? '').replace(/[\r\n\t]+/g,' ');
const results = [];
globalThis.fetch = async () => { throw Error('Offline definition probe'); };
for (const d of definitions) {
  const hex = createHash('sha256').update('STAM QA '+d.id).digest('hex');
  const id = [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
  const state = new LogEvidence({locations:index});
  state.ingest('<'+time+'> [CIG] build_version['+scope.build+']',{...source,line:1});
  state.ingest('<'+time+'> [Notice] <SHUDEvent_OnNotification> Added notification "Contract Accepted: STAM QA" [1] to queue. New queue size: 1, MissionId: ['+id+'], ObjectiveId: []',{...source,line:2});
  state.ingest('<'+time+'> [Notice] <CLocalMissionPhaseMarker::CreateMarker> Creating objective marker: missionId ['+id+'], contract ['+d.name+'], contractDefinitionId['+d.id+'], objectiveId [probe_unknown], markerEntityId [1], zoneHostId [1], position [x: '+marker[0]+', y: '+marker[1]+', z: '+marker[2]+']',{...source,line:3});
  const {cards} = await projectReceipts(state.snapshot());
  if (cards.length !== 1 || cards[0].id !== id) throw Error('Synthetic acceptance lost or duplicated for '+d.id);
  const shipments = cards[0].shipments;
  const named = shipments.filter(row => Boolean(row.cargo?.[1]));
  const countedItems = [];
  const exactResources = [];
  shipments.forEach((row, i) => {
    const parcel = row.parcelContents;
    if (parcel) {
      if (parcel.resource && Number.isFinite(parcel.scu) && parcel.scu > 0) {
        exactResources.push([parcel.resource, parcel.scu]);
      }
      countedItems.push([row.cargo?.[1] || null,parcel.itemCount]);
      return;
    }
    if (!row.cargo?.[1] || !Number.isFinite(row.scu) || row.scu <= 0) return;
    if (cards[0].mission.cargo[i]?._quantityBounds?.unit === 'items' || row.cargoShape === 'cryopod' || row.cargo[1] === 'CryoPod') {
      countedItems.push([row.cargo[1],row.scu]);
      return;
    }
    exactResources.push([row.cargo[1],row.scu]);
  });
  const rules = cards[0].mission.cargo.map(row => ({
    item:row.commodity || null,
    unit:row._quantityBounds?.unit || null,
    min:row._quantityBounds?.min ?? null,
    max:row._quantityBounds?.max ?? null,
    source:row._catalog?.source || null,
    definition:row._catalog?.id || null,
    ...(row._parcelContents ? {parcel:row._parcelContents} : {})
  }));
  const comparisons = (expected.get(d.id) || []).map((order, i) => {
    const rule = rules[i];
    if (!rule) return 'no_projected_order';
    if (order.name && order.name !== rule.item) return 'different_item';
    if (order.contentsScu != null) {
      const parcel = shipments[i].parcelContents;
      if (!parcel || parcel.scu !== order.contentsScu || parcel.scuPerItem !== order.contentsScuPerItem ||
          parcel.itemCount !== order.itemCount) return 'different_parcel_contents';
      if (order.resource) return parcel.resource === order.resource ? 'matched_parcel_contents' : 'different_parcel_resource';
      const candidates = values => [...(values || [])].sort().join('|');
      return !parcel.resource && candidates(parcel.candidates) === candidates(order.candidates)
        ? 'matched_parcel_volume_only' : 'different_parcel_candidates';
    }
    if (order.state === 'range_scu') {
      if (shipments[i].scu > 0) return 'unexpected_exact_amount';
      return rule.unit === 'SCU' && rule.min === order.min && rule.max === order.max ? 'matched_range' : 'different_range';
    }
    if (order.fixed) {
      const amount = shipments[i].parcelContents?.scu ?? shipments[i].scu;
      return amount === order.fixed ? 'matched_fixed' : 'different_amount';
    }
    if (order.state === 'zero_max_unconfirmed') return shipments[i].scu > 0 ? 'unexpected_exact_amount' : 'unconfirmed_amount';
    return order.state;
  });
  if (verify && candidates.has(d.id)) {
    const orders = expected.get(d.id);
    const mismatch = comparisons.findIndex((status, i) =>
      status.startsWith('different_') || status === 'unexpected_exact_amount' ||
      status === 'no_projected_order' && (orders[i].fixed > 0 || orders[i].contentsScu > 0 || orders[i].state === 'range_scu')
    );
    if (mismatch >= 0) throw Error(`Definition ${d.id}, order ${mismatch}: ${comparisons[mismatch]}`);
  }
  results.push([d.id,Number(candidates.has(d.id)),d.orders.length,shipments.length,named.length,
    exactResources.length,JSON.stringify(exactResources),JSON.stringify(rules),JSON.stringify(countedItems),JSON.stringify(comparisons)]);
}
fs.mkdirSync(path.dirname(path.resolve(outputPath)),{recursive:true});
fs.writeFileSync(outputPath, [
  ['definition_id','board_candidate','source_orders','projected_rows','rows_with_item','rows_with_item_and_scu','projected_item_scu','projected_order_rules','projected_item_counts','source_order_comparison'],
  ...results.sort((a,b)=>a[0].localeCompare(b[0]))
].map(row => row.map(safe).join('\t')).join('\n')+'\n');
for (const [group,rows] of [['all',results],['board',results.filter(r=>r[1])]]) {
  console.log(group,JSON.stringify({definitions:rows.length,anyNamed:rows.filter(r=>r[4]).length,
    anyExact:rows.filter(r=>r[5]).length,exactRows:rows.reduce((s,r)=>s+r[5],0)}));
}
