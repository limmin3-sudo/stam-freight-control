// Read-only diagnostics. Cross-check observations without assigning a place to a receipt.
import fs from 'node:fs';
import path from 'node:path';
import {parseLogLine} from '../integration/log/parser.mjs';
import {locationIndex} from '../integration/log/locations.mjs';
import locations from '../data/log-location-index.json' with {type:'json'};

const [live,baselineFile,out]=process.argv.slice(2);
if(!out)throw Error('Usage: node scripts/audit-blocked-gateway-evidence.mjs <LIVE> <private-evidence.json> <report.tsv>');
const read=file=>fs.readFileSync(file,'utf8');
const index=locationIndex(locations);
const baseline=JSON.parse(read(baselineFile)),build=String(baseline.scope.build);
const archived=path.join(live,'logbackups');
const files=new Map([...[...fs.readdirSync(archived)].filter(n=>n.endsWith('.log')).map(n=>[n,path.join(archived,n)]),['Game.log',path.join(live,'Game.log')]]);
const placements=read(new URL('../docs/live-freight-13220821/pyro-placements.tsv',import.meta.url)).trim().split(/\r?\n/).slice(1)
 .map(l=>l.split('\t')).filter(p=>p[0]===build);
const gateways=['Nyx Gateway','Stanton Gateway'].map(name=>placements.find(p=>p[4]===name));
if(gateways.some(p=>!p)||gateways[0][7]!==gateways[1][7])throw Error('Re-audit gateway frames for this build');
const frame=gateways[0][7].split(',').map(Number);
const orbitals=new Map(placements.flatMap(p=>{
 const name=p[1].match(/_RR_(P\d+_(?:L[1-5]|LEO))_/);
 return name?[[`RR_${name[1]}`,p[4]]]:[];
}));

