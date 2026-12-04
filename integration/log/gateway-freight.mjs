// Build an objective-to-gateway binding from a named inventory request, its
// numbered warehouse query, a local cargo lift operation, and a solo objective
// completion. Matching markers in one PU world can reuse that binding.
import {identityScope} from './participation.mjs';
import distinctStops from '../../data/live-distinct-stops.json' with {type:'json'};

const scopeOf = e => JSON.stringify([identityScope(e.source), e.source?.file ?? null]);
const order = (a, b) => a.at.localeCompare(b.at) || (a.source.line || 0) - (b.source.line || 0);
const elapsed = (later, earlier) => Date.parse(later.at) - Date.parse(earlier.at);

export function parseFreightContext(line, source) {
  let type, warehouse, platform;
  if (line.includes('<Join PU>')) {
    if (!/<Join PU> .*\bshard\[[^\]\r\n]+\]/.test(line)) return null;
    type = 'freight-context-world-join';
  } else if (line.includes('<Query Inventory> Request[')) {
    warehouse = line.match(/<Query Inventory> Request\[\d+\] Inventory\[\d+:Location:([1-9]\d{0,9})\]/)?.[1];
    if (!warehouse) return null;
    type = 'freight-context-warehouse-query';
  } else if (line.includes('<CEntityComponentFreightElevatorUIProvider::FillUnstowRequest>')) {
    warehouse = line.match(/Processed bindings into transfer request - Entities: \d+, Location: ([1-9]\d{0,9}) - RequestId: \d+, ItemBank: \d+/)?.[1];
    if (!warehouse) return null;
    type = 'freight-context-unstow';
  } else if (line.includes('<CSCLoadingPlatformManager::OnLoadingPlatformStateChanged>')) {
    const state = line.match(/Loading Platform Manager \[(LoadingPlatformManager_FreightElevator_[\w]{1,128})\] Platform state changed to (LoweringPlatform|ClosedIdle)\b/);
    if (!state) return null;
    platform = state[1];
    type = state[2] === 'LoweringPlatform' ? 'freight-context-lowering' : 'freight-context-closed';
  } else return null;
  const at = line.match(/^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)> \[Notice\]/)?.[1];
  if (!at || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) return null;
  return {event: {type, at, source: {...source}, ...(warehouse ? {warehouse} : {}), ...(platform ? {platform} : {})}};
}

function fileIndex(events) {
  const scopes = new Map();
  for (const event of events) {
    const key = scopeOf(event);
    if (!scopes.has(key)) scopes.set(key, []);
    scopes.get(key).push(event);
  }
  for (const rows of scopes.values()) rows.sort(order);
  return scopes;
}

function latestIndex(rows, observation) {
  let start = 0, end = rows.length;
  while (start < end) {
    const mid = Math.floor((start + end) / 2);
    if (order(rows[mid], observation) <= 0) start = mid + 1;
    else end = mid;
  }
  return start - 1;
}

function pickupWarehouse(rows, completion) {
  let transfer, query;
  for (let i = latestIndex(rows, completion); i >= 0; i--) {
    const event = rows[i];
    if (elapsed(completion, event) > 30_000) break;
    switch (event.type) {
      case 'freight-context-unstow':
        // Another request or travel between the lift and completion breaks the chain.
        if (transfer || elapsed(completion, event) > 10_000) return null;
        transfer = event;
        break;
      case 'freight-context-warehouse-query':
        if (!transfer || query || event.warehouse !== transfer.warehouse) return null;
        query = event;
        break;
      case 'navigation-inventory':
        // These are successive original Game.log lines, before dropping unrelated
        // records. Separate calls at the same timestamp do not establish a pair.
        if (!namedWarehouse(event, query)) return null;
        return {name:event.gateway, inventory:event.source, query:query.source, transfer:transfer.source};
      case 'freight-context-lowering':
      case 'freight-context-closed':
        break;
      default:
        return null;
    }
  }
  return null;
}

function namedWarehouse(inventory, query) {
  return inventory?.type === 'navigation-inventory' && inventory.gateway &&
    query?.type === 'freight-context-warehouse-query' && Number.isSafeInteger(inventory.source.line) &&
    query.source.line === inventory.source.line + 1 && elapsed(query, inventory) <= 1000;
}

