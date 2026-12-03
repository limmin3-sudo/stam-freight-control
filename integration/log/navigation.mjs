// Read-only observations; exact public class-to-profile references, never live XYZ.
import {SHIP_REFERENCES} from '../../data/log-vehicle-index.mjs';
import {identityScope} from './participation.mjs';
export {SHIP_REFERENCES} from '../../data/log-vehicle-index.mjs';
// Explicit community reference only; no code/name guessing or geometric proximity.
// Four factual station correspondences, not copied parser implementation.
const STATION_URL='https://github.com/tactilebiscuit4/StarCargoTracker/blob/main/src/locations.rs';
const STATIONS=Object.freeze({RR_ARC_LEO:'Baijini Point',RR_CRU_LEO:'Seraphim Station',RR_HUR_LEO:'Everus Harbor',RR_MIC_LEO:'Port Tressler'});
// The client's own inventory log names this Pyro gateway explicitly.
const PYRO_GATEWAY_INVENTORIES = Object.freeze({
  RR_JP_PyroStanton: 'Stanton Gateway',
  RR_JP_PyroNyx: 'Nyx Gateway',
});
const station = code => Object.hasOwn(STATIONS,code||'') ? {name:STATIONS[code],system:'stanton',source:STATION_URL,verification:'community-reference'} : null;
// Only locations corroborated in the LIVE 13220821 client and local log.
// Other inventory and route text may be player-defined. Do not expose it.
const inventoryNames = new Map([
  ['RR_P5_L2', 'Gaslight'], ['Stanton1_Lorville', 'Lorville'], ['Stanton4_NewBabbage', 'New Babbage'],
  ['RR_JP_PyroStanton', 'Stanton Gateway'], ['RR_JP_StantonPyro', 'Pyro Gateway'],
]);
const routeOrigins = new Map([
  ['허스턴', 'Hurston'], ['Hurston', 'Hurston'],
  ['스탠턴 게이트웨이', 'Stanton Gateway'], ['Stanton Gateway', 'Stanton Gateway'],
  ['가스라이트', 'Gaslight'], ['Gaslight', 'Gaslight'],
  ['파이로 게이트웨이', 'Pyro Gateway'], ['Pyro Gateway', 'Pyro Gateway'],
]);
const validStamp = at => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at||'') && Number.isFinite(Date.parse(at)) && new Date(at).toISOString()===at;
export const isNavigationEvent = e => e.type.startsWith('navigation-');

export function parseNavigationLine(line, source) {
  const selected=line.includes('<Player Selected Quantum Target - Local>');
  const arrived=line.includes('<Quantum Drive Arrived - Arrived at Final Destination>');
  const release=line.includes('<Vehicle Control Flow>') && line.includes('ClearDriver: Local client node');
  const inventory=line.includes('<RequestLocationInventory>');
  const inventoryChange=line.includes('<Update Inventory Location>');
  const route=line.includes('<Calculate Route>') && line.includes('[ItemNavigation][CL]');
  const session=line.includes("@session:");
  if(!selected&&!arrived&&!release&&!inventory&&!inventoryChange&&!session&&!route)return null;
  const at=line.match(/^<([^>]+)>/)?.[1],fail=()=>({diagnostic:'unrecognized-navigation-format'});
  if(!validStamp(at))return fail();
  const emit=(type,fields={})=>({event:{type:'navigation-'+type,at,source:{...source},...fields}});
  if(session)return /\[Trace\] @session:\s+'[^'\r\n]+'\s*$/.test(line)?emit('session'):fail();
  if(inventoryChange){
    const change=line.match(/is changing location\. Landing \[\d+\] -> \[\d+\]\. Location \[(\d+)\] -> \[(\d+)\]\. Pending \[0\]/);
    return change&&change[1]!=='0'&&change[1]!==change[2]?emit('inventory-change'):{};
  }
  if(route){
    const match=line.match(/\|CSCItemNavigation::CalculateRoute\|Projected Start Location is ([^|\r\n]{1,150}) for route to destination /);
    return match ? emit('route-origin', {placeName:routeOrigins.get(match[1]) ?? null}) : fail();
  }
  if(inventory){
    // The name in Player[...] is deliberately discarded, not matched as a numeric GEID.
    const m=line.match(/<RequestLocationInventory> Player\[[^\]\r\n]+\] requested inventory for Location\[([A-Za-z0-9_]{1,150})\]/);
    if (!m) return fail();
    const gateway = Object.hasOwn(PYRO_GATEWAY_INVENTORIES, m[1]) ? PYRO_GATEWAY_INVENTORIES[m[1]] : null;
    return emit('inventory', {location: station(m[1]), placeName:inventoryNames.get(m[1]) ?? gateway ?? station(m[1])?.name ?? null, ...(gateway ? {gateway} : {})});
  }
  if(release){
    const m=line.match(/releasing control token for '([A-Za-z][A-Za-z0-9_]{1,150})_(\d{1,20})' \[(\d{1,20})\]/);
    return m&&m[2]===m[3]?emit('release',{vehicleClass:m[1],entityId:m[2]}):fail();
  }
  const m=line.match(/\| (?:NOT AUTH|AUTH) \| ([A-Za-z][A-Za-z0-9_]{1,150})_(\d{1,20})\[(\d{1,20})\]\|CSCItemNavigation::(OnPlayerSelectedQuantumTarget|OnQuantumDriveArrived)\|/);
  if(!m||m[2]!==m[3])return fail();
  if(selected&&m[4]==='OnPlayerSelectedQuantumTarget'){
    const target=line.match(/\|Player has selected point (.{1,300}) as their destination, routing locally /)?.[1];
    if(!target)return fail();
    // Do not retain beacon names, paths, UUIDs or unknown runtime targets.
    return emit('target',{vehicleClass:m[1],entityId:m[2],destination:station(target.startsWith('LOC_')?target.slice(4):null)});
  }
  return arrived&&m[4]==='OnQuantumDriveArrived'&&line.includes('|Quantum Drive has arrived at final destination ')?emit('arrived',{vehicleClass:m[1],entityId:m[2]}):fail();
}