const unresolved=[];
for(const row of baseline.receipts.filter(r=>r.lastActive.status==='needsStops')){
 const marker=row.lastActive.evidence.find(e=>e.kind==='marker-observed'&&e.value.length===2&&
  e.value.includes('pyro/Nyx Gateway')&&e.value.includes('pyro/Stanton Gateway'));
 if(!marker)continue;
 const [file,line]=marker.source.split(' #');
 if(!/^R\d+$/.test(row.sample)||!files.has(file))throw Error('Original sample log not found');
 const raw=read(files.get(file)).split(/\r?\n/)[Number(line)-1];
 const event=parseLogLine(raw,{}).event;
 if(event?.type!=='marker-observed'||event.objectiveId!==marker.objective||
  !event.position.every((v,i)=>Math.abs(v-frame[i])<1e-6))throw Error('Frozen marker differs for '+row.sample);
 unresolved.push({sample:row.sample,definition:row.definition,file,markerLine:Number(line),id:event.missionId,
  objective:event.objectiveId,host:event.zoneHostId,until:row.lastActive.until,files:0,hostLabelLines:0,updates:[],clues:[]});
}
const byId=new Map(unresolved.map(r=>[r.id,r]));
const report=['sample\tdefinition\tmissing_objective\tlog\tmarker_line\tretained_files_with_same_receipt\tlines_with_zone_host_and_explicit_gateway_name\tobjective_state_lines_before_cutoff\tlocal_warehouse_clue\tmarker_remove_line\tnamed_warehouse_query_line\trepeat_warehouse_query_line\tlift_transfer_line\tobjective_update_line\tplatform_start_line\tbaseline_route_status'];
const count={logs:files.size,buildLogs:0,markerInventoryControls:0,markerInventoryMismatches:0,liftControls:0,liftMismatches:0};
const markerControlSites=new Set(),liftControlSites=new Set();
for(const [file,p] of files){
 const contents=read(p);
 for(const r of unresolved)if(contents.includes(r.id))r.files++;
 if(!contents.includes(`[CIG] build_version[${build}]`))continue;
 count.buildLogs++;
 const localCases=unresolved.filter(r=>r.file===file);
 const hostExpr=localCases.length?new RegExp('(?<![a-z0-9])('+[...new Set(localCases.map(r=>r.host))].join('|')+')(?![a-z0-9])','i'):null;
 let world=0,actor=null;
 const markers=new Map(),removes=[],inventory=[],queries=[],unstows=[],platforms=[],updates=[],travel=[];
 for(const [n,l] of contents.split(/\r?\n/).entries()){
  const line=n+1,at=Date.parse(l.slice(1,25)),base={at,line,world};
  if(l.includes('<Join PU>')||l.includes('[Trace] @session:')){world++;continue;}
  if(hostExpr&&/RR_JP_Pyro(?:Stanton|Nyx)|rs_ext_pyro-(?:stan|nyx)_jp|\b(?:Nyx|Stanton) Gateway/i.test(l)){
   const host=l.match(hostExpr)?.[1];for(const r of localCases)if(r.host===host)r.hostLabelLines++;
  }
  if(l.includes('<AccountLoginCharacterStatus_Character>')){actor=parseLogLine(l,{}).event?.playerId||null;continue;}
  if(l.includes('<CLocalMissionPhaseMarker::CreateMarker>')){
   const e=parseLogLine(l,{}).event;
   if(e?.position){
    const match=index.match(e.position,{gameBuild:{status:'known',value:build}});
    const name=match.status==='coordinate-match'?match.candidates[0].name:null,key=[world,e.missionId,e.objectiveId].join(' ');
    if(!markers.has(key))markers.set(key,name);
    else if(markers.get(key)!==name)markers.set(key,null);
   }
  }else if(l.includes('<CObjectiveMarkerComponent::RemovePlayer>')&&l.includes('OnDisconnect: 0')){
   const m=l.match(/- RemovePlayer - [^\[\]\r\n]+\[(\d+)\] added to removed player list \(autoAddPlayers=true\) - OnDisconnect: 0, missionId\[([\w-]+)\], objectiveId\[([\w-]+)\]/);
   if(m&&actor===m[1])removes.push({...base,id:m[2],objective:m[3]});
  }else if(l.includes('<RequestLocationInventory>')){
   const name=l.match(/requested inventory for Location\[([\w-]+)\]/)?.[1];
   if(name)inventory.push({...base,name});
  }else if(l.includes('<Query Inventory>')){
   const warehouse=l.match(/Inventory\[\d+:Location:(\d+)\]/)?.[1];
   if(warehouse)queries.push({...base,warehouse});
  }else if(l.includes('Processed bindings into transfer request - Entities:')){
   const warehouse=l.match(/Location: (\d+) - RequestId:/)?.[1];
   if(warehouse)unstows.push({...base,warehouse});
  }else if(l.includes('<CSCLoadingPlatformManager::OnLoadingPlatformStateChanged>')&&
      /Platform state changed to (?:OpeningLoadingGate|RaisingPlatform)\b/.test(l))platforms.push(base);
  else if(l.includes('<ObjectiveUpserted>')){
   const e=parseLogLine(l,{}).event;
   if(e)updates.push({...base,id:e.missionId,objective:e.objectiveId,state:e.state});
  }else if(l.includes('<Player Selected Quantum Target - Local>')||l.includes('<Quantum Drive Arrived - Arrived at Final Destination>'))travel.push(base);
 }
 const pairs=new Map(queries.map(q=>[q.line,q]));
 const paired=inventory.flatMap(i=>{const q=pairs.get(i.line+1);return q&&q.world===i.world&&q.at-i.at<=1000?[{...i,query:q}]:[];});
 const key=e=>[e.world,e.id,e.objective].join(' ');
 for(const marker of removes){
  const named=paired.find(w=>w.world===marker.world&&w.line>marker.line&&w.at-marker.at<=6000);
  const known=markers.get(key(marker)),expected=orbitals.get(named?.name);
  if(known&&expected){count.markerInventoryControls++;markerControlSites.add(expected);if(known!==expected)count.markerInventoryMismatches++;}
 }
 for(const e of updates){
  const r=byId.get(e.id),scoped=r&&r.file===file&&r.objective===e.objective&&e.at<=Date.parse(r.until);
  if(scoped)r.updates.push(e.line+' '+e.state);
  if(e.state!=='MISSION_OBJECTIVE_STATE_INPROGRESS'||!e.objective.startsWith('pickup_'))continue;
  const transfer=unstows.findLast(t=>t.world===e.world&&t.line<e.line&&e.at-t.at<=10000);
  const start=platforms.find(t=>t.world===e.world&&t.line>e.line&&t.at-e.at<=2000);
  const repeated=transfer&&queries.findLast(q=>q.world===e.world&&q.line<transfer.line&&transfer.at-q.at<=30000);
  if(!start||!repeated||repeated.warehouse!==transfer.warehouse)continue;
  const marker=removes.findLast(m=>key(m)===key(e)&&m.line<repeated.line&&e.at-m.at<=300000);
  if(!marker)continue;
  const named=paired.find(w=>w.world===e.world&&w.line>marker.line&&w.at-marker.at<=6000);
  if(!named||named.query.warehouse!==transfer.warehouse||named.query.line>=repeated.line||
    travel.some(t=>t.world===e.world&&t.line>marker.line&&t.line<=start.line)||
    inventory.some(w=>w.world===e.world&&w.line>named.line&&w.line<=start.line&&w.name!==named.name))continue;
  const expected=orbitals.get(named.name),known=markers.get(key(e));
  if(expected&&known){count.liftControls++;liftControlSites.add(expected);if(known!==expected)count.liftMismatches++;}
  if(scoped&&start.at<=Date.parse(r.until)&&['RR_JP_PyroNyx','RR_JP_PyroStanton'].includes(named.name))
   r.clues.push([named.name,marker.line,named.query.line,repeated.line,transfer.line,e.line,start.line]);
 }
}
for(const r of unresolved){
 const fields=[r.sample,r.definition,r.objective,r.file,r.markerLine,r.files,r.hostLabelLines,r.updates.join(' | ')];
 const clues=r.clues.length?r.clues:[Array(7).fill('')];
 for(const clue of clues)report.push([...fields,...clue,'needsStops'].join('\t'));
}
fs.writeFileSync(out,report.join('\n')+'\n');
console.log({...count,markerControlSites:markerControlSites.size,liftControlSites:liftControlSites.size,
 checked:unresolved.length,localClues:unresolved.filter(r=>r.clues.length).length});
