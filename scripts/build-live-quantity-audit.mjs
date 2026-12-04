// Build the public per-definition audit from DataCore exports. No receipts are read.
import fs from 'node:fs';
import path from 'node:path';
import {exactFreightReference} from '../receipt-reference.mjs';
import liveCrates from '../data/live-crate-orders.json' with {type:'json'};
import parcels from '../data/live-parcel-orders.json' with {type:'json'};

const [evidencePath, records, resourceFile, languageFile, boardFile, auditFile, profilesFile, koreanFile] = process.argv.slice(2);
if (!profilesFile) throw Error('Expected evidence.json, record directory, ResourceTypeDatabase export, English global.ini, board candidates TSV, audit TSV and profiles JSON');
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const {scope: {build}, definitions, rules} = JSON.parse(read(evidencePath));
const board = new Set(read(boardFile).trim().split(/\r?\n/).slice(1).map(line => line.split('\t')[0]));
function translations(file) {
 const lang = new Map(), variants = new Map();
 for (const line of read(file).split(/\r?\n/)) {
  const equals = line.indexOf('=');
  if (equals < 1) continue;
  const [key, qualifier] = line.slice(0, equals).toLowerCase().split(',');
  const value = line.slice(equals + 1).trim();
  if (!qualifier) lang.set(key, value);
  else {
    if (!variants.has(key)) variants.set(key, new Set());
    variants.get(key).add(value);
  }
 }
 for (const [key, values] of variants) if (!lang.has(key) && values.size === 1) lang.set(key, [...values][0]);
 return lang;
}
const lang = translations(languageFile), korean = koreanFile ? translations(koreanFile) : new Map();
const resources = new Map();
function resourceNames(root) {
  for (const group of root.groups || []) resourceNames(group);
  for (const entry of root.resources || []) {
    const name = lang.get(entry.displayName?.replace(/^@/, '').toLowerCase());
    if (name && !/placeholder/i.test(name)) resources.set(entry._RecordName_, {name, token:entry.displayName});
  }
}
resourceNames(JSON.parse(read(resourceFile))._RecordValue_);

