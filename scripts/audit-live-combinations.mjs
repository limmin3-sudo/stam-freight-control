// Model the freight order slots of accepted definitions against the same-build DataCore export.
// Usage: node scripts/audit-live-combinations.mjs evidence.json complete-types locations output-directory [pyro-placements.tsv] [world-placements.tsv]
import fs from 'node:fs';
import path from 'node:path';

const [evidencePath, recordsDir, locationsDir, outputDir, placementFile, worldPlacementFile] = process.argv.slice(2);
if (!outputDir) throw Error('Expected evidence.json, DataCore type directory, location-record directory, and output directory');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const evidence = read(evidencePath);
const tagRecords = read(path.join(recordsDir, 'TagDatabase.json'));
const parents = new Map();
function readTags(nodes, ancestors = []) {
  for (const node of nodes || []) {
    parents.set(node._RecordId_, ancestors);
    readTags(node.children, [...ancestors, node._RecordId_]);
  }
}
readTags(tagRecords._RecordValue_.tags);
const locations = [];
function tagSet(positive, negative = []) {
  const ids = refs => new Set(refs.map(t => t?._RecordId_).filter(Boolean));
  const allow = ids(positive), deny = ids(negative);
  const direct = new Set([...allow].filter(id => !deny.has(id)));
  const ancestors = new Set([...allow].flatMap(t => [t, ...(parents.get(t) || [])]));
  const inherited = new Set([...ancestors].filter(t => ![t, ...(parents.get(t) || [])].some(id => deny.has(id))));
  return {direct, inherited};
}
for (const file of fs.readdirSync(locationsDir, {recursive: true}).filter(f => f.endsWith('.json'))) {
  const record = read(path.join(locationsDir, file));
  const data = record._RecordValue_.locationData;
  if (record._RecordValue_._Type_ !== 'MissionLocationTemplate' || !data || data.disabled) continue;
  const tags = {General: tagSet(data.generalTags.tags)};
  for (const [type, field] of [['Produces','producesTags'], ['Consumes','consumesTags']]) {
    if (data[field]) tags[type] = tagSet(data[field].positiveTags, data[field].negativeTags);
  }
  locations.push({id: record._RecordId_, name: record._RecordName_, tags});
}
if (!locations.length || new Set(locations.map(l => l.id)).size !== locations.length) throw Error('Invalid mission-location record index');
locations.sort((a, b) => a.name.localeCompare(b.name));
const worldIdsByName = new Map();
function readPlacements(file, idIndex) {
  const places = new Map();
  if (!file) return places;
  const [header, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const columns = header.split('\t');
  for (const line of lines) {
    const fields = line.split('\t');
    const field = key => fields[columns.indexOf(key)];
    const template = field('mission_location_template');
    if (field('build') !== String(evidence.scope.build) || !locations.some(l => l.name === template && l.id === field('template_id'))) throw Error('Placement build/template mismatch: '+template);
    if (!field('starmap_id')) throw Error('Missing placement starmap_id');
    if (!places.has(template)) places.set(template, []);
    places.get(template).push(field('starmap_id'));
    if (idIndex) {
      if (!idIndex.has(field('place'))) idIndex.set(field('place'), new Set());
      idIndex.get(field('place')).add(field('starmap_id'));
    }
  }
  return places;
}
const placedStations = readPlacements(placementFile), worldPlaces = readPlacements(worldPlacementFile, worldIdsByName);

const receipts = Map.groupBy(evidence.receipts, r => r.definition);
// Use precisely the same board-eligibility gates and subtype handling as the availability audit.
const [boardHeader, ...boardRows] = fs.readFileSync(path.join(outputDir,'availability-candidates.tsv'),'utf8').trimEnd().split(/\r?\n/);
const idColumn = boardHeader.split('\t').indexOf('definition_id');
if (idColumn < 0) throw Error('Missing definition_id in availability-candidates.tsv');
const boardIds = new Set(boardRows.map(row => row.split('\t')[idColumn]));
const definitions = evidence.definitions.filter(d => receipts.has(d.id) || boardIds.has(d.id));
if (definitions.filter(d => boardIds.has(d.id)).length !== boardIds.size) throw Error('Availability index contains unknown definitions');
const generators = new Map();
const templates = new Map();
function recordValue(type, name, cache) {
  if (!cache.has(name)) cache.set(name, read(path.join(recordsDir, type, name + '.json'))._RecordValue_);
  return cache.get(name);
}
function sourceProperties(d) {
  const generator = recordValue('ContractGenerator', d.generator, generators);
  const template = recordValue(d.brokerId ? 'MissionBrokerEntry' : 'ContractTemplate', d.template, templates);
  for (const group of generator.generators) {
    const list = [group[d.section]].flat(1);
    const contract = list.find(c => c?.id === d.id);
    if (!contract) continue;
    const properties = new Map();
    for (const entries of [template.contractProperties || template.properties, group.contractParams?.propertyOverrides, contract.paramOverrides?.propertyOverrides]) {
      const pointers = new Map((entries || []).filter(p => p._Pointer_).map(p => [p._Pointer_, [p.missionVariableName, p.extendedTextToken].filter(Boolean)]));
      for (const p of entries || []) if (p.value) {
        for (const key of [p.missionVariableName, p.extendedTextToken].filter(Boolean)) properties.set(key, {value: p.value, pointers});
      }
    }
    const params = [group.contractParams, contract.paramOverrides];
    const limitations = [];
    if (contract.subContracts?.length) limitations.push('subcontracts');
    if (contract.contractPlugins?.length) limitations.push('contract-plugins');
    if (template.modifiers?.length || params.some(p => p?.modifierOverrides?.length)) limitations.push('modifiers');
    if (params.some(p => p?.propertyTagReplacement?.length)) limitations.push('tag-replacements');
    if (template.objectiveTokens?.some(t => t?.objectiveHandler?.haulingOrders?.length && t.objectiveHandler.haulingLimitProperty)) limitations.push('hauling-limit');
    return {properties, limitations};
  }
  throw Error('Generator binding missing for ' + d.id);
}

const selectorCache = new Map();
function selectLocations(value, inherited) {
  const tagConditions = value.matchConditions.filter(c => c._Type_ === 'DataSetMatchCondition_TagSearch');
  if (!tagConditions.length || tagConditions.some(c => !['General','Produces','Consumes'].includes(c.tagType) || !c.tagSearch?.length)) return null;
  const queries = tagConditions.map(c => ({type:c.tagType, terms:c.tagSearch.map(term => [
    term.positiveTags.map(t => t?._RecordId_), term.negativeTags.map(t => t?._RecordId_)
  ])}));
  if (queries.some(query => query.terms.flat(2).some(id => !parents.has(id)))) return null;
  const key = JSON.stringify([inherited, queries]);
  if (!selectorCache.has(key)) selectorCache.set(key, locations.filter(loc => {
    return queries.every(({type, terms}) => {
      const tags = loc.tags[type]?.[inherited ? 'inherited' : 'direct'];
      return tags && terms.some(([yes, no]) => yes.every(t => tags.has(t)) && no.every(t => !tags.has(t)));
    });
  }).map(loc => loc.name));
  return selectorCache.get(key);
}

// Inclusion-exclusion counts slot assignments after any pairwise exclusion, including overlapping pools.
function assignmentCount(domains, edges) {
  const edgesList = [...edges].map(e => e.split(',').map(Number));
  const sets = domains.map(pool => new Set(pool));
  function count(i, groups) {
    if (i === edgesList.length) {
      let n = 1n;
      for (const group of new Set(groups)) {
        const slots = groups.flatMap((g, j) => g === group ? [j] : []);
        n *= BigInt(domains[slots[0]].filter(l => slots.every(j => sets[j].has(l))).length);
      }
      return n;
    }
    const [a, b] = edgesList[i];
    if (groups[a] === groups[b]) return 0n;
    return count(i + 1, groups) - count(i + 1, groups.map(g => g === groups[b] ? groups[a] : g));
  }
  return count(0, domains.map((_, j) => j));
}

function limits(order) {
  if (!order.cargo) return null;
  if (Number.isSafeInteger(order.fixedScu) && order.fixedScu > 0) return [order.fixedScu, order.fixedScu];
  if (order.unit === 'SCU' && Number.isSafeInteger(order.minimum) && Number.isSafeInteger(order.maximum) &&
      order.minimum > 0 && order.maximum >= order.minimum) return [order.minimum, order.maximum];
  return null;
}

// Sum the interval boxes covering the same movements. Two slot assignments can yield
// identical work even when one slot has 1..8 SCU and another has 2..8 SCU.
function unionSize(boxes, axis = 0) {
  if (axis === boxes[0].length) return 1n;
  if (boxes.length === 1) return boxes[0].slice(axis).reduce((n, [lo, hi]) => n * BigInt(hi-lo+1), 1n);
  const boundaries = [...new Set(boxes.flatMap(b => [b[axis][0], b[axis][1]+1]))].sort((a,b) => a-b);
  let count = 0n;
  for (let i=1; i<boundaries.length; i++) {
    const start = boundaries[i-1];
    const live = boxes.filter(b => b[axis][0] <= start && start <= b[axis][1]);
    if (live.length) count += BigInt(boundaries[i]-start) * unionSize(live, axis+1);
  }
  return count;
}
const allDirect = new Map(), allInherited = new Map(), allPlaced = new Map();
const worldDirect = new Map(), worldInherited = new Map();
function matchPlaced(domains, places) {
  return domains.map(pool => [...new Set(pool.flatMap(n => places.get(n) || []))].sort());
}
function workloadCounts(orders, names, domains, edges, combined, measured, matches) {
  const slots = Array(names.length);
  const forbidden = names.map(() => []);
  for (const edge of edges) {
    const [a, b] = edge.split(',').map(Number);
    forbidden[b].push(a);
  }
  const rows = orders.map(o => [names.indexOf(o.pickup), names.indexOf(o.delivery), o.cargo, o.quantity]);
  const local = new Map();
  function enumerate(depth) {
    if (depth < slots.length) {
      for (const site of domains[depth]) {
        slots[depth] = site;
        if (!forbidden[depth].some(i => slots[i] === site)) enumerate(depth+1);
      }
      return;
    }
    const tasks = new Map();
    for (const [p, d, item, [lo, hi]] of rows) {
      const key = JSON.stringify([slots[p], slots[d], item]);
      const amount = tasks.get(key) || [0, 0];
      amount[0] += lo;
      amount[1] += hi;
      tasks.set(key, amount);
    }
    const roles = [...tasks.keys()].sort();
    const key = JSON.stringify(roles);
    const box = JSON.stringify(roles.map(role => tasks.get(role)));
    for (const index of [local, combined]) {
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(box);
    }
  }
  enumerate(0);
  if (measured) {
    for (const manifest of measured) {
      const key = JSON.stringify(manifest.roles);
      const allowed = [...(local.get(key) || [])].some(raw => JSON.parse(raw).every(([lo,hi],i) => manifest.amounts[i] >= lo && manifest.amounts[i] <= hi));
      if (allowed) matches.count++;
    }
  }
  return tally(local);
}
function tally(groups) {
  let sum = 0n;
  for (const ranges of groups.values()) sum += unionSize([...ranges].map(s => JSON.parse(s)));
  return sum.toString();
}
const cargoKey = name => String(name).replace(/^ResourceType\./,'').replace(/^OrganiMass$/i,'Organics').replace(/[^a-z0-9]/gi,'').toLowerCase();
function measuredManifests(definition, orders) {
  const items = new Map(orders.map(o => [cargoKey(o.cargo),o.cargo]));
  const manifests = [];
  for (const receipt of receipts.get(definition) || []) {
    const rows = receipt.lastActive.rows;
    if (!rows.length || rows.some(row => row.values.some(v => v == null || v === ''))) continue;
    const totals = new Map();
    for (const {values:[p,d,item,amount]} of rows) {
      const pid = worldIdsByName.get(p), did = worldIdsByName.get(d), cargo = items.get(cargoKey(item));
      if (pid?.size !== 1 || did?.size !== 1 || !cargo || !Number.isSafeInteger(amount)) break;
      const key = JSON.stringify([[...pid][0],[...did][0],cargo]);
      totals.set(key,(totals.get(key) || 0)+amount);
    }
    // Preserve unmatched receipts in the denominator; an unknown alias must not look verified.
    const knownTotal = [...totals.values()].reduce((s,x) => s+x,0);
    const roles = knownTotal === rows.reduce((s,r)=>s+r.values[3],0) ? [...totals.keys()].sort() : ['unmapped'];
    manifests.push({roles,amounts:roles.map(k => totals.get(k))});
  }
  return manifests;
}

// Check partial evidence simultaneously. A missing row field contributes no condition.
// Repeated marker events narrow one variable, and quantity notifications can constrain
// the total at a destination even when neither pickup row has its own quantity.
function compatibleReceipt(receipt, d, names, domains, edges) {
  const rows = receipt.lastActive.rows;
  if (rows.length !== d.orders.length) return false;
  const pools = new Map(names.map((name,i) => [name,new Set(domains[i])]));
  const shrink = (slot, places) => {
    const ids = new Set(places.flatMap(p => [...(worldIdsByName.get(p) || [])]));
    for (const id of pools.get(slot)) if (!ids.has(id)) pools.get(slot).delete(id);
  };
  const ranges = [];
  for (const [i,{values:[p,b,item,scu]}] of rows.entries()) {
    const order = d.orders[i], range = limits(order);
    if (!range || (item && cargoKey(item) !== cargoKey(order.cargo))) return false;
    if (scu != null && (!Number.isInteger(scu) || scu < range[0] || scu > range[1])) return false;
    if (p) shrink(order.pickup,[p]);
    if (b) shrink(order.delivery,[b]);
    ranges.push(scu != null ? [scu,scu] : range);
  }
  const totals = [];
  for (const fact of receipt.lastActive.evidence) {
    const match = fact.objective?.match(/^(pickup|dropoff)_([a-f0-9-]+)_(\d+)$/i);
    const order = match && d.orders[Number(match[3])];
    if (!order || order.objective !== match[2]) continue;
    if ((fact.kind === 'marker-observed' || fact.kind === 'databank-marker') && fact.value.length) {
      const role = match[1] === 'pickup' ? order.pickup : order.delivery;
      shrink(role,fact.value.map(p => p.slice(p.indexOf('/')+1)));
    }
    if (['freight-warehouse-and-zone-host','freight-warehouse-and-excluded-stop'].includes(fact.kind)) {
      shrink(match[1] === 'pickup' ? order.pickup : order.delivery, [fact.value]);
    }
    if (fact.kind === 'quantity-observed' && match[1] === 'dropoff' && fact.value.unit === 'SCU') {
      totals.push([order.delivery, cargoKey(fact.value.item), fact.value.amount]);
    }
  }
  const assignments = new Map();
  const forbidden = [...edges].map(edge => edge.split(',').map(i => names[Number(i)]));
  function search(depth) {
    if (depth === names.length) {
      const required = new Map();
      return totals.every(([delivery,item,n]) => {
        const place = assignments.get(delivery), key = JSON.stringify([place,item]);
        if (required.has(key) && required.get(key) !== n) return false;
        required.set(key,n);
        let lo = 0, hi = 0;
        d.orders.forEach((o,i) => {
          if (cargoKey(o.cargo) === item && assignments.get(o.delivery) === place) {
            lo += ranges[i][0]; hi += ranges[i][1];
          }
        });
        return lo <= n && n <= hi;
      });
    }
    const name = names[depth];
    for (const place of pools.get(name)) {
      assignments.set(name,place);
      if (!forbidden.some(([a,b]) => assignments.has(a) && assignments.has(b) && assignments.get(a) === assignments.get(b)) && search(depth+1)) return true;
    }
    assignments.delete(name);
    return false;
  }
  return search(0);
}

function audit(d) {
  const result = {definition: d.id, name: d.name, samples: receipts.get(d.id)?.length || 0, limitations: []};
  const orders = d.orders.map(o => ({pickup: o.pickup, delivery: o.delivery, cargo: o.cargo, quantity: limits(o)}));
  result.orders = orders;
  if (orders.length && orders.every(o => o.quantity)) {
    result.quantityVectors = orders.reduce((n, o) => n * BigInt(o.quantity[1] - o.quantity[0] + 1), 1n).toString();
  }
  if (!d.template) { result.limitations.push('missing-contract-template'); return result; }
  const {properties, limitations} = sourceProperties(d);
  result.limitations.push(...limitations);
  const names = [...new Set(orders.flatMap(o => [o.pickup, o.delivery]))];
  if (!names.length || names.includes(null)) { result.limitations.push('unbound-order-property'); return result; }
  const edges = new Set();
  const domains = [], sensitivity = [];
  for (const [index, name] of names.entries()) {
    const binding = properties.get(name);
    const value = binding?.value;
    if (value?._Type_ !== 'MissionPropertyValue_Location' || value.resourceTags?.length || !Array.isArray(value.matchConditions)) {
      result.limitations.push('unsupported-location-value'); return result;
    }
    for (const condition of value.matchConditions) {
      if (condition._Type_ === 'DataSetMatchCondition_TagSearch') continue;
      if (condition._Type_ !== 'DataSetMatchCondition_ExcludeProperty') { result.limitations.push('other-location-condition'); return result; }
      const other = binding.pointers.get(String(condition.excludedProperty).replace(/^_PointsTo_:/, ''));
      const otherIndex = names.findIndex(n => other?.includes(n));
      if (otherIndex < 0) { result.limitations.push('unresolved-exclusion'); return result; }
      edges.add([index, otherIndex].sort((a,b) => a-b).join(','));
    }
    const pool = selectLocations(value, false), alternate = selectLocations(value, true);
    if (!pool || !alternate) { result.limitations.push('unsupported-tag-condition'); return result; }
    domains.push(pool);
    sensitivity.push(alternate);
  }
  result.slots = Object.fromEntries(names.map((n, i) => [n, domains[i]]));
  if (result.samples && domains.some((d,i) => d.join('|') !== sensitivity[i].join('|'))) {
    result.ancestorSlots = Object.fromEntries(names.map((n,i) => [n,sensitivity[i]]));
  }
  result.exclusions = [...edges].map(edge => edge.split(',').map(i => names[Number(i)]));
  result.locationAssignments = assignmentCount(domains, edges).toString();
  result.ancestorLocationAssignments = assignmentCount(sensitivity, edges).toString();
  if (result.quantityVectors && !result.limitations.length) {
    result.labelledTuples = (BigInt(result.locationAssignments) * BigInt(result.quantityVectors)).toString();
    if (result.samples) {
      result.directWorkloads = workloadCounts(orders, names, domains, edges, allDirect);
      result.ancestorWorkloads = workloadCounts(orders, names, sensitivity, edges, allInherited);
      const onlyPyroStations = sensitivity.every(pool => pool.length && pool.every(n => /^MissionLocationTemplate\.(JumpPoint_Pyro(?:-|$)|RestStop_Pyro_Rundown_RR(?:_|$))/.test(n)));
      if (onlyPyroStations && placedStations.size) {
        const placed = matchPlaced(domains, placedStations);
        result.placedStationSlots = placed.map(pool => pool.length);
        result.placedStationAssignments = assignmentCount(placed, edges).toString();
        result.placedStationWorkloads = workloadCounts(orders, names, placed, edges, allPlaced);
      }
      if (worldPlaces.size) {
        const direct = matchPlaced(domains, worldPlaces), inherited = matchPlaced(sensitivity, worldPlaces);
        result.worldPlacementScope = onlyPyroStations && placedStations.size && domains.every((_,i) => {
          const stations = matchPlaced([domains[i]], placedStations)[0];
          return direct[i].join('|') === stations.join('|');
        }) ? 'pyro-station-index' : 'indexed-placements-only';
        result.worldDirectSlots = Object.fromEntries(names.map((name,i) => [name,direct[i]]));
        result.worldAncestorSlots = Object.fromEntries(names.map((name,i) => [name,inherited[i]]));
        const measured = measuredManifests(d.id,orders), matchDirect = {count:0}, matchAncestor = {count:0};
        result.worldDirectWorkloads = workloadCounts(orders, names, direct, edges, worldDirect, measured, matchDirect);
        result.worldAncestorWorkloads = workloadCounts(orders, names, inherited, edges, worldInherited, measured, matchAncestor);
        result.completeReceiptChecks = {tested:measured.length, direct:matchDirect.count, withAncestorTags:matchAncestor.count};
        const instances = receipts.get(d.id);
        result.allReceiptChecks = {tested:instances.length, direct:instances.filter(r => compatibleReceipt(r,d,names,direct,edges)).length,
          withAncestorTags:instances.filter(r => compatibleReceipt(r,d,names,inherited,edges)).length};
      }
    }
  }
  return result;
}

const results = definitions.map(audit).sort((a, b) => a.definition.localeCompare(b.definition));
function checksSummary(key) {
  const summary = {tested:0,direct:0,withAncestorTags:0};
  for (const r of results) if (r[key]) for (const field of Object.keys(summary)) summary[field] += r[key][field];
  return summary;
}
const columns = ['definition', 'name', 'samples', 'slot_record_counts', 'location_assignments', 'with_ancestor_tags', 'row_scu_vectors', 'labelled_client_tuples', 'distinct_workloads', 'distinct_workloads_with_ancestor_tags', 'pyro_placed_location_assignments', 'pyro_placed_distinct_workloads', 'world_index_distinct_workloads', 'world_index_distinct_workloads_with_ancestor_tags', 'world_index_scope', 'limitations'];
const tsv = rows => [columns.join('\t'), ...rows.map(r => [r.definition, r.name, r.samples,
  r.slots && Object.entries(r.slots).map(([name, pool]) => name+'='+pool.length).join('|'),
  r.locationAssignments, r.ancestorLocationAssignments, r.quantityVectors, r.labelledTuples, r.directWorkloads, r.ancestorWorkloads,
  r.placedStationAssignments, r.placedStationWorkloads, r.worldDirectWorkloads, r.worldAncestorWorkloads,
  r.worldPlacementScope, r.limitations.join('|') || 'none'].join('\t'))].join('\n')+'\n';
fs.mkdirSync(outputDir, {recursive: true});
fs.writeFileSync(path.join(outputDir, 'board-client-combinations.tsv'), tsv(results));
fs.writeFileSync(path.join(outputDir, 'accepted-client-combinations.tsv'), tsv(results.filter(r => r.samples)));
fs.writeFileSync(path.join(outputDir, 'accepted-client-rules.json'), JSON.stringify({
  build: evidence.scope.build, enabledLocationRecords: locations.length,
  model: 'Direct general tag IDs on enabled location records, plus a sensitivity calculation including ancestors. Exclusion pointers constrain named slots. Quantity vectors span inclusive independent integer SCU intervals. Workloads deduplicate all orderings and sum the quantity of an identical item on an identical pickup/delivery pair. Actual deployed locations and server selections can differ.',
  distinctWorkloadsAcrossAcceptedDefinitions: {direct: tally(allDirect), withAncestorTags: tally(allInherited)},
  placedPyroStations: placementFile ? {locationRecords: placedStations.size, eligibleDefinitions: results.filter(r => r.placedStationWorkloads).length, distinctWorkloads: tally(allPlaced)} : null,
  worldPlacementIndex: worldPlacementFile ? {locationRecords: worldPlaces.size, distinctWorkloads: tally(worldDirect), distinctWorkloadsWithAncestorTags: tally(worldInherited),
    completeReceipts: checksSummary('completeReceiptChecks'), allReceipts: checksSummary('allReceiptChecks')} : null,
  definitions: results.filter(r => r.samples)
}, null, 2)+'\n');
console.log(JSON.stringify({definitions: results.length, acceptedDefinitions: results.filter(r => r.samples).length,
  enabledLocationRecords: locations.length, boardModelled: results.filter(r => r.labelledTuples != null).length,
  acceptedModelled: results.filter(r => r.samples && r.labelledTuples != null).length}));
