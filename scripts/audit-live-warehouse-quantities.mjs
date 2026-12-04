// Offline comparison of actual warehouse formats with independently identified freight receipts.
import fs from 'node:fs';
import path from 'node:path';
import {parseLogLine} from '../integration/log/parser.mjs';

const [live, baselineReport, outputDirectory] = process.argv.slice(2);
if (!outputDirectory) throw Error('Usage: node scripts/audit-live-warehouse-quantities.mjs <LIVE> <baseline evidence.json> <report directory>');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const baseline = read(baselineReport);
const build = String(read(path.join(live, 'build_manifest.id')).Data.RequestedP4ChangeNum);
if (build !== String(baseline.scope.build)) throw Error('Different baseline and installation builds');
const backups = path.join(live, 'logbackups');
const backupNames = fs.existsSync(backups) ? fs.readdirSync(backups).filter(name => name.endsWith('.log')) : [];
const filePaths = [path.join(live, 'Game.log'), ...backupNames.map(name => path.join(backups, name))];
const logs = new Map();
const owners = new Set(), crateIds = new Set(), missionIds = new Set(), fullObjectiveIds = new Set();
const counter = {
  warehouseEventsWithMissionOrObjective: 0, warehouseFieldsWithScu: 0,
  inventoryServiceLinesWithMissionOrObjective: 0, inventoryServiceLinesWithScu: 0,
  splitsWithItemName: 0, nonzeroItemBank: 0
};
const count = (object, key) => { object[key] = (object[key] || 0) + 1; };
const unit = /(?:\bSCU\b|\dSCU\b|(?:required|total|amount|min|max|quantity)SCU\b)/i;
const cargoClass = /\bCarryable_\w*?\d+SCU_Commodity_\w+/i;
const wholeStamp = /^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)>/;
const tag = line => line.match(/\[(?:Notice|Trace|Warning|Error|Info|Debug|Comment)\] <([^>]+)>/)?.[1] || 'unlabelled';
const warehouseQuery = /<Query Inventory> Request\[\d+\] Inventory\[(\d+):Mission:(\d+)\]/;
const unstowTag = 'CEntityComponentFreightElevatorUIProvider::FillUnstowRequest';
const stackTag = 'CEntityComponentFreightElevatorUIProvider::HandleComponentEvent';
const replyTag = 'CEntityComponentFreightElevatorUIProvider::RmTokenSplitItemStackResult';
const transferFields = /Processed bindings into transfer request - Entities: (\d+), Location: (\d+) - RequestId: (\d+), ItemBank: (\d+)/;
const splitFields = /Splitting (\d+) of (.*?)\s*\[Occupancy: ([\d.]+)\] - Leaving (\d+) \[Occupancy: ([\d.]+)\]/;
const transfersByCount = {}, personalMovesByType = {}, classes = new Set();
const partialReceipts = baseline.receipts.filter(r => r.lastActive.status === 'planned' && r.lastActive.rows.some(row => row.values[3] == null));
for (const receipt of baseline.receipts) {
  for (const observed of receipt.lastActive.evidence) {
    if (observed.objective) fullObjectiveIds.add(observed.objective);
  }
}
for (const file of filePaths) {
  const source = fs.readFileSync(file,'utf8');
  const builds = new Set([...source.matchAll(/\[CIG\] build_version\[(\d+)\]/g)].map(m=>m[1]));
  if (builds.size !== 1 || !builds.has(build)) continue;
  const name = path.basename(file);
  const lines = source.split(/\r?\n/);
  const events = [];
  const markers = new Map();
  for (const [index,line] of lines.entries()) {
    const at = line.match(wholeStamp)?.[1];
    if (!at) continue;
    const kind = tag(line);
    if (kind === 'CLocalMissionPhaseMarker::CreateMarker') {
      const event = parseLogLine(line, {input:name,line:index+1}).event;
      if (event?.missionId) {
        markers.set(event.missionId, event.definitionId);
        missionIds.add(event.missionId);
        if (event.objectiveId) fullObjectiveIds.add(event.objectiveId);
      }
    }
    let event;
    const query = line.match(warehouseQuery);
    if (query) {
      owners.add(query[1]);
      event = 'missionWarehouseQuery';
    } else if (kind === unstowTag) {
      const details = line.match(transferFields), missing = line.match(/EntityId\[(\d+)\] is not present/);
      if (details) {
        event = 'transfer';
        count(transfersByCount, details[1]);
        if (details[4] !== '0') count(counter, 'nonzeroItemBank');
      } else if (missing) {
        event = 'missingEntityError';
        crateIds.add(missing[1]);
      } else {
        event = 'unrecognizedTransfer';
      }
    } else if (kind === stackTag) {
      const details = line.match(splitFields);
      if (details) {
        event = 'splitStackOccupancy';
        if (details[2].trim()) count(counter, 'splitsWithItemName');
      } else if (line.includes('Kiosk closed for bad state recovery')) event = 'kioskClosed';
      else event = 'unrecognizedSplit';
    } else if (kind === replyTag) {
      const entity = line.match(/SplitItemStack Success for \[(\d+)\]/);
      if (entity) { crateIds.add(entity[1]); event = 'splitConfirmed'; }
      else if (line.includes('Unable to find item after split')) event = 'splitError';
      else event = 'unrecognizedSplit';
    } else if (cargoClass.test(line)) {
      event = kind === 'AttachmentReceived' ? 'cargoClassAttachment' : 'cargoClassOther';
      classes.add(line.match(cargoClass)[0].replace(/_\d+$/, ''));
    } else if (kind === 'Inventory Mgmt Request Queued') {
      const action = line.match(/\bType\[([^\]]+)\]/)?.[1];
      if (action && action !== 'QueryInventory') {
        event = 'personalInventoryAction';
        count(personalMovesByType, action);
      }
    }
    if (event) {
      count(counter, event);
      events.push({event,at,index,kind});
    }
  }
  logs.set(name, {lines,events,markers});
}
if (logs.size !== baseline.scope.logFiles) throw Error('Recorded and observed log file counts differ');
if (!owners.size || !missionIds.size) throw Error('No mission warehouse queries or mission markers to compare');
function matchAny(set, digits = false) {
  const pattern = [...set].map(id => id.replace(/[.*+?^$%{}()|[\]\\]/g, '\\$&')).join('|');
  return pattern ? new RegExp(digits ? '(?<![a-f\\d])(?:'+pattern+')(?![a-f\\d])' : pattern,'i') : null;
}
const ownerPattern = matchAny(owners,true), cratePattern = matchAny(crateIds,true);
const missionPattern = matchAny(missionIds), objectivePattern = matchAny(fullObjectiveIds);
const ownerTags = {}, crateTags = {};
const serviceTags = /Inventory|CWarehouseManager|FreightElevatorUIProvider|PendingSellOrders|AsyncQueryPlayerOrders/;
for (const log of logs.values()) {
  for (const line of log.lines) {
    if (ownerPattern?.test(line)) count(ownerTags, tag(line));
    if (cratePattern?.test(line)) count(crateTags, tag(line));
    const name = tag(line);
    if (serviceTags.test(name)) {
      count(counter,'inventoryServiceLines');
      if (missionPattern.test(line) || objectivePattern.test(line)) count(counter, 'inventoryServiceLinesWithMissionOrObjective');
      if (unit.test(line)) count(counter,'inventoryServiceLinesWithScu');
      if (name.startsWith('CWarehouseManager::AsyncQueryPlayerDocumentOrdersFuture') && line.includes('Failed to Get EntityDocumentWarehouseOrder Docs')) count(counter, 'warehouseDocumentQueryErrors');
    }
  }
  for (const item of log.events) {
    const line = log.lines[item.index];
    if (missionPattern.test(line) || objectivePattern.test(line)) count(counter, 'warehouseEventsWithMissionOrObjective');
    if (['transfer','missionWarehouseQuery','splitStackOccupancy'].includes(item.event) && unit.test(line)) count(counter,'warehouseFieldsWithScu');
  }
}
const format = cells => cells.map(value=>String(value ?? '').replace(/[\r\n\t]/g,' ')).join('\t');
const header = ['sample','definition_id','cargo_rows','unknown_row_scu','active_manifest','quantity_evidence','hud_required_scu',
  'nearby_mission_warehouse_queries','nearby_freight_requests','nearby_stack_splits','nearby_named_box_attachments','proven_warehouse_row_scu'];