function dropoffWarehouse(rows, completion) {
  const k = latestIndex(rows, completion);
  // The player lowers the cargo lift, it closes, and the solo delivery completes.
  // Both sides of the operation must query the same numbered, named warehouse.
  const query = rows[k - 2], before = rows[k - 3], lower = rows[k - 1], closed = rows[k];
  const refresh = rows[k + 1], refreshed = rows[k + 2];
  if (!namedWarehouse(before, query) || !namedWarehouse(refresh, refreshed) ||
      before.gateway !== refresh.gateway || query.warehouse !== refreshed.warehouse ||
      lower?.type !== 'freight-context-lowering' || closed?.type !== 'freight-context-closed' ||
      lower.platform !== closed.platform || elapsed(completion, before) > 30_000 ||
      elapsed(completion, closed) > 2_000 || elapsed(refreshed, completion) > 15_000) return null;
  return {name:before.gateway, inventory:before.source, query:query.source, transfer:closed.source, refresh:refreshed.source};
}

function gatewayMarker(marker, contract, locations) {
  const match = locations.match(marker.position, {gameBuild: contract.gameBuild});
  return match?.status === 'ambiguous' && match.candidates.length === 2 &&
    match.candidates.every(p => p.basis === 'jump-point-relative' && !p.multipleInstances && p.system === 'pyro') &&
    new Set(match.candidates.map(p => p.name)).size === 2 &&
    match.candidates.every(p => p.name === 'Nyx Gateway' || p.name === 'Stanton Gateway');
}

function applyExcludedPairs(contracts, bindings, sessionOf, hostKey, locations) {
  const inferred = [];
  for (const c of contracts) {
    if (c.gameBuild?.status !== 'known' || c.gameBuild.value !== distinctStops.build) continue;
    const profile = distinctStops.profiles[distinctStops.definitions[c.definitionId]];
    if (!profile) continue;
    const [token, ...pairs] = profile.split(' ');
    const groups = Map.groupBy(c.markerObservations, m => m.objectiveId);
    const nodes = new Map();
    for (const [id, markers] of groups) {
      if (!markers.every(m => gatewayMarker(m, c, locations))) continue;
      const session = sessionOf(markers[0]);
      const keys = new Set(markers.map(m => hostKey(sessionOf(m), m)));
      if (keys.size === 1 && !keys.has(null)) nodes.set(id, {session, key:[...keys][0]});
    }
    for (const pair of pairs) {
      const [role, i, j] = pair.split('/');
      const ids = [i,j].map(slot => role + '_' + token + '_' + slot);
      const [a,b] = ids.map(id => nodes.get(id));
      if (!a || !b || a.session !== b.session || a.key === b.key) continue;
      for (const [from,to] of [[a,b],[b,a]]) {
        const anchor = bindings.get(from.key);
        if (anchor?.size !== 1) continue;
        const [[name,proof]] = anchor;
        const other = name === 'Nyx Gateway' ? 'Stanton Gateway' : 'Nyx Gateway';
        inferred.push([from.key, to.key, other, {...proof, excludedBy:{definition:c.definitionId, token, pair}}]);
      }
    }
  }
  // Resolve all pairs against positive warehouse observations before applying
  // them, so neither iteration order nor chains of unobserved hosts assign sites.
  const inconsistent=new Set();
  for (const [source,key,name] of inferred) {
    const direct=bindings.get(key);
    if (direct && (direct.size!==1 || !direct.has(name))) {
      inconsistent.add(source);
      inconsistent.add(key);
    }
  }
  for (const key of inconsistent) bindings.delete(key);
  for (const [source,key,name,proof] of inferred) {
    if (inconsistent.has(source)||inconsistent.has(key)) continue;
    if (!bindings.has(key)) bindings.set(key, new Map());
    if (!bindings.get(key).has(name)) bindings.get(key).set(name, proof);
  }
}

