import {cargoGoals,mergeCargoGoals,objectiveLabelResolver} from './log/cargo-goals.mjs';
import {applyContractInfo} from '../contract-info.mjs';
import {definitionDraft,expectedFreightStopGroups} from '../mission-catalog.mjs';
import {deliveryGroups,actualQuantity} from '../delivery-totals.mjs';
import {cardReady,upperBoundDraft,upperBoundReady,withDeliveryTotal} from './inbox-quantities.mjs';
export {cardReady,upperBoundDraft,upperBoundReady,cardCertainty,withDeliveryTotal,withObservedDeliveryTotals} from './inbox-quantities.mjs';
import {deliveryNotice,objectivePlaceLookup} from '../objective-text.mjs';
import distinctStops from '../data/live-distinct-stops.json' with {type:'json'};
import liveFreight from '../data/live-freight-types.json' with {type:'json'};
const dedicatedFreight = new Set(liveFreight.ids);
// The inbox projects evidence into editable drafts. Receiving never changes planner missions.
const key=s=>String(s||'').normalize('NFKC').trim().toLowerCase();
const text=s=>String(s||'').slice(0,240);
const idPattern=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
function freightSource(contract,markers){
 if(contract.gameBuild?.status==='known' && String(contract.gameBuild.value)===liveFreight.build &&
    dedicatedFreight.has(contract.definitionId?.toLowerCase()))return 'definition';
 if(markers.some(m=>m.hauling))return 'objectives';
 const deliveries=new Set(markers.filter(m=>m.role==='dropoff'&&m.objectiveId).map(m=>m.objectiveId.toLowerCase()));
 for(const marker of markers){
  const order=marker.role==='pickup'&&/^pickup_([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}_\d+)$/i.exec(marker.objectiveId);
  if(order&&deliveries.has('dropoff_'+order[1].toLowerCase()))return 'objectives';
 }
}
export function inboxCards(snapshot,places=[],index=null,catalog=null,missionDb=null,wikiFor=null){
 if(snapshot?.identity?.mixedPlayers)return {blocked:true,cards:[]};
 const all=[...(snapshot?.contracts||[]),...(snapshot?.pendingContracts||[])],unique=new Map();
 const placeId=point=>{const found=places.filter(p=>p.id===point?.id||(p.uuid===point?.id&&p.system===point?.system));return found.length===1?found[0].id:'';};
 const byName=objectivePlaceLookup(places);
 for(const c of all){
  if(!idPattern.test(c.missionId||'')||unique.has(c.missionId)||!(c.acceptanceObservations?.some(e=>e.actor!=='other')||c.participation?.selfJoinObserved))continue;
  const observedMarkers = [...(c.markerObservations || []), ...(c.routeMarkerObservations || [])];
  const gatewayEvidence = c.gatewayObjectives || c.gatewayPickups || [];
  const markerMatches = observedMarkers.map(marker => {
   const {role, objectiveId} = marker;
   const match = index?.match(marker.position, {gameBuild: c.gameBuild});
   const candidates = match?.candidates || [];
   let point = match?.status === 'coordinate-match' && candidates.length === 1 ? candidates[0] : null;
   const gateway = candidates.length > 1 && candidates.every(p => p.basis === 'jump-point-relative' && !p.multipleInstances);
   if (gateway) {
    const corroborated = new Set(gatewayEvidence.filter(p => p.objectiveId === objectiveId).map(p => p.name));
    const matching = candidates.filter(p => corroborated.has(p.name));
    if (corroborated.size === 1 && matching.length === 1) point = matching[0];
   }
   return {role, objectiveId, point, pointId: point ? placeId(point) : '',
     zoneHost:/^[1-9]\d*$/.test(marker.zoneHostId)?marker.zoneHostId:null,
     scope:marker.source?.input||marker.source?.file
       ?JSON.stringify([marker.source.input,marker.source.generation,marker.source.file]):null,
     labelCandidates:candidates.length>1&&candidates.every(p=>!p.multipleInstances)?candidates.map(placeId):[],
     candidateIds: gateway ? candidates.map(placeId).sort() : []};
  });
  const markerPlaces = markerMatches.filter(m => m.point);
  const markers = markerPlaces.map(({role,objectiveId,pointId}) => ({role,objectiveId,pointId}));
  const namedGoals=cargoGoals([...(c.objectiveNotices||[]),...(c.quantityObservations||[]).filter(q=>q.unit==='SCU'&&q.objectiveId?.startsWith('pickup_'))]);
  const quantities = new Map();
  for (const q of c.quantityObservations || []) {
   if (!quantities.has(q.objectiveId)) quantities.set(q.objectiveId, []);
   quantities.get(q.objectiveId).push({observation:q, notice:deliveryNotice(q.notification)});
  }
  const labels = namedGoals.flatMap(group => ['pickup','dropoff'].flatMap(role =>
   [...group[role]].map(label => ({objectiveId:role+'_'+group.suffix,label}))));
  for (const [objectiveId, entries] of quantities) {
   for (const {observation, notice} of entries) {
    if (notice?.scu === observation.total) labels.push({objectiveId,label:notice.dropoffText});
   }
  }
  const resolveLabel = objectiveLabelResolver(byName, labels, markerMatches);
  const pickupIds=[...new Set(markerPlaces.filter(m=>m.role==='pickup').map(m=>placeId(m.point)).filter(Boolean))];
  const useOriginal=catalog?.sourceName==='Wiki'&&c.originalManifest?.status==='resolved-original-manifest';
  let rows=[],quantityHints=[];
  if(useOriginal)rows=c.originalManifest.shipments.map(s=>({commodity:text(s.commodity),scu:s.scu,pickupId:placeId({id:s.pickupId,system:c.originalManifest.pickup.system}),dropoffId:placeId({id:s.dropoffId,system:c.originalManifest.deliveries.find(d=>d.id===s.dropoffId)?.system}),boxes:s.boxes.map(b=>({...b}))}));
  else{
   for(const [objectiveId, group] of quantities){
    if(new Set(group.map(({observation})=>observation.total)).size!==1)continue;
    const q=group[0].observation;
    const notices=group.map(entry=>entry.notice).filter(n=>n&&n.scu===q.total);
    if(new Set(notices.map(n=>key(n.commodity))).size!==1)continue;
    const namedStops=new Set(notices.map(n=>resolveLabel(objectiveId,n.dropoffText)).filter(Boolean));
    const notice=notices.find(n=>resolveLabel(objectiveId,n.dropoffText))||notices[0];
    if(!notice||notice.scu!==q.total||q.total<=0||q.total>10000)continue;
    const named=resolveLabel(objectiveId,notice.dropoffText),marked=[...new Set(markers.filter(m=>m.role==='dropoff'&&m.objectiveId===objectiveId).map(m=>m.pointId).filter(Boolean))],conflict=namedStops.size>1||marked.length>1||!!(named&&marked.length===1&&named!==marked[0]);
    rows.push({commodity:text(notice.commodity),scu:q.total,pickupId:pickupIds.length===1?pickupIds[0]:'',dropoffId:conflict?'':named||marked[0]||'',_dropoffText:text(notice.dropoffText),boxes:[],_objectiveId:q.objectiveId,...(conflict?{_locationConflict:true}:{})});
   }
  }
  // The HUD and spatial marker can reveal different ends of the same order.
  // Bind a named site only to its explicit role and objective in this instance.
  for(const group of namedGoals)for(const role of ['pickup','dropoff']){
   const ids=new Set([...group[role]].map(label=>resolveLabel(role+'_'+group.suffix,label)).filter(Boolean));
   if(ids.size===1)markers.push({role,objectiveId:role+'_'+group.suffix,pointId:[...ids][0]});
  }
  for(const r of rows)if(!r._locationConflict&&r.dropoffId&&r._objectiveId?.startsWith('dropoff_'))
   markers.push({role:'dropoff',objectiveId:r._objectiveId,pointId:r.dropoffId});
  const reference=definitionDraft(c,places,catalog,missionDb,{wiki:wikiFor?.(c),markers,pickups:pickupIds,dropoffs:[...new Set(markerPlaces.filter(m=>m.role==='dropoff').map(m=>placeId(m.point)).filter(Boolean))]});
  if(!useOriginal&&reference?.rows.some(r=>r._parcelContents)){
   const parcelOrders=new Set();
   for(const parcel of reference.rows.filter(r=>r._parcelContents)){
    parcelOrders.add(parcel._objectiveId);
    const suffix=parcel._objectiveId.slice('dropoff_'.length);
    const names=new Set([...namedGoals.filter(g=>g.suffix===suffix).map(g=>key(g.commodity)),
     ...rows.filter(r=>r._objectiveId===parcel._objectiveId).map(r=>key(r.commodity))]);
    const confirmed=parcel._parcelContents.candidates?.filter(name=>names.has(key(name)));
    if(!parcel.commodity&&names.size===1&&confirmed?.length===1){
     parcel.commodity=confirmed[0];parcel._parcelContents.resource=confirmed[0];
    }
   }
   // A parcel is counted in items. Never turn a HUD freight counter for its
   // objective into another cargo row or replace its per-item contents.
   rows=rows.filter(row=>!parcelOrders.has(row._objectiveId));
  }
  // A single delivery counter can cover several fixed catalogue orders even
  // when all orders use one location pool. Keep their quantities exactly once.
  if(reference&&!useOriginal&&!reference.multipleDropoffs&&!reference.multiplePickups){
   const observed=rows;
   rows=observed.filter(row=>{
    const destination=row.dropoffId||reference.dropoffId;
    if(!destination||row._locationConflict||observed.filter(r=>key(r.commodity)===key(row.commodity)).length!==1)return true;
    const orders=reference.rows.filter(r=>key(r.commodity)===key(row.commodity));
    return !(orders.length>1&&orders.every(r=>r.dropoffId===destination&&actualQuantity(r))&&
     orders.reduce((sum,r)=>sum+Number(r.scu),0)===row.scu);
   });
  }
  if(reference?.multiplePickups&&!reference.multipleDropoffs&&!useOriginal){
   const matchesOrder=(row,base)=>key(row.commodity)===key(base.commodity)&&
    (base._catalog?.objectives||[]).some(id=>row._objectiveId===`dropoff_${id}_${base._catalog.orderIndex}`);
   // A single delivery counter can aggregate several pickup orders. Show that
   // evidence, but never assign the whole amount to just the first pickup.
   rows=rows.filter(row=>{
    const siblings=reference.rows.filter(b=>key(b.commodity)===key(row.commodity));
    if(siblings.length<2||siblings.every(b=>rows.some(r=>matchesOrder(r,b))))return true;
    // A contradictory or unbound order cannot qualify a shared goal total.
    const bound=siblings.some(b=>matchesOrder(row,b))&&!row._locationConflict;
    quantityHints.push({commodity:row.commodity,scu:row.scu,dropoffId:bound?(row.dropoffId||reference.dropoffId):'',dropoffText:row._dropoffText});
    return false;
   });
  }
  if(reference){if(!rows.length)rows=reference.rows;else if(!useOriginal){
   const observed=rows,used=new Set();rows=reference.rows.map(base=>{const available=observed.map((row,i)=>({row,i})).filter(({i})=>!used.has(i)),exact=available.filter(({row})=>(base._catalog?.objectives||[]).some(id=>row._objectiveId===`dropoff_${id}_${base._catalog.orderIndex}`)),matches=exact.length?exact:available.filter(({row})=>key(row.commodity)===key(base.commodity)&&(!base.dropoffId||row.dropoffId===base.dropoffId));if(matches.length!==1)return base;const {row,i}=matches[0];used.add(i);return {...base,...row,commodity:base.commodity,pickupId:reference.multiplePickups?base.pickupId:row.pickupId||base.pickupId,dropoffId:row._locationConflict?'':row.dropoffId||base.dropoffId};});for(const [i,row] of observed.entries())if(!used.has(i))rows.push({...row,pickupId:reference.multiplePickups?'':row.pickupId||reference.pickupId,dropoffId:row.dropoffId||reference.dropoffId});
  }}
  if(!useOriginal)mergeCargoGoals(rows,namedGoals,resolveLabel,markers);
  // A route can be known before the game assigns each cargo row to a stop.
  // Retain actual marker roles independently of the freight manifest.
  const routeStops={pickup:new Set(),dropoff:new Set()};
  const byObjective=new Map();
  for(const m of markers){
   if(!m.pointId||!['pickup','dropoff'].includes(m.role))continue;
   if(!byObjective.has(m.objectiveId))byObjective.set(m.objectiveId,new Set());
   byObjective.get(m.objectiveId).add(m.pointId);
   routeStops[m.role].add(m.pointId);
  }
  for(const role of ['pickup','dropoff'])for(const id of reference?.catalogStops?.[role]||[])routeStops[role].add(id);
  for(const r of rows)for(const role of ['pickup','dropoff'])if(r[role+'Id'])routeStops[role].add(r[role+'Id']);
  // Two different required stops drawn from the same two gateways determine
  // the itinerary even when the order-to-gateway allocation remains unknown.
  const covered=new Set();
  const profile=c.gameBuild?.status==='known'&&c.gameBuild.value===distinctStops.build
    ?distinctStops.profiles[distinctStops.definitions[c.definitionId]]:null;
  if(profile){
   const [token,...pairs]=profile.split(' ');
   for(const pair of pairs){
    const [role,i,j]=pair.split('/');
    const sides=[i,j].map(slot=>markerMatches.filter(m=>m.objectiveId===role+'_'+token+'_'+slot));
    const [a,b]=sides.map(side=>side.find(m=>m.zoneHost));
    if(!a||!b||!a.scope||a.scope!==b.scope||a.zoneHost===b.zoneHost||a.candidateIds.length!==2||
       !a.candidateIds.every(Boolean)||a.candidateIds[0]===a.candidateIds[1])continue;
    const consistent=sides.every((side,k)=>side.every(m=>m.candidateIds.length===2&&
      m.candidateIds.every((id,n)=>id===a.candidateIds[n])&&(!m.zoneHost||m.zoneHost===[a,b][k].zoneHost)));
    if(!consistent||a.pointId&&a.pointId===b.pointId)continue;
    for(const id of a.candidateIds)routeStops[role].add(id);
    covered.add(a.objectiveId);covered.add(b.objectiveId);
   }
  }
  // Some clients put a complete direct itinerary in the acceptance title,
  // before any objective marker has spawned.
  if(/haul|cargo|freight|delivery|운송|배송|배달|수송/i.test(c.title||'')){
   const tail=(c.title||'').split('|').at(-1).replace(/\s*\[[^\]]*\]\s*$/,'').trim();
   const route=tail.match(/^(?:from\s+)?(.+?)\s*(?:→|>)\s*(.+)$/i)||tail.match(/\bfrom\s+(.+?)\s+to\s+(.+)$/i);
   if(route){
    const a=byName(route[1]),b=byName(route[2]);
    if(a&&b&&a!==b&&(!routeStops.pickup.size||routeStops.pickup.has(a))&&(!routeStops.dropoff.size||routeStops.dropoff.has(b))){
     routeStops.pickup.add(a);routeStops.dropoff.add(b);
    }
   }
  }
  const pickup=[...routeStops.pickup].sort(),dropoff=[...routeStops.dropoff].sort();
  const ambiguous=[...byObjective.values()].some(ids=>ids.size>1);
  // A list of known stops is usable only once every observed freight objective
  // has a location. An unmatched marker otherwise silently removes a real stop.
  const hasUnlocatedObjective = observedMarkers.some(m =>
   (m.role === 'pickup' || m.role === 'dropoff') && !byObjective.has(m.objectiveId)&&!covered.has(m.objectiveId));
  // A later objective can introduce another required stop. A complete pair
  // for the first order is insufficient when another site variable is unbound.
  const required=reference?.expectedStopGroups??expectedFreightStopGroups(c);
  const conflictingGroup=required&&['pickup','dropoff'].some(role=>required[role].some(group=>{
   const sites=new Set(group.flatMap(id=>[...(byObjective.get(id)||[])]));
   return sites.size>1;
  }));
  function locatedGroup(role,group) {
   if(group.some(id=>byObjective.has(id)||covered.has(id)))return true;
   if(required[role].length===1&&routeStops[role].size===1)return true;
   return reference?.rows.some(row=>{
    if(!row[role+'Id'])return false;
    const slot=row._catalog?.orderIndex;
    if(row._catalog?.objectives?.some(token=>group.includes(role+'_'+token+'_'+slot)))return true;
    return row._objectiveId?.startsWith('dropoff_')&&group.includes(role+'_'+row._objectiveId.slice(8));
   });
  }
  const missingGroup=required&&['pickup','dropoff'].some(role=>required[role].some(group=>!locatedGroup(role,group)));
  const observedStops=!missingGroup&&!conflictingGroup&&!ambiguous&&!hasUnlocatedObjective&&pickup.length&&dropoff.length&&
   new Set([...pickup,...dropoff]).size>1&&
   (!rows.length||rows.some(r=>!r.pickupId||!r.dropoffId))?{pickup,dropoff}:null;
  rows=rows.map(({_objectiveId,...row})=>row);
  const ended=c.status==='end-observed'||c.participation?.state==='left-observed';
  const card={id:c.missionId,title:text((reference?.basis==='exact-template-name'?c.title:null)||reference?.title||c.title||'수신한 계약'),company:reference?.company||'',definition:reference?{id:reference.id,basis:reference.basis,version:reference.version,rank:reference.rank,source:reference.source}:null,observedDefinitionId:idPattern.test(c.definitionId||'')?c.definitionId:null,acceptedAt:c.acceptedAt||null,ended,conflict:c.status==='conflict'||!!c.conflicts?.length||rows.some(r=>r._locationConflict),rows,pickupNames:[...new Set(markerPlaces.filter(p=>p.role==='pickup').map(p=>p.point.name))],pendingType:!reference&&(c.status==='classification-pending'||!(c.markerObservations||[]).some(m=>m.hauling))};
  if (/[가-힣]/.test(c.title || '')) card.koreanTitle = text(c.title);
  // Only an original, explicit local HUD acceptance can claim an offered screen.
  const acceptance=c.acceptanceObservations?.find(e=>e.at===c.acceptedAt&&e.actor==='local-hud'&&e.title===c.title);
  if(acceptance?.at&&acceptance.title&&!c.participation?.shared&&!c.participation?.reentryObserved)
   card.offerAcceptance={at:acceptance.at,title:acceptance.title};
  if(conflictingGroup)card.conflict=true;
  if(required?.pickup.length>1||required?.dropoff.length>1||pickup.length>1||dropoff.length>1)
   card.multipleFreightStops=true;
  // Only a known single-order definition and a delivery counter observed on
  // this accepted instance can distinguish same-title receipts by quantity.
  const observedDeliveries=(c.quantityObservations||[]).filter(q=>q.unit==='SCU'&&q.objectiveId?.startsWith('dropoff_'));
  const direct=reference?.basis==='definition-id'&&c.gameBuild?.status==='known'&&reference.rows.length===1&&
   !reference.multiplePickups&&!reference.multipleDropoffs;
  if(direct&&!ambiguous&&!card.conflict){
   const only=values=>{const distinct=[...new Set(values.filter(Boolean))];return distinct.length===1?distinct[0]:'';};
   // Use observations from this instance. The definition establishes single-order scope only.
   const cargo=only([...namedGoals.map(g=>g.commodity),...observedDeliveries.map(q=>deliveryNotice(q.notification)?.commodity)]);
   const site=role=>only(markers.filter(m=>m.role===role).map(m=>m.pointId));
   const from=site('pickup'),to=site('dropoff');
   if(cargo||from||to)card.directEvidence={cargo,from,to};
  }
  if(direct&&observedDeliveries.length&&
    new Set(observedDeliveries.map(q=>q.objectiveId)).size===1&&new Set(observedDeliveries.map(q=>q.total)).size===1){
   const total=observedDeliveries[0].total;
   if(Number.isSafeInteger(total)&&total>0)card.singleDeliveryScu=total;
  }
  if(reference?.lookupMetadata)card.lookupMetadata=reference.lookupMetadata;
  if(reference?.basis==='definition-id'&&c.gameBuild?.status==='known'&&
     (String(reference.version)===String(c.gameBuild.value)||String(reference.version).toLowerCase().endsWith('-live.'+c.gameBuild.value)))card.quantityBoundsVerified=true;
  if(observedStops)card.observedStops=observedStops;
  const source=freightSource(c,observedMarkers);
  if(source)card.freightSource=source;
  if(quantityHints.length)card.quantityHints=quantityHints;
  card.signature=JSON.stringify([card.ended,card.conflict,card.rows,card.quantityHints,...(card.quantityBoundsVerified&&quantityHints.length?['build-bounds']:[]),...(observedStops?[observedStops]:[])]);unique.set(card.id,card);
 }
 return {blocked:false,cards:[...unique.values()].sort((a,b)=>(b.acceptedAt||'').localeCompare(a.acceptedAt||'')||a.id.localeCompare(b.id))};
}
export function cardDraft(card){
 if(!card||card.ended||card.conflict)throw Error('이 계약의 현재 기록을 먼저 확인해 주세요.');
 return {id:card.id,company:card.company||'',title:card.title,reward:0,cargo:card.rows.length?structuredClone(card.rows):[{commodity:'',scu:'',pickupId:'',dropoffId:'',boxes:[]}],_logInbox:{version:1,signature:card.signature,...(card.definition?{definition:card.definition}:{}),...(card.observedDefinitionId?{observedDefinitionId:card.observedDefinitionId}:{})}};
}

