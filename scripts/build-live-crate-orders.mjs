// Developer inputs: full StarBreaker ContractGenerator/ContractTemplate type exports,
// the JSON streams from `dcb query MissionItem` and the 1-SCU commodity entity
// query, LIVE English global.ini, and the manifest from the same installation.
import fs from 'node:fs';
import path from 'node:path';
const [records, itemFile, crateFile, localeFile, manifestFile, output, koreanFile, resourceFile] = process.argv.slice(2);
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const build = String(JSON.parse(read(manifestFile)).Data.RequestedP4ChangeNum);
const lower = name => name.toLowerCase();
const basename = ref => typeof ref === 'string' ? lower(path.posix.basename(ref, '.json')) : '';
const pointer = ref => typeof ref === 'string' && ref.startsWith('_PointsTo_:') ? ref.slice(11) : null;
function index(list, type) {
  const map = new Map();
  for (const record of list) {
    if (!record._RecordName_.startsWith(type + '.')) throw Error('Unexpected record type ' + record._RecordName_);
    const name = lower(record._RecordName_.slice(type.length + 1));
    if (map.has(name)) throw Error('Duplicate record name ' + name);
    map.set(name, record._RecordValue_);
  }
  return map;
}
function stream(file) {
  return read(file).trim().split(/\r?\n(?=\{\r?\n)/).map(s => JSON.parse(s));
}
function folder(type) {
  const dir = path.join(records, type);
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(read(path.join(dir, f))));
}
const templates = index(folder('ContractTemplate'), 'ContractTemplate');
const items = index(stream(itemFile), 'MissionItem');
const crates = index(stream(crateFile), 'EntityClassDefinition');
function translations(file) {
  const values = new Map();
  for (const line of read(file).split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) values.set(lower(line.slice(0, i)), line.slice(i + 1).trim());
  }
  return values;
}
const english = translations(localeFile), korean = koreanFile ? translations(koreanFile) : new Map();
const resourceNames=new Map();
function readResources(node){
  for(const resource of node.resources||[])if(resource.displayName)resourceNames.set(resource._RecordName_,lower(resource.displayName.replace(/^@/,'')));
  for(const group of node.groups||[])readResources(group);
}
if(resourceFile)readResources(JSON.parse(read(resourceFile))._RecordValue_);
const namesByItem = new Map();
function fixedCrate(property) {
  const [condition, ...others] = property?.matchConditions || [];
  if (others.length || condition?._Type_ !== 'DataSetMatchCondition_SpecificItemsDef' ||
      condition.items?.length !== 1 || property.minItemsToFind !== 1 || property.maxItemsToFind !== 1) return;
  const item = items.get(basename(condition.items[0]));
  const entity = crates.get(basename(item?.entityClass));
  if (!entity) return;
  const container = entity.Components.find(c => c._Type_ === 'ResourceContainer');
  const attach = entity.Components.find(c => c._Type_ === 'SAttachableComponentParams');
  if (container?.capacity?.standardCargoUnits !== 1 || container.defaultCompositionFillFactor !== 1 ||
      attach?.AttachDef?.inventoryOccupancyVolume?.standardCargoUnits !== 1) return;
  const [content, ...more] = container.defaultComposition || [];
  if (more.length || content?.weight !== 1 || !content.entry?._RecordName_?.startsWith('ResourceType.')) return;
  const tokens = item.stringVariants?.variants?.map(v => lower(v.string.replace(/^@/, ''))) || [];
  // An item can omit its own caption while its one prefilled commodity still
  // has a localized name (for example the Covalex Iodine delivery).
  if(!tokens.length&&resourceNames.has(content.entry._RecordName_))tokens.push(resourceNames.get(content.entry._RecordName_));
  const names = new Set(tokens.map(t => english.get(t)));
  if (names.size !== 1) return;
  const [name] = names;
  if (name) {
    const labels = namesByItem.get(name) || new Set();
    for (const t of tokens) labels.add(korean.get(t));
    namesByItem.set(name, labels);
  }
  return name;
}
const profiles = [], definitions = {}, profileIds = new Map();
for (const record of folder('ContractGenerator')) for (const group of record._RecordValue_.generators || []) {
  for (const contract of [...group.contracts || [], ...group.introContracts || []]) {
    const template = templates.get(basename(contract.template));
    if (!template || [group, contract, template].some(r => r.notForRelease || r.workInProgress)) continue;
    const tokens = template.objectiveTokens?.filter(t => t.objectiveHandler?.haulingOrders?.length);
    if (tokens?.length !== 1) continue;
    const token = tokens[0], handler = token.objectiveHandler;
    if (handler.haulingLimitProperty) continue;
    const names = new Map(token.properties.filter(p => p?._Pointer_).map(p => [p._Pointer_, p.missionVariableName]));
    const modifiers = [...contract.paramOverrides?.modifierOverrides || [], ...group.contractParams?.modifierOverrides || []];
    if (modifiers.some(m => m._Type_ !== 'MissionModifier_SecurityClearance')) continue;
    // A pointer belongs to its record. Resolve content and item selections in
    // the same explicit contract override; template defaults can be candidates.
    const overrides = contract.paramOverrides?.propertyOverrides || [];
    const groups = handler.haulingOrders.map(order => {
      const pickup = names.get(pointer(order.pickUpLocation)), dropoff = names.get(pointer(order.dropOffLocation));
      const name = names.get(pointer(order.haulingOrdersProperty));
      if (order._Type_ !== 'HaulingOrder_Property' || !name || !pickup || !dropoff) return;
      const contents = overrides.find(p => p.missionVariableName === name)?.value?.haulingOrderContent;
      if (!contents?.length) return;
      const rows = contents.map(c => {
        if (c._Type_ !== 'HaulingOrderContent_MissionItem' || !Number.isSafeInteger(c.minAmount) || c.minAmount < 1 ||
            (c.maxAmount !== 0 && c.maxAmount !== c.minAmount)) return;
        const item = fixedCrate(overrides.find(p => p._Pointer_ === pointer(c.item))?.value);
        return item && [item, c.minAmount, pickup, dropoff];
      });
      return rows.every(Boolean) ? rows : undefined;
    });
    if (groups.some(g => !g)) continue;
    const profile = {objective: token.id, rows: groups.flat()};
    const key = JSON.stringify(profile);
    if (!profileIds.has(key)) { profileIds.set(key, profiles.length); profiles.push(profile); }
    definitions[contract.id] = profileIds.get(key);
  }
}
if (!profiles.length) throw Error('No fixed full 1-SCU commodity crate profiles');
const koreanNames = {};
for (const {rows} of profiles) for (const [name] of rows) {
  const labels = namesByItem.get(name);
  if (labels?.size === 1 && [...labels][0]) koreanNames[name] = [...labels][0];
}
fs.writeFileSync(output, JSON.stringify({build, profiles, definitions, koreanNames}) + '\n');
