// Offline analyst inputs from one LIVE build. No player or acceptance logs are read.
import fs from 'node:fs';
import path from 'node:path';
const [records,itemDir,evidenceFile,boardFile,previousCratesFile,resourceFile,koreanFile,outFile,reportFile]=process.argv.slice(2);
if(!reportFile)throw Error('Expected records, item entity exports, evidence.json, candidate TSV, baseline crate index, resource database, Korean global.ini, profiles output and TSV output');
const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
const json=file=>JSON.parse(read(file));
const stream=file=>read(path.join(itemDir,file)).trim().split(/\r?\n(?=\{\r?\n)/).map(JSON.parse);
const {scope:{build},definitions,rules}=json(evidenceFile),previous=json(previousCratesFile);
if(String(previous.build)!==String(build))throw Error('Different baseline build');
const board=new Set(read(boardFile).trim().split(/\r?\n/).slice(1).map(l=>l.split('\t')[0]));
const base=ref=>typeof ref==='string'?path.posix.basename(ref,'.json').toLowerCase():'';
function named(list,prefix){return new Map(list.map(r=>[r._RecordName_.slice(prefix.length).toLowerCase(),r._RecordValue_]));}
const items=named(stream('items.ndjson'),'MissionItem.');
const entities=named(['crates.ndjson','mission-carryable-1h.ndjson','mission-carryable-2h.ndjson'].flatMap(stream),'EntityClassDefinition.');
function translations(file){
 const tokens=new Map(),variants=new Map();
 for(const line of read(file).split(/\r?\n/)){
  const split=line.indexOf('=');if(split<1)continue;
  const [key,suffix]=line.slice(0,split).toLowerCase().split(','),value=line.slice(split+1).trim();
  if(!suffix)tokens.set(key,value);
  else{if(!variants.has(key))variants.set(key,new Set());variants.get(key).add(value);}
 }
 for(const [key,values] of variants)if(!tokens.has(key)&&values.size===1)tokens.set(key,[...values][0]);
 return tokens;
}
const en=translations(path.join(records,'Data/Localization/english/global.ini')),ko=translations(koreanFile);
const resources=new Map(),tagPaths=new Map();
function indexResources(group){
 for(const resource of group.resources||[])resources.set(resource._RecordName_,resource.displayName?.slice(1).toLowerCase());
 for(const child of group.groups||[])indexResources(child);
}
indexResources(json(resourceFile)._RecordValue_);
function indexTag(node,parent){
 const label=(parent?parent+'/':'')+node.tagName;tagPaths.set(node._RecordId_,label);
 for(const child of node.children||[])indexTag(child,label);
}
for(const tag of json(path.join(records,'TagDatabase.json'))._RecordValue_.tags)indexTag(tag,'');
const occupancy=v=>v&&['standardCargoUnits','centiSCU','microSCU'].flatMap(k=>Number.isFinite(v[k])?[{unit:k==='standardCargoUnits'?'SCU':k,value:v[k]}]:[])[0]||null;
const itemFacts=new Map();
for(const [id,item] of items){
 const entity=base(item.entityClass),record=entities.get(entity),components=(record?.Components||[]).filter(Boolean);
 const tank=components.find(c=>c._Type_==='ResourceContainer'),attach=components.find(c=>c._Type_==='SAttachableComponentParams');
 const composition=tank?.defaultComposition||[],volume=tank?.capacity?.standardCargoUnits;
 const resourceRef=composition.length===1&&composition[0].weight===1?composition[0].entry?._RecordName_:null;
 const resourceToken=resources.get(resourceRef),resource=en.get(resourceToken);
 const known=resource&&tank.defaultCompositionFillFactor===1&&Number.isFinite(volume)&&volume>0;
 const captions=[...new Set((item.stringVariants?.variants||[]).map(v=>v.string?.slice(1).toLowerCase()).filter(Boolean))];
 const captionsEn=new Set(captions.map(t=>en.get(t))),captionsKo=new Set(captions.map(t=>ko.get(t)));
 const itemName=captionsEn.size===1&&[...captionsEn][0]||resource||null;
 itemFacts.set(id,{id,entity,tags:(item.tags||[]).map(t=>tagPaths.get(t?._RecordId_)||''),
  name:itemName,korean:captionsKo.size===1&&[...captionsKo][0]||ko.get(resourceToken)||null,
  resource:known?resource:null,resourceRef:known?resourceRef:null,scuPerItem:known?volume:null,immutable:tank?.immutable??null,
  occupancy:occupancy(attach?.AttachDef?.inventoryOccupancyVolume),
  reason:known?'prefilled_resource':!record?'entity_unresolved':tank?'unconfirmed_composition':'nonresource_item'});
}
const generators=new Map();
for(const file of fs.readdirSync(path.join(records,'ContractGenerator')).filter(f=>f.endsWith('.json'))){
 const gen=json(path.join(records,'ContractGenerator',file))._RecordValue_,pointers=new Map();
 function visit(obj){
  if(!obj||typeof obj!=='object')return;
  if(obj._Pointer_)pointers.set(obj._Pointer_,obj);
  for(const child of Object.values(obj))visit(child);
 }
 visit(gen);
 for(const group of gen.generators||[])for(const contract of [...group.contracts||[],...group.introContracts||[]]){
  if(contract.id)generators.set(contract.id,{contract,group,pointers});
 }
}
function getSelector(order,owner){
 const cached=rules[order.itemMatch]?.value;
 if(cached)return cached;
 const raw=rules[order.orderReference];
 const ptr=raw?.item?.replace(/^_PointsTo_:/,'');
 const property=owner?.pointers.get(ptr);
 if(!property?.missionVariableName||property.value?._Type_!=='MissionPropertyValue_MissionItem')return null;
 const effective=[...(owner.group.contractParams?.propertyOverrides||[]),...(owner.contract.paramOverrides?.propertyOverrides||[])]
  .findLast(p=>p.missionVariableName===property.missionVariableName)?.value;
 // Several contracts share the same serialized property pointer. Require the
 // pointed value and the effective override to agree before using its choices.
 return JSON.stringify(effective)===JSON.stringify(property.value)?effective:null;
}
function choices(selector){
 const conditions=selector?.matchConditions||[];
 if(selector?.minItemsToFind!==1||selector?.maxItemsToFind!==1||selector?.debugForceChosenItem)return {kind:'unresolved_selector',ids:[]};
 if(conditions.length===1&&conditions[0]._Type_==='DataSetMatchCondition_SpecificItemsDef'){
  return {kind:'explicit',ids:[...new Set(conditions[0].items.map(base))]};
 }
 const tag=conditions.find(c=>c._Type_==='DataSetMatchCondition_TagSearch');
 if(tag&&conditions.every(c=>['DataSetMatchCondition_TagSearch','DataSetMatchCondition_PropertyTags'].includes(c._Type_))){
  const matches=(paths,wanted)=>paths.some(p=>p===wanted||p.endsWith('/'+wanted));
  return {kind:'site_filtered_tags',ids:[...itemFacts.values()].filter(i=>tag.tagSearch.some(t=>
   t.positiveTags.every(w=>matches(i.tags,w))&&!t.negativeTags.some(w=>matches(i.tags,w)))).map(i=>i.id).sort()};
 }
 return {kind:'unresolved_selector',ids:[]};
}
const packed={build:String(build),definitions:{},profiles:[],koreanNames:{}},byProfile=new Map(),counts={};
const lines=['definition_id\tcontract\tstatus\torders_and_selectors\tmission_item_skus\tquantity_proof'];
const otherFreight=['definition_id\tcontract\tdisplay_title\tdisplay_type\tgenerator\trelease_flags\tboard_candidate\trequired_scenarios\tprerequisite_fields\thide_in_mobiglas\tobjective\titem\titem_count\tinitial_resource\tscu_per_item\tinitial_total_scu\toccupancy_unit\toccupancy_value'];
const usedItems=new Map();
for(const d of definitions){
 const listed=board.has(d.id);
 if(!listed&&(!d.generator||!['contracts','introContracts'].includes(d.section)||d.flags.length))continue;
 if(Object.hasOwn(previous.definitions,d.id)||!d.orders.length||
    !d.orders.every(o=>o.unit==='items'&&['HaulingOrder_MissionItem','HaulingOrderContent_MissionItem'].includes(o.kind)))continue;
 const owner=generators.get(d.id);
 if(!owner)throw Error('Missing contract generator for '+d.id);
 const scopes=[owner.group.contractParams,owner.contract.paramOverrides,...(owner.contract.subContracts||[])].filter(Boolean);
 const template=json(path.join(records,'ContractTemplate',d.template+'.json'))._RecordValue_;
 const handlers=template.objectiveTokens.filter(t=>t.objectiveHandler?.haulingOrders?.length);
 const changed=handlers.length!==1||handlers[0].id!==d.orders[0].objective||!!handlers[0].objectiveHandler.haulingLimitProperty||
  (owner.contract.subContracts||[]).some(s=>s.propertyOverrides.some(p=>
  ['MissionPropertyValue_HaulingOrders','MissionPropertyValue_MissionItem','MissionPropertyValue_HaulingLimit'].includes(p.value?._Type_)))||
  scopes.some(s=>s.modifierOverrides?.some(m=>m._Type_!=='MissionModifier_SecurityClearance'));
 const seen=new Map(),states=[],projected=[],orders=[],labels=new Map();
 for(const o of d.orders){
  const {kind,ids}=choices(getSelector(o,owner)),facts=ids.map(id=>itemFacts.get(id));
  for(const [i,id] of ids.entries())seen.set(id,facts[i]);
  const unitSet=new Set(facts.map(f=>f?.scuPerItem)),names=new Set(facts.map(f=>f?.resource)),siteTags=kind==='site_filtered_tags';
  const itemCount=Number.isSafeInteger(o.minimum)&&o.minimum>0&&(o.maximum===0||o.minimum===o.maximum)?o.minimum:null;
  let state='insufficient_evidence';
  if(!changed&&itemCount&&facts.length&&facts.every(f=>f?.reason==='prefilled_resource')&&unitSet.size===1){
   state=ids.length===1?'fixed_item_volume':'candidate_items_same_volume';
   const [perItem]=unitSet,first=facts[0];
   const occupancies=new Set(facts.map(f=>JSON.stringify(f.occupancy)));
   const immutability=new Set(facts.map(f=>f.immutable));
   const contents={itemCount,scuPerItem:perItem,scu:itemCount*perItem,resource:names.size===1?first.resource:null,
    occupancy:occupancies.size===1?first.occupancy:null,immutable:immutability.size===1?first.immutable:null,
    ...(ids.length>1?{candidates:[...names].sort()}: {})};
   const name=ids.length===1?first.name:'';
   projected.push({pickup:o.pickup,delivery:o.delivery,name,contents});
   if(name&&first.korean)labels.set(name,first.korean);
  } else if(!changed&&facts.length&&facts.every(f=>f?.reason==='nonresource_item'))state='nonresource_items';
  states.push(state);
  orders.push({pickup:o.pickup,delivery:o.delivery,itemVariable:o.itemVariable||null,minAmount:o.minimum,maxAmount:o.maximum,
   quantityUnit:o.unit,selector:kind,...(siteTags?{candidateScope:'size tags before location consumption filter'}:{}),
   ...(d.orders.length>1&&!siteTags?{choices:ids}:{}),state});
 }
 const unique=new Set(states),state=unique.size===1?states[0]:'partial';
 if(listed){
  counts[state]=(counts[state]||0)+1;
  for(const [id,f] of seen)usedItems.set(id,f);
  const formatted=[d.id,d.name,state,JSON.stringify(orders),[...seen.keys()].sort().join(' '),'MissionItem.entityClass -> ResourceContainer.capacity.standardCargoUnits / defaultCompositionFillFactor / defaultComposition[].entry+weight; see mission-item-skus.tsv'];
  lines.push(formatted.join('\t'));
 }
 if(projected.length!==d.orders.length||!projected.every(p=>p.contents.scuPerItem<1)||changed||
    d.orders.some(o=>o.objective!==d.orders[0].objective))continue;
 if(!listed){
  // Classifications outside the board audit can still issue a freight item.
  // Require exact item selections, the same complete physical proof and
  // a matching accepted definition/build. Nothing here establishes an offer.
  if(state!=='fixed_item_volume'||orders.some(o=>o.selector!=='explicit'))continue;
  const gate=rules[d.gates]||{},scenarios=[...gate.recordScenarios||[],...gate.groupScenarios||[],...gate.contractScenarios||[]];
  for(const row of projected)otherFreight.push([d.id,d.name,d.title,d.type,d.generator,'clear',false,scenarios.join(' '),
   (gate.prerequisites||[]).map(p=>p._Type_).join(' '),gate.availability?.hideInMobiGlas,d.orders[0].objective,
   row.name,row.contents.itemCount,row.contents.resource,row.contents.scuPerItem,row.contents.scu,
   row.contents.occupancy?.unit,row.contents.occupancy?.value].join('\t'));
 }
 for(const [name,koreanName] of labels)packed.koreanNames[name]=koreanName;
 const profile={objective:d.orders[0].objective,rows:projected},key=JSON.stringify(profile);
 if(!byProfile.has(key)){byProfile.set(key,packed.profiles.length);packed.profiles.push(profile);}
 packed.definitions[d.id]=byProfile.get(key);
}
fs.writeFileSync(outFile,JSON.stringify(packed)+'\n');
fs.writeFileSync(reportFile,lines.join('\n')+'\n');
const skus=['mission_item\tentity_class\titem_label\tresource_type\tinitial_content_scu_per_item\timmutable\tinventory_occupancy_unit\tinventory_occupancy_value\tresult'];
for(const [id,f] of [...usedItems].sort(([a],[b])=>a.localeCompare(b)))skus.push([id,f?.entity,f?.name,f?.resourceRef,
 f?.scuPerItem,f?.immutable,f?.occupancy?.unit,f?.occupancy?.value,f?.reason||'missing_record'].join('\t'));
fs.writeFileSync(path.join(path.dirname(reportFile),'mission-item-skus.tsv'),skus.join('\n')+'\n');
fs.writeFileSync(path.join(path.dirname(reportFile),'outside-board-parcel-orders.tsv'),otherFreight.join('\n')+'\n');
console.log({scope:lines.length-1,counts,outsideBoardRows:otherFreight.length-1,fractionalDefinitions:Object.keys(packed.definitions).length});
