// Offline audit. Only game-definition IDs and counts leave the local log scan.
import fs from 'node:fs';
import path from 'node:path';
import {parseLogLine} from '../integration/log/parser.mjs';

const [evidenceFile,live,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node scripts/audit-live-availability.mjs <evidence.json> <LIVE> <output directory>');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const {definitions,rules,receipts,scope}=read(evidenceFile);
const manifest=read(path.join(live,'build_manifest.id')).Data;
if(String(manifest.RequestedP4ChangeNum)!==String(scope.build))throw Error('Game and catalog builds differ');
if(!definitions.every(d=>Array.isArray(d.subContracts)))throw Error('Regenerate evidence.json to include generator subcontracts and broker gates');
const byId=new Map(),byName=Map.groupBy(definitions,d=>d.name);
for(const d of definitions){
  for(const key of [d.id,d.brokerId,...d.subContracts].filter(Boolean)){
    if(byId.has(key)&&byId.get(key)!==d.id)throw Error('Non-unique game definition or variant ID: '+key);
    byId.set(key,d.id);
  }
}
function increment(map,key){map.set(key,(map.get(key)||0)+1);}
const root=path.join(live,'logbackups');
const files=fs.readdirSync(root).filter(f=>f.endsWith('.log')).map(f=>path.join(root,f));
files.push(path.join(live,'Game.log'));
const markers=new Map(),shares=new Set(),accepted=new Set(),generated=new Map();
const inventory={build:scope.build,files:0,boardQueries:0,failedBoardQueries:0,
  otherBoardQueryLines:0,boardQueryLinesContainingUuids:0,explicitOfferNotices:0,shareMessages:0};
for(const file of files){
  if(!fs.existsSync(file))continue;
  const raw=fs.readFileSync(file,'utf8');
  const builds=new Set(Array.from(raw.matchAll(/\[CIG\] build_version\[(\d+)\]/g),m=>m[1]));
  if(builds.size!==1||!builds.has(String(scope.build)))continue;
  inventory.files++;
  for(const line of raw.split(/\r?\n/)){
    if(line.includes('<QueryAvailableMissions>')){
      inventory.boardQueries++;
      if(/<QueryAvailableMissions> Failed\./.test(line))inventory.failedBoardQueries++;
      else inventory.otherBoardQueryLines++;
      if(/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/i.test(line))inventory.boardQueryLinesContainingUuids++;
    }
    if(line.includes('<GenerateLocationProperty>')){
      const name=line.match(/ contract: (.+?) \[Team_/)?.[1];
      if(name)increment(generated,name);
    }
    if(line.includes('<SHUDEvent_OnNotification>')&&/Added notification "(?:Contract (?:Offered|Available)|Mission (?:Offered|Available)|(?:의뢰|계약) (?:제안|가능))\s*[:：]/i.test(line))inventory.explicitOfferNotices++;
    if(!['<CLocalMissionPhaseMarker::CreateMarker>','<SHUDEvent_OnNotification>','<MissionShared>'].some(tag=>line.includes(tag)))continue;
    const {event}=parseLogLine(line);
    if(event?.type==='share-observed'){inventory.shareMessages++;shares.add(event.missionId);}
    if(event?.type==='accepted')accepted.add(event.missionId);
    if(!event?.definitionId||!event.missionId)continue;
    const canonical=byId.get(event.definitionId);
    if(!canonical)continue;
    if(markers.has(event.missionId)&&markers.get(event.missionId)!==canonical)throw Error('Conflicting freight definition IDs on an instance');
    markers.set(event.missionId,canonical);
  }
}
const acceptedMarkers=new Map(),markerCounts=new Map();
for(const [id,definition] of markers){
  increment(markerCounts,definition);
  if(accepted.has(id))increment(acceptedMarkers,definition);
}
const receiptGroups=Map.groupBy(receipts,r=>r.definition);
if(inventory.files!==scope.logFiles)throw Error('Stored receipts and current logs differ. Regenerate evidence.json');
for(const d of definitions){
  const expected=receiptGroups.get(d.id)?.filter(r=>r.registration==='accepted').length||0;
  if(expected!==(acceptedMarkers.get(d.id)||0))throw Error('Stored receipts and current acceptance evidence differ for '+d.id);
}
const scenarioRefs=g=>[...(g.recordScenarios||[]),...(g.groupScenarios||[]),...(g.contractScenarios||[])];
const dedicated=d=>/^(?:missiontype\.)?(?:hauling(?:_[a-z]+)?|delivery|courier)$/i.test(d.type);
const linked=definitions.filter(d=>d.generator&&!d.flags.length);
const category=linked.filter(dedicated);
function boardCandidate(d){
  const g=rules[d.gates],availability=g.availability||g.generatorAvailability;
  return availability?.hideInMobiGlas===false&&g.requestOnly!==true&&g.initiallyActive!==false&&
    Number.isInteger(g.generation?.maxInstances)&&g.generation.maxInstances!==0;
}
const candidates=category.filter(boardCandidate),observed=definitions.filter(d=>receiptGroups.has(d.id));
const short=v=>typeof v==='string'?v.split('/').at(-1).replace(/\.json$/,''):v;
const json=v=>v==null?'':JSON.stringify(v,(k,value)=>short(value));
const header=['definition_id','internal_name','title','game_display_type','generator_section','generator',
  'subcontract_count','flags','hide_in_mobiglas','required_scenarios','min_standing','max_standing','reputation_scope',
  'broker_reputation_expression','prerequisite_types','max_instances','accepted_instances','self_joined_instances',
  'instances_with_objective_marker','client_location_generation_lines'];
function writeRows(name,rows){
  const tsv=[header,...rows.map(d=>{
    const g=rules[d.gates],avail=g.availability||g.generatorAvailability,group=receiptGroups.get(d.id)||[];
    const prerequisites=[...(avail?.prerequisites||[]),...(g.prerequisites||g.generatorPrerequisites||[])];
    return [d.id,d.name,d.title,d.type,d.section,d.generator,d.subContracts.length,d.flags.join('|')||'clear',
      avail?.hideInMobiGlas,json(scenarioRefs(g)),short(g.minStanding),short(g.maxStanding),short(g.scope),
      json(g.reputationRequirements?.expression),prerequisites.map(p=>p._Type_).join('|'),g.generation?.maxInstances,
      group.filter(r=>r.registration==='accepted').length,group.filter(r=>r.registration==='participant-joined').length,
      markerCounts.get(d.id)||0,byName.get(d.name)?.length===1?generated.get(d.name)||0:'ambiguous-debug-name'];
  })].map(row=>row.map(v=>String(v??'').replace(/[\t\r\n]+/g,' ')).join('\t')).join('\n')+'\n';
  fs.writeFileSync(path.join(output,name),tsv);
}
fs.mkdirSync(output,{recursive:true});
writeRows('availability-candidates.tsv',candidates);
writeRows('availability-observed.tsv',observed);
const groupCounts=(rows,getKey)=>Object.fromEntries([...Map.groupBy(rows,getKey)].map(([key,values])=>[key,values.length]));
const summary={...inventory,sharedInstances:shares.size,sharedWithKnownFreightDefinition:[...shares].filter(s=>markers.has(s)).length,
  clientGeneratedDebugNames:generated.size,clientGeneratedMatchedCatalog:[...generated.keys()].filter(n=>byName.get(n)?.length===1).sort(),
  catalog:definitions.length,linkedWithClearFlags:linked.length,primaryDisplayCategory:category.length,
  boardCandidates:candidates.length,candidatesByDisplay:groupCounts(candidates,d=>d.type),
  candidatesBySection:groupCounts(candidates,d=>d.section),candidatesWithScenarioGate:candidates.filter(d=>scenarioRefs(rules[d.gates]).length).length,
  parentsWithSubcontracts:candidates.filter(d=>d.subContracts.length).length,childVariants:candidates.reduce((count,d)=>count+d.subContracts.length,0),
  observedDefinitions:observed.length,observedInstances:receipts.length,observedByDisplay:groupCounts(observed,d=>d.type),
  freightMarkerInstances:markers.size,distinctMarkedDefinitions:markerCounts.size,markerDefinitionsWithoutReceipt:[...markerCounts.keys()].filter(id=>!receiptGroups.has(id)).length};
console.log(JSON.stringify(summary,null,2));
