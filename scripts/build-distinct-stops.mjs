// Input: StarBreaker JSON exports of contractgenerator and contracttemplates from the same LIVE DCB.
import fs from 'node:fs';
import path from 'node:path';
const [directory,manifest,output]=process.argv.slice(2);
const build=JSON.parse(fs.readFileSync(manifest)).Data.RequestedP4ChangeNum;
const records=new Map();
for(const file of fs.readdirSync(directory,{recursive:true}).filter(f=>f.endsWith('.json'))){
  records.set(file.replaceAll('\\','/').toLowerCase(),JSON.parse(fs.readFileSync(path.join(directory,file)))._RecordValue_);
}
const profiles={},definitions={};
const ref=value=>typeof value==='string'?value.replace(/^_PointsTo_:/,''):null;
for(const record of records.values())for(const group of record.generators||[])for(const contract of group.contracts||[]){
  if(contract.notForRelease||contract.workInProgress||group.notForRelease||group.workInProgress)continue;
  const file=contract.template?.split('libs/foundry/')[1];
  const template=records.get('libs/foundry/'+file?.toLowerCase());
  const tokens=template?.objectiveTokens?.filter(t=>t?.objectiveHandler?.haulingOrders?.length);
  if(tokens?.length!==1)continue;
  const token=tokens[0], properties=contract.paramOverrides?.propertyOverrides||[];
  const variableByPointer=new Map(token.properties.filter(p=>p?._Pointer_).map(p=>[p._Pointer_,p.missionVariableName]));
  const exclusions=[];
  for(const role of ['pickup','dropoff']){
    const variables=token.objectiveHandler.haulingOrders.map(o=>variableByPointer.get(ref(o?.[role==='pickup'?'pickUpLocation':'dropOffLocation'])));
    for(const [i,name] of variables.entries()){
      const property=properties.find(p=>name&&p?.missionVariableName===name);
      for(const cond of property?.value?.matchConditions||[]){
        if(cond?._Type_!=='DataSetMatchCondition_ExcludeProperty')continue;
        const other=properties.find(p=>p?._Pointer_&&p._Pointer_===ref(cond.excludedProperty));
        variables.forEach((variable,j)=>{if(variable&&variable!==name&&variable===other?.missionVariableName)
          exclusions.push([role,Math.min(i,j),Math.max(i,j)]);});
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
fs.writeFileSync(output,JSON.stringify({build,profiles:Object.keys(profiles),definitions})+'\n');
