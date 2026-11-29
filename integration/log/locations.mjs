// Public world coordinates -> parent-relative coordinates. This is a coordinate
// match, not a runtime zone-ID registry, shipment allocation or ship position.
import {MISSION_LOCATION_ALIASES} from '../../mission-location-aliases.mjs';
export const LOCATION_SOURCE = 'https://api.star-citizen.wiki/api/locations/positions';
export const POSITION_EPSILON_METERS = 0.01;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const vector = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const identity = p => `${p.system}:${p.id}`;
const cell = p => p.map(n => Math.floor(n / POSITION_EPSILON_METERS));
const near = (a, b) => Math.hypot(...a.map((n, i) => n - b[i])) <= POSITION_EPSILON_METERS;

export function locationIndex(data) {
  if (data?.schemaVersion !== 1 || data.source !== LOCATION_SOURCE || data.units !== 'meters' ||
      !(data.version === null || /^\d+\.\d+\.\d+-LIVE\.\d+$/i.test(data.version || '')) || !Number.isFinite(Date.parse(data.retrievedAt)) ||
      !/^[a-f\d]{64}$/.test(data.sourceSha256 || '') || !Array.isArray(data.locations) ||
      data.locations.length > 100_000) throw new Error('invalid-location-catalog');
  const byId = new Map(), buckets = new Map();
  for (const p of data.locations) {
    if (!p || !(p.id === null || uuid.test(p.id || '')) || !(p.parentId === null || uuid.test(p.parentId || '')) ||
        !['name', 'system', 'type'].every(k => typeof p[k] === 'string' && p[k].length > 0) ||
        !vector(p.position)) throw new Error('invalid-location-entry');
    if (p.id === null) continue;
    const key = identity(p);
    if (!byId.has(key)) byId.set(key, []);
    byId.get(key).push(p);
  }
  let indexed = 0;
  function addFrame(p,parent,basis){
    const position=p.position.map((v,i)=>v-parent.position[i]);
    const length=Math.hypot(...position);
    if(length<=POSITION_EPSILON_METERS || basis&&length>100_000_000)return;
    const key=cell(position).join(',');
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push({id:p.id,name:p.name,system:p.system,parentId:parent.id,parentName:parent.name,position,
      multipleInstances:p.id===null||byId.get(identity(p)).length!==1,...(basis?{basis}:{})});
    indexed++;
  }
  // Orbital freight markers use the local Lagrange frame. The position catalogue
  // can list the same station under its star. Compare the full 3D vector at the
  // same centimetre tolerance as surface markers, including in multi-system logs.
  const frames=data.locations.filter(p=>p.id&&p.type==='Asteroid'&&/ L[1-5]$/i.test(p.name)&&byId.get(identity(p))?.length===1);
  const pyroGatewayFrames = new Map([
    ['Nyx Gateway', 'Pyro - Nyx Jump Point'],
    ['Stanton Gateway', 'Pyro-Stanton Jump Point'],
  ]);
  for(const p of data.locations){
    const parents=byId.get(`${p.system}:${p.parentId}`);
    if(parents?.length===1&&['Moon','Planet'].includes(parents[0].type))addFrame(p,parents[0]);
    if(!p.id||!p.type.startsWith('Manmade'))continue;
    for(const frame of frames)if(frame.system===p.system)addFrame(p,frame,'lagrange-relative');
    const gatewayFrame = p.system === 'pyro' && pyroGatewayFrames.get(p.name);
    if (gatewayFrame) {
      const matches = data.locations.filter(f => f.system === p.system && f.type === 'Anomaly' && f.name === gatewayFrame);
      if (matches.length === 1) addFrame(p, matches[0], 'jump-point-relative');
    }
  }
  function match(position,{gameBuild=null}={}) {
    if (!vector(position)) return {status: 'invalid', candidates: []};
    const base = cell(position), matches = [];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const key = [base[0] + x, base[1] + y, base[2] + z].join(',');
      for (const p of buckets.get(key) || []) if (near(position, p.position)) matches.push({
        ...p, residualMeters: Math.hypot(...position.map((n, i) => n - p.position[i])),
      });
    }
    if(!matches.length&&gameBuild?.status==='known')for(const alias of MISSION_LOCATION_ALIASES){
      if(alias.build!==gameBuild.value||!near(position,alias.position))continue;
      const targets=byId.get(`${alias.system}:${alias.targetId}`),target=targets?.length===1?targets[0]:null;
      if(!target||target.parentId!==alias.parentId)continue;
      matches.push({id:target.id,name:target.name,system:target.system,parentId:target.parentId,parentName:byId.get(`${target.system}:${target.parentId}`)?.[0]?.name,position:[...alias.position],multipleInstances:false,residualMeters:Math.hypot(...position.map((n,i)=>n-alias.position[i])),basis:'confirmed-mission-terminal',terminalName:alias.name});
    }
    matches.sort((a, b) => identity(a).localeCompare(identity(b)));
    return {status: matches.length === 1 && !matches[0].multipleInstances ? 'coordinate-match'
      : matches.length ? 'ambiguous' : 'unmatched', candidates: matches};
  }
  const uniqueIds=new Map();for(const values of byId.values())for(const p of values){if(!uniqueIds.has(p.id))uniqueIds.set(p.id,[]);uniqueIds.get(p.id).push(p);}
  return {match, get(id){const values=uniqueIds.get(id);return values?.length===1?{...values[0],position:[...values[0].position]}:null;}, indexed, metadata: {source: data.source, retrievedAt: data.retrievedAt,
    version: null, sourceSha256: data.sourceSha256, toleranceMeters: POSITION_EPSILON_METERS}};
}

export function contractLocations(contract, index) {
  if (!index) return {status: 'catalog-unavailable', objectives: []};
  const groups = new Map();
  for (const m of contract.markerObservations) {
    if (m.missionId !== contract.missionId) continue;
    if (!groups.has(m.objectiveId)) groups.set(m.objectiveId, []);
    groups.get(m.objectiveId).push(m);
  }
  const objectives = [...groups].map(([objectiveId, markers]) => {
    const first = markers[0];
    const conflict = contract.definitionObservations.length !== 1 || markers.some(m =>
      m.definitionId !== contract.definitionId || m.role !== first.role || !vector(m.position) ||
      !vector(first.position) || !near(m.position, first.position));
    const result = conflict ? {status: 'marker-conflict', candidates: []} : index.match(first.position,{gameBuild:contract.gameBuild});
    const quantities = contract.quantityObservations.filter(q => q.missionId === contract.missionId && q.objectiveId === objectiveId);
    return {objectiveId, role: first.role, ...result,
      observations: markers.map(m => ({at: m.at, source: m.source})),
      // Exact objective IDs only: never propagate one marker to neighbouring
      // suffixes, similarly named commodities or another instance of the type.
      quantities, quantityConflict: new Set(quantities.map(q => q.total)).size > 1};
  });
  return {status: 'compared', metadata: index.metadata, objectives};
}