const rows = [format(header)], evidenceShapes = {};
let totalRows = 0, unknownRows = 0, queriedReceipts = 0, transferReceipts = 0, splitReceipts = 0, boxReceipts = 0;
for (const receipt of partialReceipts) {
  const source = /^(.*?) #(\d+)$/.exec(receipt.acceptedAtLine);
  const log = source && logs.get(source[1]);
  if (!log) throw Error('Missing baseline receipt source '+receipt.sample);
  const accept = parseLogLine(log.lines[Number(source[2])-1],{input:source[1],line:Number(source[2])}).event;
  if (accept?.at !== receipt.acceptedAt || !accept?.missionId || log.markers.get(accept.missionId) !== receipt.definition) throw Error('Unmatched baseline receipt '+receipt.sample);
  const {rows:cargo, evidence,until} = receipt.lastActive;
  const missing = cargo.filter(row=>row.values[3] == null).length;
  const quantities = evidence.filter(e=>e.kind==='quantity-observed' && e.value.unit==='SCU');
  const shape = !quantities.length ? 'no-required-quantity-observed' : missing<cargo.length ? 'some-rows-identified' : 'quantity-without-row-allocation';
  const near = {};
  for (const event of log.events) {
    if (event.at < accept.at || event.at > until) continue;
    count(near,event.event);
  }
  if (near.missionWarehouseQuery) queriedReceipts++;
  if (near.transfer) transferReceipts++;
  if (near.splitStackOccupancy) splitReceipts++;
  if (near.cargoClassAttachment) boxReceipts++;
  count(evidenceShapes,shape);
  unknownRows += missing;
  totalRows += cargo.length;
  const hud = quantities.map(q=>({role:q.objective.split('_')[0],cargo:q.value.item,at:q.value.place,scu:q.value.amount}));
  const manifest = cargo.map(({values:[pickup,dropoff,item,requiredScu]}) => ({pickup,dropoff,item,requiredScu}));
  rows.push(format([receipt.sample,receipt.definition,cargo.length,missing,JSON.stringify(manifest),shape,JSON.stringify(hud),
    near.missionWarehouseQuery||0,near.transfer||0,near.splitStackOccupancy||0,near.cargoClassAttachment||0,'0']));
}
const newKeyLinks = Object.keys(ownerTags).some(key => key !== 'Query Inventory') ||
  Object.keys(crateTags).some(key => key !== replyTag && key !== unstowTag);
