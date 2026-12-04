// Analyst tool. A private output directory keeps player receipts away from the public checkout.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {exactFreightReference} from '../receipt-reference.mjs';
import crateData from '../data/live-crate-orders.json' with {type:'json'};
import parcelData from '../data/live-parcel-orders.json' with {type:'json'};
import {auditReceipts, writeReport} from './audit-live-receipts.mjs';

const [input,live,out,...options]=process.argv.slice(2);
const browserFile=options[0]&&!options[0].startsWith('--')?options.shift():undefined;
const [saveFlag,recordOutput]=options;
if(options.length&&(saveFlag!=='--save-combination-records'||!recordOutput||options.length!==2))throw Error('Expected --save-combination-records <private-directory>');
if(!input||!live||!out)throw Error('Usage: node scripts/audit-live-freight.mjs <starbreaker.exe | record-directory> <LIVE> <private-output-directory>');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const build=String(read(path.join(live,'build_manifest.id')).Data.RequestedP4ChangeNum);
const records=new Map();
const language=new Map();
function addLocalization(file){
  for(const line of fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/)){
    const sep=line.indexOf('=');if(sep>0)language.set(line.slice(0,sep).toLowerCase(),line.slice(sep+1));
  }
}
const localized=s=>typeof s==='string'&&s.startsWith('@')?language.get(s.slice(1).toLowerCase())||s:s||null;
const lookup=record=>records.set(record._RecordName_.toLowerCase(),record);
const types=['ContractGenerator','ContractTemplate','MissionBrokerEntry','TagDatabase'];
if(fs.statSync(input).isDirectory()){
  const ini=path.join(input,'Data','Localization','english','global.ini');
  if(fs.existsSync(ini))addLocalization(ini);
  for(const f of fs.readdirSync(input,{recursive:true}).filter(f=>f.endsWith('.json'))){
    const r=read(path.join(input,f));
    if(types.includes(r._RecordValue_?._Type_))lookup(r);
  }
}else{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stam-locale-audit-'));
  try{
    const job=spawn(input,['p4k','extract','--p4k',path.join(live,'Data.p4k'),'--filter','Data/Localization/english/global.ini','--output',temp],{windowsHide:true,stdio:'inherit'});
    await new Promise((resolve,reject)=>{job.once('error',reject);job.once('close',code=>code===0?resolve():reject(Error('Locale export '+code)));});
    addLocalization(path.join(temp,'Data','Localization','english','global.ini'));
  }finally{
    if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('stam-locale-audit-'))fs.rmSync(temp,{recursive:true,force:true});
  }
  for(const type of types){
    // Querying a complete legacy record can recursively expand unrelated
    // references. Export these files normally and check them against the
    // independent type index (including entries outside a generator).
    if(type==='MissionBrokerEntry'){
      const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stam-broker-audit-'));
      try{
        const run=async(args,visit)=>{
          const proc=spawn(input,['dcb',...args],{windowsHide:true,stdio:['ignore','pipe','inherit']});
          const status=new Promise((resolve,reject)=>{proc.once('error',reject);proc.once('close',code=>code===0?resolve():reject(Error('StarBreaker exit '+code)));});
          for await(const line of createInterface({input:proc.stdout,crlfDelay:Infinity}))visit?.(line);
          await status;
        };
        const archive=path.join(live,'Data.p4k'),expected=new Set();
        await run(['query','--p4k',archive,type+'.notForRelease'],line=>{const name=line.split('\t')[0];if(name.startsWith(type+'.'))expected.add(name.toLowerCase());});
        // A second pass also recovers transient directory creation failures
        // reported by some versions of StarBreaker when extracting in parallel.
        for(let attempt=0;attempt<2;attempt++){
          await run(['extract','--p4k',archive,'--filter','libs/foundry/records/missionbroker/**','--format','json','--output',tmp]);
          for(const f of fs.readdirSync(tmp,{recursive:true}).filter(f=>f.endsWith('.json'))){const r=read(path.join(tmp,f));if(r._RecordValue_?._Type_===type)lookup(r);}
          if(expected.size&&[...expected].every(key=>records.has(key)))break;
        }
        if(!expected.size||[...expected].some(key=>!records.has(key)))throw Error('Incomplete MissionBrokerEntry export');
      }finally{
        if(path.dirname(tmp)===os.tmpdir()&&path.basename(tmp).startsWith('stam-broker-audit-'))fs.rmSync(tmp,{recursive:true,force:true});
      }
      continue;
    }
    // Type queries also return records outside the usual contracts directories.
    const proc=spawn(input,['dcb','query','--p4k',path.join(live,'Data.p4k'),type],{windowsHide:true,stdio:['ignore','pipe','inherit']});
    const finished=new Promise((resolve,reject)=>{proc.once('error',reject);proc.once('close',code=>code===0?resolve():reject(Error(type+' exit '+code)));});
    let parts=[];
    for await(const line of createInterface({input:proc.stdout,crlfDelay:Infinity})){
      if(line==='{'&&parts.length){lookup(JSON.parse(parts.join('\n')));parts=[];}
      if(line.trim())parts.push(line);
    }
    if(parts.length)lookup(JSON.parse(parts.join('\n')));
    await finished;
  }
}
const ofType=type=>[...records.values()].filter(r=>r._RecordValue_._Type_===type);
if(recordOutput){
  for(const type of ['TagDatabase','ContractGenerator','ContractTemplate','MissionBrokerEntry']){
    fs.mkdirSync(type==='TagDatabase'?recordOutput:path.join(recordOutput,type),{recursive:true});
    for(const r of ofType(type)){
      const name=r._RecordName_;
      if(!name.startsWith(type+'.')||/[<>:"/\\|?*]/.test(name))throw Error('Invalid DataCore export name');
      if(type==='TagDatabase'&&name!=='TagDatabase.TagDatabase')continue;
      const dest=type==='TagDatabase'?'TagDatabase.json':path.join(type,name+'.json');
      fs.writeFileSync(path.join(recordOutput,dest),JSON.stringify(r));
    }
  }
}
const generators=ofType('ContractGenerator'),templates=ofType('ContractTemplate');
if(!generators.length||!templates.length)throw Error('Missing DataCore generator or template records');
const tags=new Map();
function collectTags(value,parents=[]){
  if(!value||typeof value!=='object')return;
  if(value.tagName)parents=[...parents,value.tagName];
  if(value.tagName&&value._RecordId_)tags.set(value._RecordId_,parents.join('/'));
  for(const child of Object.values(value))collectTags(child,parents);
}
for(const t of ofType('TagDatabase'))collectTags(t._RecordValue_);
const refName=ref=>typeof ref==='string'?ref.split('/').at(-1).replace(/\.json$/i,''):ref?._RecordName_;
function compact(value){
  if(typeof value==='string')return value.replace(/^file:\/\/(?:\.\.?\/)+/,'');
  if(Array.isArray(value))return value.map(compact);
  if(!value||typeof value!=='object')return value;
  if(value._RecordId_&&value._RecordName_)return tags.get(value._RecordId_)||value._RecordName_;
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,compact(v)]));
}
const rules=[],ruleMap=new Map();
function rule(value){const clean=compact(value),k=JSON.stringify(clean);if(!ruleMap.has(k)){ruleMap.set(k,rules.length);rules.push(clean);}return ruleMap.get(k);}
function flags(v,prefix){return ['notForRelease','workInProgress'].filter(k=>v?.[k]).map(k=>prefix+'.'+k);}
const mapTemplates=new Map(templates.map(t=>[t._RecordName_.slice('ContractTemplate.'.length).toLowerCase(),t]));
const templateIndex=new Map(),definitions=[],unresolved=[],unclassified=new Set(),legacy=new Map();
const sdk={sourceName:'SCMDB',version:'audited'};
const missingRef=ref=>typeof ref==='string'&&ref.startsWith('_PointsTo_:')?ref.slice('_PointsTo_:'.length):null;
function indexedProperties(...sets){
  const vars=new Map();
  for(const [source,list] of sets)for(const p of list||[]){
    const key=p?.missionVariableName||p?.extendedTextToken;
    if(key&&p.value)vars.set(key,{source,value:p.value});
  }
  return vars;
}
function presentation(t,g,c){
  const params=new Map([...(g?.stringParamOverrides||[]),...(c?.stringParamOverrides||[])].map(o=>[o.param?.toLowerCase(),o.value]));
  const strings=indexedProperties(['template',t.contractProperties],['group',g?.propertyOverrides],['contract',c?.propertyOverrides]);
  const resolve=(s)=>{
    const text=localized(s);
    if(!text)return null;
    return text.replace(/~mission\(([^)]+)\)/gi,(whole,key)=>{
      const values=strings.get(key)?.value?.options?.map(o=>o.textId).filter(Boolean);
      return values?.length&&new Set(values).size===1?localized(values[0]):whole;
    });
  };
  return {title:resolve(params.get('title')),company:resolve(params.get('contractor')),description:resolve(params.get('description'))};
}
function orderRules(template,group,contract){
  const sets=[['template',template.contractProperties],['group',group.contractParams?.propertyOverrides],['contract',contract.paramOverrides?.propertyOverrides]];
  const values=indexedProperties(...sets);
  const ownerPointers=new Map(sets.map(([scope,list])=>[scope,new Map((list||[]).filter(p=>p?._Pointer_).map(p=>[p._Pointer_,p]))]));
  const orders=[];
  for(const token of template.objectiveTokens||[]){
    if(!token?.objectiveHandler?.haulingOrders?.length)continue;
    const props=new Map((token.properties||[]).filter(p=>p?._Pointer_).map(p=>[p._Pointer_,p]));
    const variable=x=>{const p=props.get(missingRef(x));return p?.missionVariableName||p?.extendedTextToken||p?.property?.missionVariableName||null;};
    for(const o of token.objectiveHandler?.haulingOrders||[]){
      const origin=variable(o.haulingOrdersProperty),source=values.get(origin);
      const entries=o._Type_==='HaulingOrder_Property'?source?.value.haulingOrderContent:null;
      for(const row of (entries?.length?entries:[o])){
        // Embedded row.item points into the record that supplied the property
        // value. The outer order's pickup/dropoff pointers belong to the token.
        const itemProperty=entries?.length?ownerPointers.get(source.source)?.get(missingRef(row.item)):null;
        const item=entries?.length?itemProperty?.missionVariableName||itemProperty?.extendedTextToken:variable(row.item);
        const value=values.get(item)?.value;
        const filters=value?._Type_==='MissionPropertyValue_MissionItem'&&value.minItemsToFind===1&&value.maxItemsToFind===1?value.matchConditions:[];
        const candidates=filters?.length===1&&filters[0]?._Type_==='DataSetMatchCondition_SpecificItemsDef'?filters[0].items:null;
        const itemFile=candidates?.length===1&&typeof candidates[0]==='string'?candidates[0]:null;
        const pickup=variable(o.pickUpLocation),dropoff=variable(o.dropOffLocation);
        const rowRule={objective:token.id,kind:row._Type_,pickup,delivery:dropoff,
          cargo:row.resource?._RecordName_||refName(row.entityClass)||(itemFile?'MissionItem.'+refName(itemFile):null),
          ...(item?{itemVariable:item}:{}),minimum:row.minSCU??row.minAmount??null,
          maximum:row.maxSCU??row.maxAmount??null,unit:'minSCU' in row?'SCU':'minAmount' in row?'items':null,maxBox:row.maxContainerSize??null,
          source:entries?.length?source.source+'.'+origin+'.value.haulingOrderContent[]':'template.objectiveTokens[].objectiveHandler.haulingOrders[]'};
        for(const [k,name] of [['pickupMatch',pickup],['deliveryMatch',dropoff],['itemMatch',item]])if(values.has(name))rowRule[k]=rule(values.get(name));
        if(!rowRule.cargo)rowRule.orderReference=rule(row);
        orders.push(rowRule);
      }
    }
  }
  return orders;
}
function markFixedOrders(orders,catalog){
  const normalized=name=>String(name||'').toLowerCase().replace(/[\s_-]+/g,'');
  for(const [i,o] of orders.entries()){
    if(o.unit!=='SCU'||!(o.minimum>0))continue;
    if(o.minimum===o.maximum){o.fixedScu=o.minimum;o.fixedSource=o.source+'.minSCU = maxSCU';continue;}
    const ref=catalog?.rules?.orders?.[i];
    const resource=o.cargo?.replace(/^ResourceType\./,'');
    if(catalog?.rules?.orders?.length===orders.length&&ref?.orderIndex===i&&ref.kind==='Resource'&&
      normalized(ref.name)===normalized(resource==='OrganiMass'?'Organics':resource)&&
      o.maximum===0&&ref.minScu===o.minimum&&ref.maxScu===0&&ref.fixedQuantity===o.minimum){
      o.fixedScu=o.minimum;o.fixedSource=o.source+'.minSCU / maxSCU=0 + build-matched rules.orders[].fixedQuantity';
    }
  }
  return orders;
}
for(const record of generators){
  for(const g of record._RecordValue_.generators||[])for(const [section,children] of Object.entries(g)){
    for(const c of (Array.isArray(children)?children:[children])){
      if(!c?.id)continue;
      if(c.missionBrokerEntry){
        const key=refName(c.missionBrokerEntry).toLowerCase();
        if(legacy.has(key))throw Error('Multiple generator bindings for '+key);
        legacy.set(key,{record,g,c,section});
        continue;
      }
      if(!c.template)continue;
      const t=mapTemplates.get(refName(c.template).toLowerCase());
      if(!t){unresolved.push({id:c.id,template:refName(c.template)});continue;}
      const template=t._RecordValue_,gs=g.contractParams,cs=c.paramOverrides;
      const type=refName(cs?.missionTypeOverride||gs?.missionTypeOverride||template.contractDisplayInfo?.type)||'';
      const explicit=(template.objectiveTokens||[]).some(o=>o.objectiveHandler?.haulingOrders?.length);
      if(!explicit&&!/haul|delivery|courier/i.test(type)){unclassified.add(c.id);continue;}
      const status=[...flags(g,'generator'),...flags(c,'contract'),...flags(template,'template')];
      const reference=exactFreightReference(sdk,{definitionId:c.id,gameBuild:{status:'known',value:build}});
      const item=reference?.definition;
      const local=presentation(template,gs,cs);
      const pools=(item?.rules?.pools||[]).map(p=>({role:p.purpose||p.name,sites:(p.candidates||[]).map(c=>[c.system,c.name])}));
      const rulesOf=scope=>({stringOverrides:scope?.stringParamOverrides||[],intOverrides:scope?.intParamOverrides||[],boolOverrides:scope?.boolParamOverrides||[],tagReplacements:scope?.propertyTagReplacement||[],modifierOverrides:scope?.modifierOverrides||[]});
      const entry={id:c.id,name:c.debugName||t._RecordName_,title:local.title||item?.title||null,company:local.company||item?.giver||null,
        description:local.description,type,
        generator:record._RecordName_,group:g.debugName,section,template:t._RecordName_,templatePath:compact(c.template),
        subContracts:(c.subContracts||[]).map(s=>s.id),
        classification:explicit?'haulingOrders':'contractDisplayInfo.type',flags:status,
        gates:rule({faction:g.factionReputation,scope:g.reputationScope,minStanding:c.minStanding,maxStanding:c.maxStanding,
          recordScenarios:record._RecordValue_.required_active_scenarios,groupScenarios:g.required_active_scenarios,contractScenarios:c.required_active_scenarios,
          availability:g.defaultAvailability,prerequisites:c.additionalPrerequisites,generation:c.generationParams,lifeTime:c.contractLifeTime,
          groupOverrides:rulesOf(gs),contractOverrides:rulesOf(cs)}),
        rewards:rule(c.contractResults??null),orders:markFixedOrders(orderRules(template,g,c),item),pools:rule(pools)};
      definitions.push(entry);
      if(crateData.build===build&&Object.hasOwn(crateData.definitions,c.id)){
        const profile=crateData.profiles[crateData.definitions[c.id]];
        entry.fixedPrefilledOrders=profile.rows;
      }
      if(parcelData.build===build&&Object.hasOwn(parcelData.definitions,c.id)){
        entry.parcelOrders=parcelData.profiles[parcelData.definitions[c.id]].rows;
      }
      templateIndex.set(t._RecordName_,(templateIndex.get(t._RecordName_)||0)+1);
    }
  }
}
const brokers=ofType('MissionBrokerEntry');
if(!brokers.length)throw Error('Missing MissionBrokerEntry records. Include the legacy contract tree in the export.');
const aliases=new Set(),boundKeys=new Set();
for(const r of brokers){
  const b=r._RecordValue_,key=r._RecordName_.slice('MissionBrokerEntry.'.length).toLowerCase(),wrapped=legacy.get(key);
  if(wrapped)boundKeys.add(key);
  const type=refName(b.type)||'',explicit=(b.objectiveTokens||[]).some(o=>o?.objectiveHandler?.haulingOrders?.length);
  const module=b.missionModule?.split('/').at(-1)||'',fields=(b.properties||[]).map(o=>o?.missionVariableName||o?.extendedTextToken||'');
  const deliveryType=/haul|delivery|courier/i.test(type);
  const deliveryModule=/haul|cargo|delivery|courier/i.test(module);
  const itemItinerary=/delivery/i.test(r._RecordName_)&&[/pickup/i,/dropoff/i,/item/i].every(re=>fields.some(k=>re.test(k)));
  if(!explicit&&!deliveryType&&!deliveryModule&&!itemItinerary){unclassified.add(r._RecordId_);continue;}
  const {record,g,c,section}=wrapped||{},id=c?.id||r._RecordId_;
  const reference=exactFreightReference(sdk,{definitionId:id,gameBuild:{status:'known',value:build}});
  const item=reference?.definition;
  // Keep the definition UUID, MissionBrokerEntry UUID, and receipt UUID
  // distinct. A wrapped broker record represents the same content only once.
  const gateFields=Object.fromEntries(Object.entries(b).filter(([k])=>/reputationPrereq|reputationRequirements|localityAvailable|locationMission|availableDate|onlyAvailable|initiallyActive|showAsOffer|minRequired|required|excluded|missionTags|missionBuyIn|requestOnly|maxInstances|maxPlayers|canBeShared|onceOnly|missionDeadline|availableInPrison|failIf|respawn|instanceLifeTime|instanceHasLifeTime|canReaccept|Cooldown|lawfulMission/i.test(k)));
  const entry={id,brokerId:r._RecordId_,name:c?.debugName||r._RecordName_,title:localized(b.title)||item?.title||null,
    description:localized(b.description),company:localized(b.missionGiver)||item?.giver||refName(b.missionGiverRecord)||null,type,generator:record?._RecordName_||null,group:g?.debugName||null,
    section:section||'standaloneBrokerRecord',template:r._RecordName_,templatePath:c?compact(c.missionBrokerEntry):r._RecordName_,
    classification:explicit?'MissionBrokerEntry.haulingOrders':deliveryType?'MissionBrokerEntry.type':deliveryModule?'MissionBrokerEntry.missionModule':'MissionBrokerEntry.deliveryItemItinerary',
    flags:[...flags(g,'generator'),...flags(c,'contract'),...flags(b,'broker')],
    subContracts:(c?.subContracts||[]).map(s=>s.id),
    gates:rule({...gateFields,generatorAvailability:g?.defaultAvailability,generation:c?.generationParams,generatorPrerequisites:c?.additionalPrerequisites,
      faction:g?.factionReputation,scope:g?.reputationScope,minStanding:c?.minStanding,maxStanding:c?.maxStanding,
      recordScenarios:record?._RecordValue_.required_active_scenarios,groupScenarios:g?.required_active_scenarios,contractScenarios:c?.required_active_scenarios}),
    rewards:rule({fixedOrCalculated:b.missionReward,partial:b.partialRewardPayout,reputation:b.missionResultReputationRewards}),
    orders:markFixedOrders(orderRules({...b,contractProperties:b.properties},g||{},c||{}).map(o=>({...o,source:o.source.replace(/^template/,'broker')})),item),
    module:b.missionModule,properties:rule(b.properties||[]),
    pools:rule((item?.rules?.pools||[]).map(p=>({role:p.purpose||p.name,sites:(p.candidates||[]).map(c=>[c.system,c.name])})))};
  if(entry.brokerId!==id)aliases.add(entry.brokerId);
  definitions.push(entry);
}
if(boundKeys.size!==legacy.size)throw Error('Unresolved legacy generator bindings');
definitions.sort((a,b)=>a.id.localeCompare(b.id));
const ids=new Set(definitions.map(c=>c.id));
if(ids.size!==definitions.length)throw Error('Duplicate freight definition IDs require generator-scoped reconciliation');
const unreferenced=templates.filter(t=>t._RecordValue_.objectiveTokens?.some(x=>x.objectiveHandler?.haulingOrders?.length)&&!templateIndex.has(t._RecordName_)).map(x=>x._RecordName_).sort();
if(unresolved.length)throw Error('Unresolved templates: '+JSON.stringify(unresolved));
fs.mkdirSync(out,{recursive:true});
const receiptData=await auditReceipts(live,build,new Set([...ids,...aliases]),browserFile);
const canonical=new Map(definitions.filter(d=>d.brokerId).map(d=>[d.brokerId,d.id]));
for(const r of receiptData.receipts)if(canonical.has(r.definition)&&r.definition!==canonical.get(r.definition)){r.observedBrokerId=r.definition;r.definition=canonical.get(r.definition);}
const scope={build,generators:generators.length,templates:templates.length,unreferencedHaulingTemplates:unreferenced,otherDefinitions:unclassified.size,
  brokers:brokers.length,brokerFreight:definitions.filter(d=>d.brokerId).length,boundLegacy:legacy.size,standalone:definitions.filter(d=>d.section==='standaloneBrokerRecord').length,
  withOrders:definitions.filter(d=>d.classification.endsWith('haulingOrders')).length,enabled:definitions.filter(d=>!d.flags.length).length,...receiptData.scope};
const data={scope,definitions,rules,receipts:receiptData.receipts};
writeReport(out,data);
console.log(JSON.stringify({...scope,unreferencedHaulingTemplates:unreferenced.length,definitions:definitions.length}));
