// Build-dependent display categories and objective marker layouts, independent of player receipts.
import fs from 'node:fs';
import path from 'node:path';
import {exactFreightReference} from '../receipt-reference.mjs';
import resources from '../data/live-resource-orders.json' with {type:'json'};

const [input, output, records, quantities] = process.argv.slice(2);
if (!quantities) throw Error('Expected a LIVE evidence export, output JSON, DataCore record directory and per-definition quantity TSV');
const {definitions, scope} = JSON.parse(fs.readFileSync(input,'utf8'));
const audited = new Map(fs.readFileSync(quantities,'utf8').trim().split(/\r?\n/).slice(1).map(line=>{
  const fields=line.split('\t');
  return [fields[0],JSON.parse(fields[7])];
}));
const dedicated=/^(?:hauling(?:_(?:local|planetary|solar|interstellar))?|courier|missiontype\.delivery)$/;
const freight=new Set(), other=new Set(), layoutById=new Map(), ambiguous=new Set(), aligned=new Set();
const profiles=[], profileByValue=new Map();
const cache=new Map();
const readRecord=name=>{
  if (!cache.has(name)) cache.set(name,JSON.parse(fs.readFileSync(path.join(records,name.split('.')[0],name+'.json'),'utf8'))._RecordValue_);
  return cache.get(name);
};
const build=String(scope.build);
function markerProfile(definition) {
  const orders=definition.orders;
  if (!orders.length || definition.flags.length || orders.some(o=>!o.pickup||!o.delivery||!o.unit)) return;
  const source=readRecord(definition.template);
  const hauling=source.objectiveTokens.filter(t=>t.objectiveHandler?._Type_==='ObjectiveHandler_Hauling');
  if (hauling.length!==1 || hauling[0].objectiveHandler.hideMarkers || !orders.every(o=>o.objective===hauling[0].id)) return;
  const labels=key=>{
    const values=new Map();
    return orders.map(o=>{
      if(!values.has(o[key])) values.set(o[key],values.size);
      return values.get(o[key]);
    });
  };
  const pickup=labels('pickup'), dropoff=labels('delivery');
  // A cap can omit some orders. All selected orders must still use the same two
  // variables for this case to prove a required pickup and delivery location.
  if (hauling[0].objectiveHandler.haulingLimitProperty && (pickup.some(Boolean)||dropoff.some(Boolean))) return;
  const layout=[hauling[0].id,pickup,dropoff], serialized=JSON.stringify(layout);
  if(!profileByValue.has(serialized)){profileByValue.set(serialized,profiles.length);profiles.push(layout);}
  return profileByValue.get(serialized);
}
function addLayout(id,index){
  if(layoutById.has(id)&&layoutById.get(id)!==index)ambiguous.add(id);
  else layoutById.set(id,index);
}
function referenceAligned(d){
  const expected=audited.get(d.id);
  if(!expected || !expected.every(o=>o.unit==='SCU'))return false;
  const reference=exactFreightReference({sourceName:'SCMDB',version:'audit'},{definitionId:d.id,gameBuild:{status:'known',value:build}});
  const ref=reference?.definition?.rules?.orders;
  if(!ref||ref.length!==expected.length)return false;
  return ref.every((r,i)=>{
    const o=expected[i],correction=resources.build===build&&resources.corrections[d.id]?.find(c=>c[0]===i&&c[1]===r.id&&c[6]===r.name);
    return r.kind==='Resource'&&r.orderIndex===i&&r.minScu===o.min&&r.maxScu===o.max&&o.name===(correction?correction[2]:r.name);
  });
}
for(const d of definitions){
  for(const id of [d.id,d.brokerId,...d.subContracts].filter(Boolean))
    (dedicated.test(d.type)?freight:other).add(id.toLowerCase());
  const profile=markerProfile(d);
  if(profile===undefined)continue;
  addLayout(d.id,profile);
  if(d.brokerId)addLayout(d.brokerId,profile);
  // Subcontract property replacements can change the order sequence. A child
  // alias gets a layout only when it has no overrides affecting mission data.
  if(d.subContracts.length && d.generator){
    const generator=readRecord(d.generator).generators;
    for(const group of generator) for(const contract of group[d.section]||[]) if(contract.id===d.id){
      for(const child of contract.subContracts||[]){
        if(child.modifierOverrides.length||child.intParamOverrides.length||child.boolParamOverrides.length||
           child.propertyOverrides.some(p=>p.value?._Type_!=='MissionPropertyValue_Location'))continue;
        addLayout(child.id,profile);
      }
    }
  }
  if(referenceAligned(d))aligned.add(d.id);
}
if(!freight.size||!scope.build||!profiles.length)throw Error('Missing LIVE classification or objective layouts');
const ids=[...freight].filter(id=>!other.has(id)).sort();
for(const id of ambiguous)layoutById.delete(id);
const knownIds=new Set(ids);
const stopProfiles=ids.map(id=>layoutById.get(id)??-1);
const extraStopProfiles=Object.fromEntries([...layoutById].filter(([id])=>!knownIds.has(id)));
const alignedIdIndices=ids.flatMap((id,i)=>aligned.has(id)?[i]:[]);
const extraAlignedIds=[...aligned].filter(id=>!knownIds.has(id));
fs.writeFileSync(output,JSON.stringify({build,ids,stopProfiles,extraStopProfiles,profiles,alignedIdIndices,extraAlignedIds})+'\n');