// A gateway's local XYZ can be identical to another gateway's. Corroborate
// a completed freight objective with inventory observations in its log scope.
const logScope = source => JSON.stringify([identityScope(source), source?.file ?? null]);
export function gatewayObjectiveLocator(navigation) {
  const scopes = new Map();
  for (const event of navigation) {
    if (event.type !== 'navigation-inventory' && event.type !== 'navigation-session') continue;
    const scope = logScope(event.source);
    if (!scopes.has(scope)) scopes.set(scope, []);
    scopes.get(scope).push(event);
  }
  for (const rows of scopes.values()) rows.sort((a, b) => a.at.localeCompare(b.at));

  return completion => {
    const rows = scopes.get(logScope(completion.source)) || [];
    const at = Date.parse(completion.at);
    let start = 0, end = rows.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (rows[middle].at < completion.at) start = middle + 1;
      else end = middle;
    }
    const latest = rows[start - 1];
    if (!latest?.gateway || at - Date.parse(latest.at) > 15_000) return null;
    let corroborated = false;
    for (let i = start - 2; i >= 0 && at - Date.parse(rows[i].at) <= 30_000; i--) {
      const event = rows[i];
      if (event.type === 'navigation-session') break;
      if (event.gateway !== latest.gateway) return null;
      if (event.at !== latest.at) corroborated = true;
    }
    // A terminal refresh just after handing over cargo can confirm the
    // inventory request made just before the completion notification.
    const refresh = rows[start];
    if (!corroborated && refresh?.gateway === latest.gateway && Date.parse(refresh.at) - at <= 15_000) {
      corroborated = true;
    }
    return corroborated ? latest.gateway : null;
  };
}

export function navigationSnapshot(records) {
  const groups=new Map();
  for(const e of records){const key=JSON.stringify([e.source?.input??null,e.source?.generation??0]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(e);}
  const scopes=[];
  for(const rows of groups.values()){
    rows.sort((a,b)=>a.at.localeCompare(b.at)||(a.source?.line||0)-(b.source?.line||0));
    const targetsByTime=new Map();
    for(const row of rows)if(row.type==='navigation-target'){if(!targetsByTime.has(row.at))targetsByTime.set(row.at,new Set());targetsByTime.get(row.at).add(row.vehicleClass+':'+row.entityId);}
    let ship=null,target=null,inventory=null,sessionAt=null,ambiguous=false,lastPlace=null;
    for(let i=0;i<rows.length;i++){
      const e=rows[i];
      if(e.type==='navigation-session'||e.type==='local-character-observed'||e.type==='game-build-observed'){
        ship=target=inventory=lastPlace=null;ambiguous=false;sessionAt=e.at;continue;
      }
      if(e.type==='navigation-target'){
        // Ambiguous simultaneous different vehicles cannot choose an arbitrary winner.
        ambiguous=targetsByTime.get(e.at).size>1;
        ship=ambiguous?null:e;target=ambiguous?null:{...e,phase:'selected'};
      }else if(e.type==='navigation-release'){
        if(ship?.entityId===e.entityId&&ship.vehicleClass===e.vehicleClass){ship=null;target=null;}
      }else if(e.type==='navigation-arrived'){
        if(target?.entityId===e.entityId&&target.vehicleClass===e.vehicleClass){target={...target,phase:'arrived',arrivalAt:e.at};}
      }else if(e.type==='navigation-inventory')inventory=e;
      if(e.type==='navigation-inventory'||e.type==='navigation-route-origin'){
        lastPlace=e.placeName ? {name:e.placeName,kind:e.type==='navigation-inventory'?'inventory':'projected-origin',
          at:e.at,line:e.source?.line??null} : null;
      }else if(e.type==='navigation-inventory-change'&&lastPlace){
        lastPlace={...lastPlace,changedAt:e.at};
      }
    }
    const last=rows.at(-1),ref=ship&&Object.hasOwn(SHIP_REFERENCES,ship.vehicleClass)?SHIP_REFERENCES[ship.vehicleClass]:null;
    scopes.push({input:last.source?.input??null,generation:last.source?.generation??0,sessionAt,lastObservedAt:last.at,
      ship:ship?{...(ref||{id:null,name:null,source:null}),at:ship.at,verification:'local-navigation-candidate'}:null,
      target:target?{location:target.destination,at:target.at,phase:target.phase,arrivalAt:target.arrivalAt??null}:null,
      inventory:inventory?{location:inventory.location,at:inventory.at,verification:'inventory-request-only',actor:'unverified'}:null,
      lastPlace,ambiguous,currentPositionVerified:false});
  }
  return {scopes,currentPositionVerified:false};
}

// Freshness is an offer policy, not a guarantee of current piloting or location.
export function liveNavigationCandidate(navigation,status,now=Date.now()){
  if(status?.phase!=='watching')return null;
  const scope=navigation?.scopes?.find(s=>s.input==='live-log'&&s.generation===status.generation);
  if(!scope)return null;
  const recent=at=>{const age=now-Date.parse(at);return Number.isFinite(age)&&age>=0&&age<=120_000;};
  return {...scope,ship:scope.ship&&recent(scope.ship.at)?scope.ship:null,
    inventory:scope.inventory&&recent(scope.inventory.at)?scope.inventory:null,
    target:scope.target&&Date.parse(scope.target.at)<=now&&recent(scope.target.arrivalAt||scope.target.at)?scope.target:null};
}