export function cardMissing(card,places=[]){
 const ids=new Set(places.map(p=>p.id)),rows=card?.rows||[],missing=new Set();
 if(!rows.length)return ['commodity','quantity','pickup','dropoff'];
 const reserved=new Set(deliveryGroups({cargo:rows,_deliveryTotals:card?.deliveryTotals}).filter(g=>g.reservation).map(g=>g.dropoffId));
 for(const r of rows){if(!r.commodity?.trim())missing.add('commodity');if(!actualQuantity(r)&&!reserved.has(r.dropoffId))missing.add('quantity');if(!ids.has(r.pickupId))missing.add('pickup');if(!ids.has(r.dropoffId))missing.add('dropoff');}
 return [...missing];
}

export function cardRouteReady(card,places=[]){const ids=new Set(places.map(p=>p.id));return !!card&&!card.ended&&!card.conflict&&card.rows.length>0&&card.rows.every(r=>ids.has(r.pickupId)&&ids.has(r.dropoffId));}

export class InboxSelection {
 constructor(places,missions=()=>[],details=()=>null){this.details=details;this.places=places;this.missions=missions;this.cards=[];this.useUpperBounds=true;this.selected=new Map();this.reviewed=new Map();}
 sync(cards){this.cards=cards;for(const [id,signature] of this.selected){const raw=cards.find(c=>c.id===id);if(!raw||raw.signature!==signature||!this.ready(this.effective(raw)))this.selected.delete(id);}}
 current(draft){const c=this.cards.find(c=>c.id===draft.id);return !!c&&!c.ended&&!c.conflict&&c.signature===draft._logInbox?.signature;}
 draft(raw,estimate=true){const base=cardDraft(raw),saved=this.reviewed.get(raw.id),reviewed=saved?._logInbox?.signature===raw.signature,prior=this.missions().find(m=>m.id===raw.id);let refreshed=false;const next={...structuredClone(reviewed?saved:prior||base),_logInbox:{...base._logInbox,reviewed}};
  for(const [i,row] of next.cargo.entries())if(row._scuEstimated){const actual=base.cargo[i],matches=actual&&(actual.commodity===row.commodity||actual._catalog?.id&&actual._catalog.id===row._catalog?.id&&actual._catalog.orderIndex===row._catalog.orderIndex)&&actual.pickupId===row.pickupId&&actual.dropoffId===row.dropoffId;if(matches&&Number.isSafeInteger(actual.scu)&&actual.scu>0){next.cargo[i]={...row,...actual};delete next.cargo[i]._scuEstimated;refreshed=true;}else{row.scu='';delete row._scuEstimated;}}
  if(refreshed)next._logInbox.refreshedEstimate=true;const enriched=applyContractInfo(next,this.details());return estimate&&this.useUpperBounds?upperBoundDraft(enriched):enriched;
 }
 ready(card){return cardReady(card,this.places)||this.useUpperBounds&&upperBoundReady(card,this.places);}
 effective(raw){if(raw.ended||raw.conflict)return raw;const draft=this.draft(raw);return {...raw,rows:draft.cargo,destinationBoxes:draft.destinationBoxes,deliveryTotals:draft._deliveryTotals,details:draft._definitionDetails,rewardReference:draft._rewardReference,reward:draft.reward,_rewardKnown:draft._rewardKnown,_rewardReference:draft._rewardReference};}
 toggle(id,checked){const raw=this.cards.find(c=>c.id===id);if(!raw||!this.ready(this.effective(raw)))return false;if(checked)this.selected.set(id,raw.signature);else this.selected.delete(id);return true;}
 saveReviewed(drafts){for(const d of drafts)if(!this.current(d)||!cardReady({rows:d.cargo,deliveryTotals:d._deliveryTotals},this.places))throw Error('계약 정보가 바뀌었거나 필수 정보가 부족합니다. 수신함에서 다시 확인하십시오.');for(const d of drafts){this.reviewed.set(d.id,structuredClone(d));this.selected.delete(d.id);}}
 saveDeliveryDrafts(drafts){for(const d of drafts){if(!this.current(d)||!d._deliveryTotals?.length)throw Error('stale-delivery-total');for(const t of d._deliveryTotals)withDeliveryTotal(d,t.dropoffId,t.scu);}for(const d of drafts)this.reviewed.set(d.id,structuredClone(d));}
 drafts(){this.sync(this.cards);return [...this.selected.keys()].map(id=>this.draft(this.cards.find(c=>c.id===id)));}
 committed(ids){for(const id of ids)this.reviewed.delete(id);}
}
