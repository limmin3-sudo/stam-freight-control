// Optional retrospective comparison. This script never feeds cross-login
// estimates to the installed reader. Output contains no runtime or player IDs.
import fs from 'node:fs';
import path from 'node:path';
import {LogEvidence} from '../integration/log/state.mjs';
import {index,projectReceipts} from '../integration/log/project-receipts.mjs';
import {emptyDraft,routeReady,placeName} from '../apps/control-room/src/mission-trial.ts';
import {calculateFlight} from '../apps/control-room/src/flight-engine.mjs';

const [live, report, build='13220821']=process.argv.slice(2);
if (!live || !report) throw Error('Usage: node scripts/audit-gateway-archive.mjs <LIVE folder> <updated private receipts JSON> [build]');
globalThis.fetch=async()=>{throw Error('offline audit');};
const unresolved=JSON.parse(fs.readFileSync(report,'utf8')).receipts.filter(r=>r.lastActive.status==='needsStops');
const files=new Map(), archived=[];
const hostFrame=m=>JSON.stringify([m.zoneHostId,m.position]);
const joinFor=(worlds,line)=>worlds.findLast(w=>w.start<=line);
const buildMarker=new RegExp('\\[CIG\\] build_version\\['+build.replace(/\D/g,'')+'\\]');
for(const filename of ['Game.log',...fs.readdirSync(path.join(live,'logbackups')).filter(f=>f.startsWith('Game Build('+build+')')&&f.endsWith('.log'))]){
  const file=path.join(live,...(filename==='Game.log'?[]:['logbackups']),filename);
  const lines=fs.readFileSync(file,'utf8').split(/\r?\n/);
  if(!lines.some(l=>buildMarker.test(l)))continue;
  const worlds=[], state=new LogEvidence({locations:index});
  lines.forEach((line,i)=>{
    const start=i+1;
    const shard=line.match(/<Join PU> .*?\bshard\[([^\]]+)\]/)?.[1];
    if(shard) worlds.push({start,shard,echo:false,controls:new Map()});
    const world=worlds.at(-1);
    if(world){
      const echo=line.match(/<Update Shard Id> New Shard Id: ([\w-]+)\.? (?:Old Shard Id|\[Team)/)?.[1];
      if(echo && echo!==world.shard)world.conflict=true;
      if(echo===world.shard)world.echo=true;
      if(/^<\d{4}-/.test(line))world.lastAt=line.slice(1,25);
    }
    state.ingest(line,{input:filename,line:start});
  });
  files.set(filename,{worlds,lines});
  const snapshot=state.snapshot();
  for(const c of [...snapshot.contracts,...snapshot.pendingContracts]){
    for(const marker of c.markerObservations){
      const world=joinFor(worlds,marker.source.line);
      if(!world)continue;
      const match=index.match(marker.position,{gameBuild:c.gameBuild}), key=hostFrame(marker);
      if(match.status==='coordinate-match'){
        const point=match.candidates[0];
        if(point.system==='pyro'&&!point.multipleInstances){
          if(!world.controls.has(key))world.controls.set(key,new Map());
          const names=world.controls.get(key);
          if(!names.has(point.name)||names.get(point.name)>marker.at)names.set(point.name,marker.at);
        }
      }
      const proofs=(c.gatewayObjectives||[]).filter(e=>e.objectiveId===marker.objectiveId&&e.confirmation);
      for(const proof of proofs){
        if(proof.confirmation.source.input!==filename || joinFor(worlds,proof.confirmation.source.line)!==world)continue;
        archived.push({filename,world,key,name:proof.name});
      }
    }
  }
}

function controlsCompared(older,newer,until){
  const matches=new Set();
  for(const [key,oldNames] of older.controls){
    const recent=newer.controls.get(key);
    if(!recent)continue;
    const old=[...oldNames.keys()],observed=[...recent].filter(([,at])=>at<=until).map(([name])=>name);
    if(!observed.length)continue;
    if(old.length!==1||observed.length!==1||observed[0]!==old[0])return [];
    matches.add(old[0]);
  }
  return [...matches].sort();
}

console.log('sample\tdefinition_id\tmissing_role\tarchive_status\tprior_gateway\tcommon_independent_stations\tthree_controls_by_last_active\tplanner_visits_if_confirmed');
for(const receipt of unresolved){
  const [filename]=receipt.acceptedAtLine.split(' #');
  const {worlds,lines}=files.get(filename);
  const state=new LogEvidence({locations:index});
  const until=receipt.lastActive.until;
  for(const [i,line] of lines.entries()){
    if(line.slice(0,1)==='<' && line.slice(1,25)>until)continue;
    state.ingest(line,{input:filename,line:i+1});
  }
  const snapshot=state.snapshot();
  const c=[...snapshot.contracts,...snapshot.pendingContracts].find(c=>c.acceptedAt===receipt.acceptedAt&&c.definitionId===receipt.definition);
  if(!c)throw Error('Missing receipt '+receipt.sample);
  const missing=new Set(), estimates=[];
  for(const marker of c.markerObservations){
    const match=index.match(marker.position,{gameBuild:c.gameBuild});
    if(match.status!=='ambiguous'||match.candidates.length!==2||!match.candidates.every(p=>p.basis==='jump-point-relative'))continue;
    missing.add(marker.role);
    const world=joinFor(worlds,marker.source.line);
    if(!world?.echo||world.conflict)continue;
    const observations=archived.filter(a=>a.filename!==filename && a.world.lastAt<receipt.acceptedAt &&
      a.world.shard===world.shard && a.world.echo && !a.world.conflict && a.key===hostFrame(marker));
    const names=new Set(observations.map(a=>a.name));
    if(names.size!==1)continue;
    for(const a of observations){
      const controls=controlsCompared(a.world,world,world.lastAt);
      if(controls.length<3)continue;
      estimates.push({objectiveId:marker.objectiveId,name:a.name,controls,
        atCheckpoint:controlsCompared(a.world,world,until).length>=3});break;
    }
  }
  let visits=[];
  if(estimates.length){
    const modified={...c,gatewayObjectives:[...(c.gatewayObjectives||[]),...estimates]};
    const cards=(await projectReceipts({...snapshot,contracts:[modified],pendingContracts:[],candidates:[]})).cards;
    if(cards.length===1&&routeReady(cards[0])){
      const plan=calculateFlight({...emptyDraft(),partner:'operator',partnerSelected:true,allowUpperBounds:false,jobs:cards});
      if(!plan.visits.some(v=>v.events.some(e=>e.missionId===c.missionId)))throw Error('Missing route visit');
      visits=plan.visits.map(v=>placeName(v.locationId,1));
    }
  }
  console.log([receipt.sample,receipt.definition,[...missing],estimates.length?'cross-login-estimate':'unresolved',
    [...new Set(estimates.map(e=>e.name))].join(' | ')||'unknown',
    [...new Set(estimates.flatMap(e=>e.controls))].join(' | ')||'none',
    estimates.length?String(estimates.every(e=>e.atCheckpoint)):'n/a',visits.join(' -> ')||'not calculated'].join('\t'));
}