if (newKeyLinks || counter.inventoryServiceLinesWithMissionOrObjective || counter.inventoryServiceLinesWithScu ||
    counter.warehouseEventsWithMissionOrObjective || counter.warehouseFieldsWithScu || counter.unrecognizedTransfer || counter.unrecognizedSplit ||
    counter.splitsWithItemName || counter.nonzeroItemBank) {
  throw Error('Review warehouse format or association: '+JSON.stringify({newKeyLinks,...counter}));
}
const proof = {build,logFiles:logs.size,partialReceipts:partialReceipts.length,distinctDefinitions:new Set(partialReceipts.map(r=>r.definition)).size,
  cargoRows:totalRows, unknownRows, evidenceShapes,
  acceptanceToLastActiveWindows:{missionWarehouseQueries:queriedReceipts,freightRequests:transferReceipts,stackSplits:splitReceipts,namedBoxAttachments:boxReceipts},
  wholeLogInventory:{...counter,distinctMissionWarehouseOwners:owners.size,ownerKeyLineTags:ownerTags,distinctSplitOrMissingEntityIds:crateIds.size,
    entityIdLineTags:crateTags,successfulRequestEntityCounts:transfersByCount,personalInventoryActionTypes:personalMovesByType,
    boxClasses:[...classes].sort()},
  additionalExactRowsFromWarehouse:0};
fs.mkdirSync(outputDirectory,{recursive:true});
fs.writeFileSync(path.join(outputDirectory,'warehouse-quantity-receipts.tsv'),rows.join('\n')+'\n');
fs.writeFileSync(path.join(outputDirectory,'warehouse-quantity-fields.json'),JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify(proof));
