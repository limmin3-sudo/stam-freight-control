// Compare the same accepted instances and definitions across two saved replays.
import fs from 'node:fs';
import path from 'node:path';

const [baselineFile, replayFile, output] = process.argv.slice(2);
if (!output) throw Error('Expected baseline evidence.json, new evidence.json, and the report directory');
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
const before = read(baselineFile), after = read(replayFile);
const rules = read(path.join(output, 'accepted-client-rules.json'));
const stations = fs.readFileSync(path.join(output, 'pyro-placements.tsv'),'utf8').trim().split(/\r?\n/).slice(1);
const templateFor = new Map(stations.map(line => {
  const [, template,,,place] = line.split('\t');
  return [place, template];
}));
const definitions = new Map(rules.definitions.map(d => [d.definition, d]));
// Game.log becomes a named logbackup on the next launch. The recorded line offset
// and millisecond timestamp survive that rotation in both copies of the report.
const fileName = r => r.acceptedAtLine.split(' #')[0];
const identity = r => JSON.stringify([r.definition, r.acceptedAtLine.split(' #')[1], r.acceptedAt]);
const current = new Map(after.receipts.map(r => [identity(r), r]));
if (before.scope.build !== after.scope.build || String(rules.build) !== String(after.scope.build) ||
    current.size !== after.receipts.length || current.size < before.receipts.length ||
    new Set(before.receipts.map(identity)).size !== before.receipts.length ||
    !before.receipts.every(r => {
      const match = current.get(identity(r));
      return match && (fileName(r) === fileName(match) || fileName(r) === 'Game.log' &&
        fileName(match).startsWith('Game Build('+after.scope.build+') '));
    })) {
  throw Error('Different builds or acceptance populations');
}
const write = (file, columns, rows) => {
  const cells = row => row.map(value => String(value ?? '').replace(/[\t\r\n]/g,' ')).join('\t');
  fs.writeFileSync(path.join(output,file), [columns,...rows].map(cells).join('\n')+'\n');
};

