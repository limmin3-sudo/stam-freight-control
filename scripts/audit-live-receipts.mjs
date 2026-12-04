import fs from 'node:fs';
import path from 'node:path';
import {parseLogLine} from '../integration/log/parser.mjs';
import {LogEvidence} from '../integration/log/state.mjs';
import {identityResolver} from '../integration/log/participation.mjs';
import {index,projectReceipts} from '../integration/log/project-receipts.mjs';
import {receiptCategory} from '../integration/log/read-assist.mjs';
import {emptyDraft,navigablePlace,placeName,routeReady,shipmentScu} from '../apps/control-room/src/mission-trial.ts';
import {calculateFlight} from '../apps/control-room/src/flight-engine.mjs';
import {deliveryNotice,namedCargoGoal} from '../objective-text.mjs';

const order=(a,b)=>a.at.localeCompare(b.at)||a.source.input.localeCompare(b.source.input)||a.source.line-b.source.line;
const place=id=>navigablePlace(id)?placeName(id,1):null;
function logFiles(live){
  const backups=path.join(live,'logbackups');
  return [...(fs.existsSync(backups)?fs.readdirSync(backups).filter(f=>f.endsWith('.log')).map(f=>path.join(backups,f)):[]),path.join(live,'Game.log')].filter(fs.existsSync);
}
function evidenceRows(contract){
  const found=new Map();
  const add=(e,kind,value)=>{
    const key=JSON.stringify([kind,e.objectiveId,value]),source=path.basename(e.source.input)+' #'+e.source.line;
    if(!found.has(key))found.set(key,{kind,objective:e.objectiveId,value,source});
  };
  for(const e of [...contract.markerObservations,...contract.routeMarkerObservations]){
    const match=index.match(e.position,{gameBuild:contract.gameBuild});
    add(e,e.type,match?.candidates.map(p=>p.system+'/'+p.name)||[]);
  }
  for(const e of [...contract.quantityObservations,...contract.objectiveNotices]){
    const goal=namedCargoGoal(e.notification),delivery=deliveryNotice(e.notification);
    add(e,e.type,{item:goal?.commodity||delivery?.commodity,place:goal?.place||delivery?.dropoffText,amount:e.total,unit:e.unit});
  }
  for(const e of contract.gatewayObjectives||[]){
    if(e.confirmation)add({objectiveId:e.objectiveId,source:e.confirmation.source},e.basis,e.name);
  }
  return [...found.values()];
}
export function auditShipmentFields(row){
  const volume=shipmentScu(row);
  return [place(row.from),place(row.to),row.cargo[1]||null,row.cargoShape==='cryopod'||!(volume>0)?null:volume];
}
async function checkpoint(snapshot,id){
  const c=[...snapshot.contracts,...snapshot.pendingContracts].find(c=>c.missionId===id);
  const card=c&&(await projectReceipts({...snapshot,contracts:[c],pendingContracts:[],candidates:[]})).cards[0];
  if(!card)return {status:'noCard',rows:[],visits:[],evidence:[]};
  // Remove observations in groups and re-run production projection. This labels
  // the smallest tested input set that suffices for the same order/field value.
  const variants={};
  for(const [key,marker,hud,title] of [['static',false,false,false],['title',false,false,true],['marker',true,false,true],['hud',false,true,true]]){
    const amended={...c,...(!title?{title:null,titleObservations:[]}:{}),
      ...(!marker?{markerObservations:[],routeMarkerObservations:[],gatewayObjectives:[],gatewayPickups:[]}:{}),
      ...(!hud?{objectiveNotices:[],quantityObservations:[]}:{}),originalManifest:null};
    const small={...snapshot,contracts:[amended],pendingContracts:[],candidates:[]};
    variants[key]=(await projectReceipts(small)).cards[0]?.shipments||[];
  }
  const rows=card.shipments.map((s,i)=>{
    const values=auditShipmentFields(s),sources=values.map((value,j)=>{
      if(value==null)return 'unknown';
      const same=key=>variants[key].length===card.shipments.length&&variants[key][i]?.cargo[1]===s.cargo[1]&&auditShipmentFields(variants[key][i])[j]===value;
      if(same('static'))return 'static';
      if(same('title'))return 'title';
      if(same('marker')&&same('hud'))return 'markerOrHud';
      if(same('marker'))return 'marker';
      if(same('hud'))return 'hud';
      return 'combined';
    });
    return {values,sources,...(s.parcelContents?{parcelContents:s.parcelContents}:{}),...(s.cargoShape==='cryopod'?{podCount:s.scu||null}:{})};
  });
  const status=card.state==='conflict'||card.state==='ended'?card.state:receiptCategory(card)!=='freight'?'unclassified':routeReady(card)?'planned':'needsStops';
  let visits=[];
  if(status==='planned'){
    const draft={...emptyDraft(),partner:'operator',partnerSelected:true,allowUpperBounds:false,jobs:[card]};
    const plan=calculateFlight(draft);
    if(!plan.visits.some(v=>v.events.some(e=>e.missionId===id)))throw Error('Planner lost receipt event');
    visits=plan.visits.map(v=>placeName(v.locationId,1));
  }
  return {status,rows,visits,evidence:evidenceRows(c),
    routeOnly:!!(card.observedStops&&rows.some(r=>!r.values[0]||!r.values[1])),
    knownReward:card.rewardUnknown?null:card.pay,reserved:Object.entries(card.reservations||{}).map(([id,scu])=>[place(id),scu])};
}
export async function auditReceipts(live,build,ids,browserFile){
  // The audit reproduces locally installed behaviour with the bundled catalogs.
  globalThis.fetch=async()=>{throw Error('Offline audit');};
  const browser=browserFile?JSON.parse(fs.readFileSync(browserFile,'utf8')):[];
  const checked=new Map(browser.map(r=>[r.id+' '+r.phase,r]));
  const contracts=new Map(),ambient=new Map(),unknownFiles=[];
  for(const file of logFiles(live)){
    const lines=fs.readFileSync(file,'utf8').split(/\r?\n/);
    const builds=[...new Set(lines.map(l=>l.match(/\[CIG\] build_version\[(\d+)\]/)?.[1]).filter(Boolean))];
    if(builds.length!==1){unknownFiles.push(path.basename(file));continue;}
    if(builds[0]!==build)continue;
    const global=[];
    lines.forEach((line,i)=>{
      const e=parseLogLine(line,{input:path.basename(file),line:i+1}).event;
      if(!e)return;
      if(!e.missionId)global.push(e);
      else{if(!contracts.has(e.missionId))contracts.set(e.missionId,[]);contracts.get(e.missionId).push(e);}
    });
    ambient.set(path.basename(file),global);
  }
  // Replay every event in the same log, just as the installed reader does.
  // Another receipt may contribute a warehouse confirmation or an exclusion.
  const fileEvents=Map.groupBy([...contracts.values()].flat(),e=>e.source.input);
  const receipts=[],unmatched=[];let acceptanceCount=0;
  for(const [id,events] of contracts){
    events.sort(order);
    const files=new Set(events.map(e=>e.source.input));
    const global=[...files].flatMap(f=>ambient.get(f));
    const observed=[...global,...[...files].flatMap(f=>fileEvents.get(f))];
    const identity=identityResolver(global.filter(e=>e.type==='local-character-observed'));
    const accepted=events.find(e=>e.type==='accepted'||e.type==='participant-joined'&&identity.actor(e)==='self');
    if(!accepted)continue;
    acceptanceCount++;
    const freight=events.find(e=>e.hauling||ids.has(e.definitionId));
    if(!freight){unmatched.push({title:accepted.title||null,definitionIds:[...new Set(events.map(e=>e.definitionId).filter(Boolean))]});continue;}
    const terminal=events.find(e=>e.type==='participant-left'&&identity.actor(e)==='self'||e.type==='ended'&&identity.actor(e)!=='other'||e.type==='terminal-notice-observed'||e.type==='mission-state-observed'&&['MISSION_STATE_COMPLETED','MISSION_STATE_FAILED'].includes(e.state));
    const last=events.filter(e=>!terminal||order(e,terminal)<0).at(-1)||accepted;
    const record={definition:freight.definitionId,title:accepted.title||null,acceptedAt:accepted.at,acceptedAtLine:path.basename(accepted.source.input)+' #'+accepted.source.line,
      registration:accepted.type,end:terminal?.completion||terminal?.state||terminal?.type||null};
    for(const phase of ['accepted','lastActive']){
      const until=Math.max(Date.parse(accepted.at)+2000,phase==='lastActive'?Date.parse(last.at):0);
      const input=observed.filter(e=>Date.parse(e.at)<=until&&(!terminal||order(e,terminal)<0)).sort(order);
      const state=new LogEvidence({locations:index});
      for(const e of input)state.add(e);
      const result=await checkpoint(state.snapshot(),id);
      const ui=checked.get(id+' '+phase);
      if(ui&&(ui.status!==result.status||!ui.ok))throw Error('Browser and local replay differ at '+accepted.at);
      record[phase]={...result,until:new Date(until).toISOString(),browserVerified:!!ui};
    }
    receipts.push(record);
  }
  receipts.sort((a,b)=>a.acceptedAt.localeCompare(b.acceptedAt)||a.definition.localeCompare(b.definition));
  receipts.forEach((r,i)=>r.sample='R'+String(i+1).padStart(3,'0'));
  return {receipts,scope:{logFiles:ambient.size,ambiguousBuildFiles:unknownFiles,allAcceptances:acceptanceCount,otherOrUnclassified:unmatched}};
}
function tsv(cells){return cells.map(v=>String(v??'').replace(/[\t\r\n]+/g,' ')).join('\t');}
function publicDefinitions(data){
  const columns=['definition_id','broker_record_id','internal_name','title_template','giver_or_label','mission_type','generator_section','release_flags',
    'generator','template_or_broker_record','classification_evidence','cargo_orders','rule_scopes','standing_min','standing_max','prefilled_crate_orders'];
  return [tsv(columns),...data.definitions.map(d=>{
    const gates=data.rules[d.gates];
    const orders=d.orders.map((o,i)=>({objective:o.objective,pickup:o.pickup,delivery:o.delivery,cargo:o.cargo,itemVariable:o.itemVariable,min:o.minimum,max:o.maximum,unit:o.unit,
      source:o.source,fixedScu:o.fixedScu,fixedSource:o.fixedSource,...(d.parcelOrders?.[i]?{parcelContentsAtIssue:d.parcelOrders[i].contents}:{})}));
    return tsv([d.id,d.brokerId,d.name,d.title,d.company,d.type,d.section,d.flags.join(',')||'clear',d.generator,d.template,d.classification,
      JSON.stringify(orders),gates.scope,gates.minStanding,gates.maxStanding,JSON.stringify(d.fixedPrefilledOrders||[])]);
  })].join('\n')+'\n';
}
export function writeReport(out,data){
  const {definitions,receipts}=data;
  const qa=[tsv(['definition_id','checkpoint','receipts','routes_planned','complete_manifests','blocked_missing_pickup','blocked_missing_delivery'])];
  const byDefinition=Map.groupBy(receipts,receipt=>receipt.definition);
  for(const definition of [...byDefinition.keys()].sort()){
    for(const phase of ['accepted','lastActive']){
      const observations=byDefinition.get(definition).map(receipt=>receipt[phase]);
      const planned=observations.filter(observation=>observation.status==='planned');
      const complete=planned.filter(({rows})=>rows.length&&rows.every(({values})=>values.every(value=>value!=null)));
      const blocked=observations.filter(observation=>observation.status==='needsStops');
      const missingAt=index=>blocked.filter(({rows})=>rows.some(({values})=>values[index]==null)).length;
      qa.push(tsv([definition,phase,observations.length,planned.length,complete.length,missingAt(0),missingAt(1)]));
    }
  }
  fs.writeFileSync(path.join(out,'qa-by-definition.tsv'),qa.join('\n')+'\n');
  const columns=['definition_id','broker_record_id','contract','giver_reference','display_type','section','release_flags','generator','template','order_count','source_evidence_receipts'];
  const samples=new Map();for(const r of receipts){if(!samples.has(r.definition))samples.set(r.definition,[]);samples.get(r.definition).push(r.sample);}
  fs.writeFileSync(path.join(out,'definitions.tsv'),'\ufeff'+[tsv(columns),...definitions.map(d=>tsv([d.id,d.brokerId,d.name,d.company,d.type,d.section,d.flags.join(',')||'clear',d.generator,d.template,d.orders.length,(samples.get(d.id)||[]).join(' ')]))].join('\n')+'\n');
  const fields=['sample','definition_id','timepoint','utc','route','visit_order_including_planner_origin','row','pickup','delivery','commodity','SCU','pickup_source','delivery_source','commodity_source','SCU_source','browser_verified'];
  const details=[tsv(fields)];
  for(const r of receipts)for(const phase of ['accepted','lastActive']){
    const v=r[phase];
    for(const [i,row] of (v.rows.length?v.rows:[{values:[null,null,null,null],sources:Array(4).fill('unknown')}]).entries()){
      details.push(tsv([r.sample,r.definition,phase,v.until,v.status,v.visits.join(' → '),i+1,...row.values,...row.sources,v.browserVerified]));
    }
  }
  fs.writeFileSync(path.join(out,'receipt-rows.tsv'),'\ufeff'+details.join('\n')+'\n');
  fs.writeFileSync(path.join(out,'public-definitions.tsv'),'\ufeff'+publicDefinitions(data));
  fs.writeFileSync(path.join(out,'evidence.json'),JSON.stringify(data)+'\n');
  const template=fs.readFileSync(new URL('./live-freight-report.html',import.meta.url),'utf8');
  fs.writeFileSync(path.join(out,'index.html'),template.replace('<!--AUDIT_DATA-->',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
}
