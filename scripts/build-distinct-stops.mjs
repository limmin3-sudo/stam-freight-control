// Input: StarBreaker JSON exports of contractgenerator and contracttemplates from the same LIVE DCB.
import fs from 'node:fs';
import path from 'node:path';
import {exactFreightReference} from '../receipt-reference.mjs';
const [directory,manifest,output]=process.argv.slice(2);
const build=JSON.parse(fs.readFileSync(manifest)).Data.RequestedP4ChangeNum;
const records=new Map();
for(const file of fs.readdirSync(directory,{recursive:true}).filter(f=>f.endsWith('.json'))){
  records.set(file.replaceAll('\\','/').toLowerCase(),JSON.parse(fs.readFileSync(path.join(directory,file)))._RecordValue_);
}
const profiles={},definitions={},orderGroups={};
const catalog=JSON.parse(fs.readFileSync(new URL('../data/log-mission-index.json',import.meta.url)));
const normalize=name=>String(name||'').replace(/[\s_-]+/g,'').toLowerCase();
const ref=value=>typeof value==='string'?value.replace(/^_PointsTo_:/,''):null;
for(const record of records.values())for(const group of record.generators||[])for(const contract of [...group.contracts||[],...group.introContracts||[]]){
  if(contract.notForRelease||contract.workInProgress||group.notForRelease||group.workInProgress)continue;
  const file=contract.template?.split('libs/foundry/')[1];
  const template=records.get('libs/foundry/'+file?.toLowerCase());
  if(template?.notForRelease||template?.workInProgress)continue;
  const tokens=template?.objectiveTokens?.filter(t=>t?.objectiveHandler?.haulingOrders?.length);
  if(tokens?.length!==1)continue;
  const token=tokens[0], properties=contract.paramOverrides?.propertyOverrides||[];
  const variableByPointer=new Map(token.properties.filter(p=>p?._Pointer_).map(p=>[p._Pointer_,p.missionVariableName]));
  // HaulingOrder_Property expands into consecutive objective slots. The log
  // can emit just the first slot at a stop (e.g. 0 and 3 for two triples).
  const values=new Map([...(template.contractProperties||[]),...(group.contractParams?.propertyOverrides||[]),...properties]
    .filter(p=>p.missionVariableName).map(p=>[p.missionVariableName,p.value]));
  let slotCount=0;
  const slots=[],flat=[];
  for(const order of token.objectiveHandler.haulingOrders){
    slots.push(slotCount);
    const pointer=variableByPointer.get(ref(order.haulingOrdersProperty));
    const contents=order._Type_==='HaulingOrder_Property'?values.get(pointer)?.haulingOrderContent:[order];
    if(!contents?.length){slotCount=0;break;}
    for(const content of contents)flat.push({content,pickup:variableByPointer.get(ref(order.pickUpLocation)),dropoff:variableByPointer.get(ref(order.dropOffLocation))});
    slotCount+=contents.length;
  }
  if(!slotCount)continue;
  const orders=flat.length>slots.length&&exactFreightReference(catalog,{
    definitionId:contract.id,gameBuild:{status:'known',value:build},
  })?.definition?.rules.orders;
  if(flat.length>slots.length&&orders?.length===flat.length&&flat.every(({content,pickup,dropoff},i)=>{
    const row=orders[i],resource=content.resource?._RecordName_?.replace(/^ResourceType\./,'');
    const item=resource==='OrganiMass'?'Organics':resource;
    return pickup&&dropoff&&row.orderIndex===i&&row.kind==='Resource'&&item&&normalize(item)===normalize(row.name)&&
      content.minSCU===row.minScu&&content.maxSCU===row.maxScu&&content.maxContainerSize===row.maxBoxScu;
  })){
    orderGroups[contract.id]={objective:token.id,items:orders.map(o=>o.name),
      pickup:flat.map(o=>o.pickup),dropoff:flat.map(o=>o.dropoff)};
  }
  const exclusions=[];
  for(const role of ['pickup','dropoff']){
    const variables=token.objectiveHandler.haulingOrders.map(o=>variableByPointer.get(ref(o?.[role==='pickup'?'pickUpLocation':'dropOffLocation'])));
    for(const [i,name] of variables.entries()){
      const property=properties.find(p=>name&&p?.missionVariableName===name);
      for(const cond of property?.value?.matchConditions||[]){
        if(cond?._Type_!=='DataSetMatchCondition_ExcludeProperty')continue;
        const other=properties.find(p=>p?._Pointer_&&p._Pointer_===ref(cond.excludedProperty));
        variables.forEach((variable,j)=>{if(variable&&variable!==name&&variable===other?.missionVariableName)
          exclusions.push([role,Math.min(slots[i],slots[j]),Math.max(slots[i],slots[j])]);});
      }
    }
  }
  if(!exclusions.length)continue;
  const rules=[...new Set(exclusions.map(p=>p.join('/')))].sort();
  const key=token.id+' '+rules.join(' ');
  profiles[key]??=Object.keys(profiles).length;
  definitions[contract.id]=profiles[key];
}
if(!Object.keys(definitions).length)throw Error('No distinct freight stops found');
fs.writeFileSync(output,JSON.stringify({build,profiles:Object.keys(profiles),definitions,orderGroups})+'\n');