// Count integer SCU vectors satisfying a sum. No inference about the server's RNG or rounding.
function splits(ranges, total) {
  if (total == null) return ranges.reduce((n,[lo,hi]) => n * BigInt(hi - lo + 1), 1n);
  let ways = Array(total+1).fill(0n);
  ways[0] = 1n;
  for (const [lo, hi] of ranges) {
    let window = 0n;
    ways = ways.map((_, sum) => {
      if (sum >= lo) window += ways[sum-lo];
      if (sum > hi) window -= ways[sum-hi-1];
      return window;
    });
  }
  return ways[total];
}
const comparisons = [];
for (const sample of before.receipts.filter(r => r.lastActive.status === 'needsStops')) {
  const baseline = sample.lastActive, latest = current.get(identity(sample)).lastActive;
  const model = definitions.get(sample.definition);
  const ambiguous = baseline.evidence.filter(e => e.kind === 'marker-observed' && e.value.length > 1);
  // This comparison covers the verified single-resource, one-ambiguous-endpoint layout.
  if (!model || ambiguous.length !== 1 || model.limitations.length ||
      model.orders.length !== baseline.rows.length) throw Error('Unsupported case '+sample.sample);
  const marker = ambiguous[0], role = marker.objective.split('_')[0], end = role === 'pickup' ? 0 : 1;
  const opposite = end === 0 ? 1 : 0, slotType = end === 0 ? 'pickup' : 'delivery';
  const missing = baseline.rows.map((row,i) => row.values[end] == null ? i : -1).filter(i => i >= 0);
  if (missing.length !== 1 || !['pickup','dropoff'].includes(role)) throw Error('Ambiguous index '+sample.sample);
  const rowIndex = missing[0], slot = model.orders[rowIndex][slotType];
  const assignments = new Map();
  for (const [i, order] of model.orders.entries()) {
    for (const [j, property] of [order.pickup,order.delivery].entries()) {
      const value = baseline.rows[i].values[j];
      if (!value) continue;
      if (!templateFor.has(value) || (assignments.has(property) && assignments.get(property) !== value)) throw Error('Unknown placement or contradictory row '+sample.sample);
      assignments.set(property,value);
    }
  }
  const candidates = marker.value.map(s => s.replace(/^pyro\//,'')).filter(place => {
    if (!model.slots[slot].includes(templateFor.get(place))) return false;
    const choice = new Map(assignments).set(slot, place);
    return model.exclusions.every(([a,b]) => !choice.has(a) || !choice.has(b) || choice.get(a) !== choice.get(b));
  });
  const item = baseline.rows[0].values[2], sharedStop = baseline.rows[0].values[opposite];
  if (!baseline.rows.every(r => r.values[opposite] === sharedStop && r.values[2] === item) ||
      !model.orders.every(o => o.cargo === 'ResourceType.'+item && o.quantity?.every(Number.isSafeInteger))) throw Error('Unexpected manifest layout '+sample.sample);
  const totalObjective = (end === 0 ? 'dropoff' : 'pickup')+'_'+marker.objective.split('_')[1]+'_0';
  const totals = new Set(baseline.evidence.filter(e => e.kind === 'quantity-observed' && e.objective === totalObjective &&
    e.value.item === item && e.value.unit === 'SCU').map(e => e.value.amount));
  if (totals.size > 1) throw Error('Conflicting sum '+sample.sample);
  const total = [...totals][0], ways = splits(model.orders.map((o,i) => {
    const qty = baseline.rows[i].values[3];
    return qty == null ? o.quantity : [qty,qty];
  }),total);
  const now = latest.rows[rowIndex]?.values[end];
  if (now && !candidates.includes(now)) throw Error('Runtime and allowed placements disagree '+sample.sample);
  const proof = latest.evidence.find(e => e.objective === marker.objective && e.value === now &&
    e.kind.startsWith('freight-warehouse-'));
  if (now && !proof) throw Error('Missing gateway evidence for '+sample.sample);
  comparisons.push([sample.sample,sample.definition,role,slot,sharedStop,item,candidates.join(' | '),total,ways,
    ways * BigInt(candidates.length),now,latest.status,proof?.kind ?? 'unresolved']);
}
write('blocked-instance-comparison.tsv',['sample','definition','missing_role','slot','opposite_stop','item','allowed_marker_places',
  'logged_total_scu','integer_scu_vectors_per_place','integer_manifests_before_extra_evidence','resolved_place','web_route','confirmation'],comparisons);

// Canonical freight manifests combine like items on the same directed pair of stations.
const manifests = new Map();
for (const receipt of after.receipts) {
  const {rows,status} = receipt.lastActive;
  if (status !== 'planned' || !rows.length || rows.some(r => r.values.some(v => v == null))) continue;
  const legs = new Map();
  for (const row of rows) {
    const [pickup,delivery,item,scu] = row.values;
    const key = JSON.stringify([pickup,delivery,item]);
    legs.set(key,(legs.get(key) || 0)+scu);
  }
  const legsWithScu = [...legs.keys()].sort().map(key => [...JSON.parse(key),legs.get(key)]);
  const key = JSON.stringify(legsWithScu);
  if (!manifests.has(key)) manifests.set(key,{definitions:new Set(),instances:0,legsWithScu});
  const manifest = manifests.get(key);
  manifest.definitions.add(receipt.definition);
  manifest.instances++;
}
write('observed-manifests.tsv',['instances','definitions','operations_json_pickup_delivery_item_scu'],
  [...manifests].sort(([a],[b]) => a.localeCompare(b,'en')).map(([,m]) => [m.instances,[...m.definitions].sort().join(' '),JSON.stringify(m.legsWithScu)]));
console.log(JSON.stringify({build:after.scope.build,baselineInstances:before.receipts.length,replayedInstances:after.receipts.length,
  baselineBlocked:comparisons.length,withSum:comparisons.filter(r=>r[7]!=null).length,
  recovered:comparisons.filter(r=>r[11]==='planned').length,exactInstances:[...manifests.values()].reduce((n,m)=>n+m.instances,0),distinctExactManifests:manifests.size}));