export function applyGatewayFreight(contracts, navigation, context, locations) {
  if (!context.length || !locations) return;
  const boundaries = fileIndex([...context.filter(e => e.type === 'freight-context-world-join'),
    ...navigation.filter(e => e.type === 'navigation-session')]);
  const history = fileIndex([...context, ...navigation.filter(e =>
    ['navigation-inventory', 'navigation-session', 'navigation-target', 'navigation-arrived'].includes(e.type))]);
  const sessionOf = event => {
    const scope = scopeOf(event), rows = boundaries.get(scope) || [];
    const join = rows[latestIndex(rows, event)];
    // Require an actual PU world join before reusing a zone host across contracts.
    return join?.type === 'freight-context-world-join' ? JSON.stringify([scope, join.at, join.source.line]) : null;
  };
  const hostKey = (session, marker) => session && /^[1-9]\d{0,19}$/.test(marker.zoneHostId)
    ? JSON.stringify([session, marker.zoneHostId, marker.position]) : null;
  const bindings = new Map();
  const eligible = contracts.filter(c => c.acceptanceObservations.some(e => e.actor === 'local-hud') &&
    !c.conflicts.length && !c.participation.shared && !c.participation.otherParticipantEvents &&
    !c.participation.unknownActorEvents && !c.participation.reentryObserved);
  for (const c of eligible) {
    const seen = new Set();
    for (const completion of c.objectiveStateObservations) {
      const id = completion.objectiveId;
      if (!/^(pickup|dropoff)_/.test(id) || completion.state !== 'MISSION_OBJECTIVE_STATE_COMPLETED' ||
          completion.at < c.acceptedAt || seen.has(id)) continue;
      if ([...c.endingObservations,...c.terminalObservations,...c.partyObservations.filter(e => e.type === 'participant-left')]
        .some(e => order(e,completion) <= 0)) continue;
      seen.add(id); // Repeated state after tracking/reconnecting is not a second pickup.
      const session = sessionOf(completion);
      if (!session) continue;
      const rows = history.get(scopeOf(completion)) || [];
      const warehouse = id.startsWith('pickup_') ? pickupWarehouse(rows, completion) : dropoffWarehouse(rows, completion);
      if (!warehouse) continue;
      const markers = c.markerObservations.filter(m => m.objectiveId === id &&
        order(m, completion) <= 0 && sessionOf(m) === session);
      if (!markers.length || !markers.every(m => gatewayMarker(m, c, locations))) continue;
      const keys = new Set(markers.map(m => hostKey(session, m)));
      if (keys.size !== 1 || keys.has(null)) continue;
      const key = [...keys][0];
      if (!bindings.has(key)) bindings.set(key, new Map());
      const byName = bindings.get(key);
      const proof = {at:completion.at, source:completion.source, inventory:warehouse.inventory,
        query:warehouse.query, transfer:warehouse.transfer, ...(warehouse.refresh ? {refresh:warehouse.refresh} : {})};
      if (!byName.get(warehouse.name) || order(proof, byName.get(warehouse.name)) < 0) byName.set(warehouse.name, proof);
      for (const prior of c.gatewayObjectives || []) {
        if (prior.objectiveId === id && !byName.has(prior.name)) byName.set(prior.name, null);
      }
    }
  }
  if (!bindings.size) return;
  applyExcludedPairs(eligible, bindings, sessionOf, hostKey, locations);
  for (const c of eligible) {
    const objectives = Map.groupBy(c.markerObservations, m => m.objectiveId);
    for (const [objectiveId, markers] of objectives) {
      // A host may change across reconnects. A label needs a consistent match
      // across this objective's recorded host/frame observations.
      const values = markers.map(m => bindings.get(hostKey(sessionOf(m), m)));
      if (!values.every(v => v?.size === 1)) continue;
      const names = new Set(values.map(v => [...v.keys()][0]));
      if (names.size !== 1) continue;
      const name = [...names][0];
      const confirmation=values[0].get(name);
      const location={objectiveId, name,
        basis:confirmation.excludedBy?'freight-warehouse-and-excluded-stop':'freight-warehouse-and-zone-host', confirmation};
      const prior=c.gatewayObjectives?.find(x => x.objectiveId === objectiveId && x.name === name);
      if (prior) Object.assign(prior,location);
      else (c.gatewayObjectives ??= []).push(location);
    }
  }
}