const children = new Map();
const modifiedContracts = new Set();
for (const file of fs.readdirSync(path.join(records, 'ContractGenerator'))) {
  const record = JSON.parse(read(path.join(records, 'ContractGenerator', file)));
  for (const group of record._RecordValue_.generators || []) {
    for (const value of Object.values(group)) {
      for (const contract of Array.isArray(value) ? value : [value]) {
        if (contract?.subContracts?.length) children.set(contract.id, contract.subContracts);
        if (!contract?.id) continue;
        const modifiers=[...group.contractParams?.modifierOverrides || [], ...contract.paramOverrides?.modifierOverrides || []];
        if (modifiers.some(m=>m?._Type_ !== 'MissionModifier_SecurityClearance')) modifiedContracts.add(contract.id);
      }
    }
  }
}
function overrides(sub) {
  return sub.propertyOverrides.filter(p => p.value?._Type_ === 'MissionPropertyValue_HaulingOrders')
    .map(p => ({variable:p.missionVariableName, options:p.value.haulingOrderContent.map(c => ({
      kind:c._Type_, cargo:c.resource?._RecordName_ || c.entityClass || c.haulingEntityClasses,
      min:c.minSCU ?? c.minAmount, max:c.maxSCU ?? c.maxAmount,
      unit:'minSCU' in c ? 'SCU' : 'minAmount' in c ? 'items' : undefined
    }))}));
}
const exact = (order, index, ref, count) => {
  if (order.unit !== 'SCU' || !Number.isSafeInteger(order.minimum) || order.minimum < 1) return {};
  if (order.minimum === order.maximum) return {fixed:order.minimum, basis:'minSCU=maxSCU'};
  if (order.maximum !== 0 || ref?.length !== count) return {};
  const entry = ref[index];
  if (entry?.kind !== 'Resource' || entry.orderIndex !== index || entry.fixedQuantity !== order.minimum ||
      entry.minScu !== order.minimum || entry.maxScu !== order.maximum) return {};
  const resource = resources.get(order.cargo);
  if (resource?.name === entry.name) return {fixed:order.minimum, basis:'ResourceType.displayName/' + resource.token + ' + same-build fixedQuantity'};
  return order.fixedScu ? {fixed:order.fixedScu, basis:order.fixedSource} : {};
};
function orderAudit(order, index, definition, ref) {
  const profile = liveCrates.build === build ? liveCrates.profiles[liveCrates.definitions[definition.id]] : null;
  const crates = profile?.rows || definition.fixedPrefilledOrders;
  const crate = crates?.[index];
  const detail = {index, kind:order.kind, objective:order.objective, pickup:order.pickup, delivery:order.delivery,
    cargo:order.cargo, unit:order.unit, min:order.minimum, max:order.maximum, source:order.source};
  const raw = rules[order.orderReference];
  const parcelProfile = parcels?.build === build ? parcels.profiles[parcels.definitions[definition.id]] : null;
  if (parcelProfile) {
    const row = parcelProfile.rows[index];
    if (parcelProfile.rows.length !== definition.orders.length || !row ||
        parcelProfile.objective !== order.objective || row.pickup !== order.pickup ||
        row.delivery !== order.delivery || order.unit !== 'items') throw Error('Parcel/order mismatch for ' + definition.id);
    const {itemCount,scuPerItem,scu,resource,occupancy,candidates} = row.contents;
    if (!(itemCount > 0 && scuPerItem > 0 && itemCount * scuPerItem === scu)) throw Error('Invalid contents for ' + definition.id);
    return {...detail,state:resource?'fixed_parcel_scu':'parcel_scu_with_candidate_resources',
      name:row.name || undefined, resource:resource || undefined, candidates, itemCount, contentsScuPerItem:scuPerItem,
      contentsScu:scu, inventoryOccupancy:occupancy, occupancySource:occupancy?'SAttachableComponentParams.AttachDef.inventoryOccupancyVolume':undefined,
      basis:'MissionItem filters -> entityClass -> ResourceContainer.capacity/defaultComposition/defaultCompositionFillFactor'};
  }
  if (crate && crates.length === definition.orders.length &&
      crate[2] === order.pickup && crate[3] === order.delivery && order.unit === 'items') {
    return {...detail, state:'fixed_prefilled', name:crate[0], fixed:crate[1], basis:'MissionItem.entityClass -> ResourceContainer.capacity/defaultCompositionFillFactor/defaultComposition + AttachDef.inventoryOccupancyVolume + minAmount'};
  }
  if (order.unit === 'SCU') {
    const amount = exact(order, index, ref, definition.orders.length);
    const state = amount.fixed ? 'fixed_resource' : order.maximum === 0 ? 'zero_max_unconfirmed' : 'range_scu';
    return {...detail, name:resources.get(order.cargo)?.name, state, ...amount};
  }
  if (order.unit === 'items') return {...detail, state:'item_count', itemVariable:order.itemVariable,
    itemPool:raw?.haulingEntityClasses, match:rules[order.itemMatch]?.value?.matchConditions};
  if (order.kind === 'HaulingOrderContent_Or') return {...detail, state:'choice', options:raw.options.map(option =>
    option.orders.map(c => ({kind:c._Type_, cargo:c.resource, min:c.minSCU ?? c.minAmount, max:c.maxSCU ?? c.maxAmount,
      unit:'minSCU' in c ? 'SCU' : 'minAmount' in c ? 'items' : null})))};
  if (['HaulingOrder_DropOff','HaulingOrder_MissionItemDropOff'].includes(order.kind)) return {...detail, state:'linked_dropoff', input:raw.collectedCargoInput ?? raw.deliveryOrderInput};
  if (order.kind === 'HaulingOrder_Property') return {...detail, state:'unresolved_property', input:raw.haulingOrdersProperty};
  throw Error('Unhandled order schema ' + order.kind);
}
const library = {sourceName:'SCMDB', version:'audit'};
const table = [['definition_id','client_board_candidate','generator_section','release_flags','record','subcontracts','base_order_states','base_order_evidence','subcontract_freight_overrides'].join('\t')];
const packed = {build, profiles:[], definitions:{}, corrections:{}, koreanNames:{}};
const groups = new Map();
for (const definition of definitions) {
  const ref = exactFreightReference(library, {definitionId:definition.id, gameBuild:{status:'known',value:build}})?.definition?.rules?.orders;
  const orders = definition.orders.map((order, i) => orderAudit(order, i, definition, ref));
  const variations = (children.get(definition.id) || []).map(s => ({id:s.id, overrides:overrides(s),
    modifiers:s.modifierOverrides.map(m=>m._Type_)})).filter(s => s.overrides.length || s.modifiers.length);
  const states = [...new Set(orders.map(o => o.state))].sort().join('+') || 'no_explicit_order';
  table.push([definition.id, board.has(definition.id), definition.section, definition.flags.join(',') || 'clear',
    definition.template, definition.subContracts.length, states, JSON.stringify(orders), JSON.stringify(variations)].join('\t'));

  if (ref?.length === orders.length && !variations.length && !definition.flags.length && !modifiedContracts.has(definition.id)) {
    const corrections = [];
    for (const [index, row] of orders.entries()) {
      const other = ref[index];
      const anonymous = /placeholder/i.test(other.name);
      const fixedNameDiffers = row.min > 0 && row.min === row.max && other.name !== row.name;
      if (row.unit !== 'SCU' || !row.name || !anonymous && !fixedNameDiffers ||
          other.kind !== 'Resource' || other.orderIndex !== index || row.min !== other.minScu || row.max !== other.maxScu) continue;
      // The reference has an anonymous, hashed resource pool. DataCore supplies the identity.
      // An anonymous pool's max=0 convention cannot independently prove its resource quota.
      corrections.push([index, other.id, row.name, row.min, row.max, row.objective, other.name]);
    }
    if (corrections.length) packed.corrections[definition.id] = corrections;
  }
  // Ship only missing or different direct rules with a single verifiable order index space.
  const sameRows = ref?.length === orders.length && orders.every((o,i) => ref[i].kind === 'Resource' &&
    ref[i].orderIndex === i && ref[i].name === o.name && ref[i].minScu === o.min && ref[i].maxScu === o.max);
  if (sameRows || !board.has(definition.id) || definition.subContracts.length || modifiedContracts.has(definition.id) ||
      !orders.length || !orders.every(o => o.state === 'range_scu' && o.name && o.pickup && o.delivery &&
      o.kind === 'HaulingOrder_Resource' && o.min > 0 && o.max > o.min)) continue;
  const recordType = definition.brokerId ? 'MissionBrokerEntry' : 'ContractTemplate';
  const record = JSON.parse(read(path.join(records, recordType, definition.template + '.json')))._RecordValue_;
  const handlers = record.objectiveTokens.filter(t => t.objectiveHandler?.haulingOrders?.length);
  if (handlers.length !== 1 || handlers[0].objectiveHandler.haulingLimitProperty ||
      record.modifiers?.some(m => m._Type_ !== 'MissionModifier_SecurityClearance')) continue;
  const handler = handlers[0];
  const pointers = new Map(handler.properties.map(p => ['_PointsTo_:' + p._Pointer_, p.missionVariableName || p.extendedTextToken]));
  const rawOrders = handler.objectiveHandler.haulingOrders;
  if (rawOrders.length !== orders.length || !orders.every((o,i) => o.objective === handler.id &&
      o.kind === rawOrders[i]._Type_ && o.cargo === rawOrders[i].resource?._RecordName_ &&
      o.min === rawOrders[i].minSCU && o.max === rawOrders[i].maxSCU &&
      o.pickup === pointers.get(rawOrders[i].pickUpLocation) && o.delivery === pointers.get(rawOrders[i].dropOffLocation))) continue;
  const profile = {objective:handlers[0].id, rows:orders.map((o,i) => [o.name,o.min,o.max,definition.orders[i].maxBox,o.pickup,o.delivery])};
  const key = JSON.stringify(profile);
  if (!groups.has(key)) { groups.set(key, packed.profiles.length); packed.profiles.push(profile); }
  packed.definitions[definition.id] = groups.get(key);
}
const labels = new Set([...packed.profiles.flatMap(p=>p.rows.map(r=>r[0])), ...Object.values(packed.corrections).flat().map(r=>r[2])]);
const koreanByEnglish = new Map();
for (const {name, token} of resources.values()) if (labels.has(name)) {
  if (!koreanByEnglish.has(name)) koreanByEnglish.set(name,new Set());
  koreanByEnglish.get(name).add(korean.get(token.replace(/^@/,'').toLowerCase()));
}
for (const [name, labels] of koreanByEnglish) if (labels.size === 1 && [...labels][0]) packed.koreanNames[name] = [...labels][0];
const ids = new Set(definitions.map(d => d.id));
if (!board.size || ![...board].every(id => ids.has(id))) throw Error('Candidate IDs missing from audited definitions');
if (ids.size !== definitions.length) throw Error('Duplicate freight definitions');
fs.writeFileSync(auditFile, table.join('\n') + '\n');
fs.writeFileSync(profilesFile, JSON.stringify(packed) + '\n');
console.log(JSON.stringify({build, definitions:definitions.length, board:board.size, directProfiles:Object.keys(packed.definitions).length}));
