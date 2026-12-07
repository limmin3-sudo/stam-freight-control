import {initializeOwner,readOwner,accountBoundary,archivedFlight,FLIGHT_KEYS} from '../../../flight-ownership.mjs';
import {activateLocations,readPersonalLocations,locationDataFor} from './personal-locations.mjs';
import {parseRoute} from './navigation';
import {travelCrossing} from './travel-crossing.mjs';
import {useEffect,useMemo,useRef,useState} from 'react';
import {validateFlight,exportFlight,importFlight,persistRestoredFlight,previousFlightKey} from './flight-backup';
import {observeReceipts,pendingReceiptChanges,prepareReceiptUpdate,receiptBaseline} from './flight-receipts';
import {receiptEvidence} from './receipt-cache';
import type {ReceiptAction} from './flight-receipts';
import {useContractScreens} from './use-contract-screens';
import {withScreens} from './contract-screen';
import {useDismissedReceipts} from './use-dismissed-receipts';
import {useLogReceipts} from './use-log-receipts';
import {updateFlightHistory} from './flight-history.mjs';
import {readCargoPreferences} from './cargo-plan.mjs';
import {readDraft,routeReady,shipIdFor,ships,shipName} from './mission-trial';
import {missionFor} from './flight-engine.mjs';
import {quantityPlan} from './mission-quantities.mjs';
import type {Draft,Job} from './mission-trial';
import type {FlightPlan} from './flight-types';
import {adoptReplan,blankRun,completeStep,contextOf,decodeSession,fingerprint,pauseRun,sessionKey,startRun,undoStep} from './flight-session';
import type {Session} from './flight-session';
function savedFlight(){
 const json=(key:string,fallback:string)=>JSON.parse(localStorage.getItem(key)||fallback);
 return {locationEdits:readPersonalLocations(),missions:json('vh-missions','[]'),settings:json('vh-settings','{}'),customShips:json('vh-ships','[]'),run:json('sfc-run','null'),
   mode:localStorage.getItem('vh-mode'),start:localStorage.getItem('vh-start'),shipId:localStorage.getItem('vh-ship-id'),voice:localStorage.getItem('sfc-voice')};
}
function restore(){
 try{
  initializeOwner(localStorage);
  const saved=decodeSession(localStorage.getItem(sessionKey));
  // Existing plans used public coordinates; never retrofit personal edits into them.
  const edits=saved?.draft.locationEdits??(saved?.plan?[]:readPersonalLocations());
  activateLocations(edits);
  const session=saved??{version:1 as const,draft:readDraft(),plan:null,run:null};
  return {session:{...session,draft:{...session.draft,locationEdits:edits}},error:''};
 }
 catch{return {session:{version:1 as const,draft:readDraft(),plan:null,run:null},error:'저장된 운항 또는 개인 장소를 읽지 못했습니다. 원본은 유지됩니다. 기존 장소 관리의 좌표·소속 천체 또는 운항 백업을 확인하세요.'};}
}
export function useFlight(){
 const inbox=useLogReceipts(),archive=useContractScreens(inbox.cards);
 const scanned=useMemo(()=>inbox.cards.map(j=>withScreens(j,archive.frames[j.id]||[])),[inbox.cards,archive.frames]);
 const hiddenReceipts=useDismissedReceipts(false);
 const receipts={...inbox,archive,scanned,hiddenReceipts};

 const [initial]=useState(restore),[session,setSession]=useState<Session>(initial.session);
 const [error,setError]=useState(initial.error),[storageError,setStorageError]=useState(''),[busy,setBusy]=useState(false);
 const worker=useRef<Worker|null>(null),current=useRef(session);current.current=session;
 useEffect(()=>()=>{worker.current?.terminate();},[]);
 const [hasSaved]=useState(()=>{try{return savedFlight().missions.length>0;}catch{return false;}});
 const [restoreBlocked,setBlocked]=useState(!!initial.error);
 const [owner]=useState(()=>{try{return readOwner(localStorage);}catch{return 'invalid';}});
 const [accountLocked,setAccountLocked]=useState(()=>['checking','error'].includes(accountBoundary().phase));
 const [initialRaw]=useState(()=>{try{return localStorage.getItem(sessionKey);}catch{return null;}});
 const locked=useRef(false),savedRaw=useRef(initialRaw);
 const accountMessage='계정 자료가 변경되었거나 확인 중입니다. 확인을 마친 뒤 새로고침하세요. 현재 화면의 운항은 백업할 수 있습니다.';
 function ownerReady(){
  try{return !locked.current&&!['checking','error'].includes(accountBoundary().phase)&&readOwner(localStorage)===owner&&localStorage.getItem(sessionKey)===savedRaw.current&&!localStorage.getItem('stam.account-storage-journal.v1');}catch{return false;}
 }
 const blocked=restoreBlocked||accountLocked;
 function writable(){if(!ownerReady()){setAccountLocked(true);setError(accountMessage);return false;}return !restoreBlocked;}
 useEffect(()=>{
  const check=()=>{const disabled=!ownerReady();setAccountLocked(disabled);if(disabled){worker.current?.terminate();worker.current=null;setBusy(false);setError(accountMessage);}else setError(e=>e===accountMessage?'':e);};
  const changed=(e:StorageEvent)=>{if(!e.key||[sessionKey,previousFlightKey,'stam.flight-owner.v1','stam.account-storage-journal.v1','vh-account-meta'].includes(e.key)){locked.current=true;check();}};
  check();window.addEventListener('stam-account-boundary',check);window.addEventListener('storage',changed);
  return()=>{window.removeEventListener('stam-account-boundary',check);window.removeEventListener('storage',changed);};
 },[owner]);
 const [locationUpdate,setLocationUpdate]=useState('');
 useEffect(()=>{
  const check=()=>{try{setLocationUpdate(JSON.stringify(readPersonalLocations())===JSON.stringify(current.current.draft.locationEdits||[])?'':'changed');}catch{setLocationUpdate('invalid');}};
  check();window.addEventListener('storage',check);window.addEventListener('focus',check);
  return()=>{window.removeEventListener('storage',check);window.removeEventListener('focus',check);};
 },[session.draft.locationEdits]);
 function refreshLocations(){
  if(current.current.run?.started||worker.current||blocked)return;
  try{const locationEdits=readPersonalLocations();commit({...current.current,draft:{...current.current.draft,locationEdits,reviewed:false},plan:null,run:null});setError('');setLocationUpdate('');}
  catch{setError('개인 장소의 좌표·소속 천체를 확인하세요. 기존 계약과 장소 정보는 유지됩니다.');}
 }

 const active=!!session.run?.started&&!session.run.finished;
 const appliedBoarding=useRef('');
 useEffect(()=>{
  const ship=receipts.boarded;
  if(!ship||active||busy||blocked||session.run||appliedBoarding.current===ship.key)return;
  const id=Object.keys(ships).find(id=>shipName(id)===ship.name);
  if(!id||!ownerReady())return;
  appliedBoarding.current=ship.key;
  const draft=current.current.draft;
  if(shipIdFor(draft.ship)!==shipIdFor(id)&&!(id==='rsi-galaxy'&&['rsi-galaxy-medical','rsi-galaxy-cargo'].includes(shipIdFor(draft.ship))))change({...draft,ship:id,reviewed:false});
 },[receipts.boarded?.key,active,busy,blocked,session.run]);
 const receiptSource=useRef(receipts);receiptSource.current=receipts;
 const receiptChanges=useMemo(()=>pendingReceiptChanges(session),[session]);
 useEffect(()=>{
  if(blocked||receipts.cached||receipts.phase!=='loaded')return;
  const next=observeReceipts(current.current,receipts.rawCards);
  if(next!==current.current)commit(next);
 },[receipts.rawCards,receipts.phase,receipts.cached,active,blocked]);
 function commit(next:Session){
  if(!writable())return;activateLocations(next.draft.locationEdits);current.current=next;setSession(next);
  try{const raw=JSON.stringify(next);localStorage.setItem(sessionKey,raw);savedRaw.current=raw;setStorageError('');}
  catch{setStorageError('브라우저에 저장하지 못했습니다. 현재 화면에서는 유지되지만 닫기 전에 운항 백업을 내려받으세요.');}
 }
 function change(draft:Draft){if(active||busy||!writable())return;setError('');commit({version:1,draft,plan:null,run:null});}
 const voiceCards=scanned.filter(j=>!hiddenReceipts.dismissed.has(j.id)&&(j.state==='ready'||j.state==='incomplete')).map(j=>{
  const selected=session.draft.jobs.find(old=>old.id===j.id&&old.signature===j.signature);
  return selected?withScreens(selected,archive.frames[j.id]||[]):j;
 });
 function applySpokenReceipt(before:Job,next:Job,reversible=false){
  if(!writable()||worker.current||inbox.phase!=='loaded'||inbox.cached||before.id!==next.id||
     !voiceCards.some(j=>j.id===before.id&&receiptEvidence(j)===receiptEvidence(before)))throw Error('수신 카드가 바뀌었습니다. 다시 확인하세요.');
  const s=current.current,selected=s.draft.jobs.some(j=>j.id===next.id);
  if(selected&&s.run?.started&&!s.run.finished)throw Error('이미 운항 중인 계약은 관제에서 변경 내용을 검토하세요.');
  const restoreInbox=reversible?inbox.saveReversibleCorrection(next):undefined;
  if(!reversible)inbox.saveCorrection(next);
  if(selected)change({...s.draft,reviewed:false,jobs:s.draft.jobs.map(j=>j.id===next.id?next:j)});
  return restoreInbox;
 }
 const latestQuickContext=useRef({voiceCards,receipts});
 latestQuickContext.current={voiceCards,receipts};
 function applyQuickReceipt(before:Job,next:Job){
  const selected=current.current.draft.jobs.find(j=>j.id===before.id);
  if(selected&&current.current.plan)throw Error('계산된 경로의 변경을 먼저 확인하세요.');
  const rawEvidence=()=>latestQuickContext.current.receipts.rawCards.find(j=>j.id===before.id);
  const raw=rawEvidence();
  if(!raw)throw Error('수신 기록을 다시 확인하세요.');
  const frames=archive.frames[before.id]||[];
  const expected=receiptEvidence(withScreens(next,frames));
  const restoreInbox=applySpokenReceipt(before,next,true)!;
  return ()=>{
   const live=latestQuickContext.current,rawNow=rawEvidence(),s=current.current;
   const card=live.voiceCards.find(j=>j.id===before.id);
   if(!writable()||worker.current||live.receipts.cached||live.receipts.phase!=='loaded'||!card||!rawNow||
      receiptEvidence(rawNow)!==receiptEvidence(raw)||receiptEvidence(card)!==expected||
      !!selected!==s.draft.jobs.some(j=>j.id===before.id)||selected&&s.plan)
    throw Error('수신 카드 또는 운항 계획이 바뀌어 되돌릴 수 없어요.');
   restoreInbox();
   if(selected)change({...s.draft,reviewed:false,jobs:s.draft.jobs.map(j=>j.id===before.id?selected:j)});
  };
 }
 function appendContracts(parse:(jobs:Job[])=>{jobs:Job[];skipped:number}){
  const s=current.current;
  if(!writable()||worker.current||s.run?.started&&!s.run.finished)throw Error('운항 준비 중에 계약을 불러올 수 있습니다.');
  const additions=parse(s.draft.jobs);
  if(additions.jobs.length)commit({version:1,draft:{...s.draft,reviewed:false,jobs:[...s.draft.jobs,...additions.jobs]},plan:null,run:null});
  return additions;
 }
 function calculate(onReady?:()=>void,replan=false,source?:'saved'|'defer',manualStops?:string[],from?:string,optimizeStops?:string[],onError?:(reason:string)=>void,distanceOrder?:{end?:string}){
  const fail=(message:string)=>{setError(message);onError?.(message);};
  if(worker.current||!writable()||active&&!replan){onError?.('지금은 경로를 변경할 수 없습니다.');return;}
  const prior=current.current,stamp=fingerprint(prior.draft),revision=JSON.stringify(prior);
  const origin=receipts.routeOrigin,age=origin?Date.now()-origin.at:Infinity;
  const draft=replan?prior.draft:{...prior.draft,routeOrigin:!prior.draft.manualDeparture&&!from&&age>=0&&age<=4000?origin??undefined:undefined};
  if(!replan&&source!=='saved'&&!from&&!prior.draft.manualDeparture&&!draft.routeOrigin&&
     (prior.draft.manualDeparture===false||receipts.connection==='watching')){
   fail(parseRoute(location.hash).locale==='en'?'Waiting for your position. To plan now, choose a departure manually.':'현재 위치 수신을 기다리고 있습니다. 바로 계산하려면 출발지를 직접 선택하세요.');return;
  }
  const receiptVersion=()=>JSON.stringify(receiptSource.current.rawCards.filter(r=>prior.draft.jobs.some(j=>j.id===r.id)).map(r=>[r.id,receiptEvidence(r)]));
  const sourceRevision=receiptVersion();
  if(replan&&pendingReceiptChanges(prior).length){fail('계약 변경 내용을 먼저 확인하세요. 기존 경로는 유지됩니다.');return;}
  if(!replan && source!=='saved' && prior.draft.jobs.some(j=>j.signature && receipts.cards.some(c=>c.id===j.id && ((c.state!=='ready' && !(prior.draft.partner==='operator' && routeReady(c)) && !(c.state==='incomplete' && (j.reviewedReceipt || quantityPlan(missionFor(j),prior.draft.allowUpperBounds!==false).ready)))||c.signature!==j.signature)))){
    fail('수신한 계약의 내용이 바뀌었습니다. 해당 카드를 빼고 수신함에서 다시 확인하세요.');return;
  }
  setBusy(true);setError('');
  try{
   const next=new Worker(new URL('./flight.worker.mjs',import.meta.url),{type:'module'});worker.current=next;
   const finish=()=>{next.terminate();if(worker.current===next)worker.current=null;setBusy(false);};
   next.onmessage=({data}:{data:{plan?:FlightPlan;session?:Session;error?:string}})=>{
    if(worker.current!==next)return;finish();if(!writable()){onError?.('현재 운항을 수정할 수 없습니다.');return;}if(fingerprint(current.current.draft)!==stamp||JSON.stringify(current.current)!==revision||receiptVersion()!==sourceRevision){fail('계산 중 운항이나 수신 내용이 바뀌었습니다. 기존 운항을 유지합니다. 다시 확인하세요.');return;}
    if(data.session){commit(data.session);onReady?.();return;}
    if(data.error||!data.plan){fail(data.error||'계산 결과를 읽지 못했습니다.');return;}
    commit({...prior,...(!replan?{receiptReview:receiptBaseline(prior.draft,receiptSource.current.rawCards)}:{}),draft:{...draft,reviewed:true},plan:data.plan,run:replan&&prior.run?adoptReplan({...prior.run,positionId:data.plan.startId},data.plan):blankRun(data.plan)});onReady?.();
   };
   next.onerror=()=>{finish();fail('계산을 완료하지 못했습니다. 기존 운항은 유지됩니다.');};
   const disabledGrids=replan?prior.plan?.ship.grids.filter(g=>g.disabled).map(g=>g.id):readCargoPreferences()?.disabled?.[shipIdFor(prior.draft.ship)];
   const context=replan&&prior.run?{...contextOf(prior.run),ship:prior.plan?.ship,excludedMissionIds:prior.receiptReview?.excluded,mode:prior.plan?.mode||'detail',disabledGrids,avoidFirst:source==='defer'?prior.plan?.visits[prior.run.index]?.locationId:undefined,showDeparture:prior.plan?.visits[prior.run.index]?.events.some(e=>e.type==='departure')}:{disabledGrids};
   next.postMessage(source==='saved'?{saved:savedFlight()}:{draft,context:{...context,...(from?{startId:from}:{}),manualStops,optimizeStops,distanceOrder}});
  }catch{worker.current?.terminate();worker.current=null;setBusy(false);fail('항로 계산기를 시작하지 못했습니다.');}
 }
 // Preview on the planner worker. Nothing is written until the pilot accepts this exact result.
 async function previewCopilotEdit(edit:{stops?:string[];distanceOrder?:{end?:string};optimizeStops?:string[];add?:Job;manualJob?:Job;exclude?:string;deferUntil?:number}){
  const prior=current.current,run=prior.run,oldPlan=prior.plan;
  if(!run?.started||run.finished||!oldPlan||worker.current||pendingReceiptChanges(prior).length||!writable())throw Error('운항 상태와 수신 계약 변경을 먼저 확인하세요.');
  const review=structuredClone(prior.receiptReview??receiptBaseline(prior.draft,receiptSource.current.rawCards));
  let draft=prior.draft;
  const evidence=()=>edit.add?JSON.stringify(receiptSource.current.scanned.find(j=>j.id===edit.add!.id)):null;
  const expected=evidence();
  const addition=edit.add??edit.manualJob;
  if(addition){
   if(edit.add&&(receiptSource.current.cached||receiptSource.current.phase!=='loaded'||!expected||JSON.stringify(edit.add)!==expected))throw Error('추가할 수신 계약을 다시 확인하세요.');
   if(draft.jobs.some(j=>j.id===addition.id)||!routeReady(addition))throw Error('추가할 계약의 상태와 거점을 다시 확인하세요.');
   draft={...draft,jobs:[...draft.jobs,addition]};
   const raw=edit.add&&receiptSource.current.rawCards.find(j=>j.id===addition.id);
   if(raw){review.observed.push(raw);review.accepted[raw.id]=receiptEvidence(raw);}
  }
  if(edit.exclude){
   if(!draft.jobs.some(j=>j.id===edit.exclude)||review.excluded.includes(edit.exclude))throw Error('계약 상태가 바뀌었습니다.');
   if(oldPlan.mode==='simple'&&oldPlan.visits.slice(run.index).some(v=>v.events.some(e=>e.type==='delivery'&&e.missionId===edit.exclude&&run.picked.includes(e.shipmentId))))throw Error('이미 실은 계약 화물이 있습니다. 배송 또는 보류 화물 처리를 먼저 확인하세요.');
   review.excluded.push(edit.exclude);
  }
  const plan=await new Promise<FlightPlan>((resolve,reject)=>{
   const planner=new Worker(new URL('./flight.worker.mjs',import.meta.url),{type:'module'});
   const finish=()=>{clearTimeout(timer);planner.terminate();};
   const timer=setTimeout(()=>{finish();reject(Error('항로 계산 시간이 초과되었습니다.'));},30000);
   planner.onmessage=({data})=>{finish();if(data.plan)resolve(data.plan);else reject(Error(data.error||'항로 계산에 실패했습니다.'));};
   planner.onerror=()=>{finish();reject(Error('항로 계산에 실패했습니다.'));};
   planner.postMessage({draft,context:{...contextOf(run),ship:oldPlan.ship,mode:oldPlan.mode,excludedMissionIds:review.excluded,manualStops:edit.stops,optimizeStops:edit.optimizeStops,distanceOrder:edit.distanceOrder,deferPickup:addition&&edit.deferUntil?{missionId:addition.id,until:edit.deferUntil}:undefined,showDeparture:oldPlan.visits[run.index]?.events.some(e=>e.type==='departure')}});
  });
  const next={...prior,draft,receiptReview:review,plan,run:adoptReplan(run,plan)};
  const save=(from:Session,to:Session)=>{
   if(current.current!==from||worker.current||!writable()||expected!==evidence()||edit.add&&(receiptSource.current.cached||receiptSource.current.phase!=='loaded'))throw Error('운항이나 계약이 바뀌었습니다. 다시 요청하세요.');
   validateFlight(to);persistRestoredFlight(localStorage,to,exportFlight(from));
   savedRaw.current=JSON.stringify(to);current.current=to;setSession(to);setStorageError('');setError('');
  };
  return {plan,apply:()=>save(prior,next),undo:()=>save(next,prior)};
 }
 function progress(action:'start'|'complete'|'undo'|'pause',expected?:Session){
  const s=current.current;if(busy||!writable()||!s.plan||!s.run)return false;
  if(expected&&(expected.plan!==s.plan||expected.run!==s.run))return false;
  if((action==='complete'||action==='start')&&pendingReceiptChanges(s).length){setError('계약 변경 내용을 먼저 확인하세요. 기존 운항은 유지됩니다.');return false;}
  const run=action==='start'?startRun(s.run):action==='complete'?completeStep(s.plan,s.run):action==='undo'?undoStep(s.run):pauseRun(s.run);
  const next={...s,run};commit(next);
  try{if(ownerReady())updateFlightHistory(next,s.run);}catch{setStorageError('운항 기록을 저장하지 못했습니다. 운항 백업을 내려받으세요.');}
  return true;
 }
 // Keep each observation attached to the exact run revision that received it.
 const crossing=useRef<{run:Session['run'];sample:typeof receipts.routeOrigin;entry:typeof receipts.routeOrigin}|null>(null);
 useEffect(()=>{
  const {run,plan}=session,fix=receipts.routeOrigin;
  if(blocked||busy||!run?.started||run.finished||run.since===null||!plan||
     receipts.connection!=='watching'||pendingReceiptChanges(session).length){
   crossing.current=null;return;
  }
  if(!fix)return;
  const previous=crossing.current?.run===run?crossing.current:null;
  if(previous?.sample?.at===fix.at)return;
  const jump=plan.visits[run.index]?.jumps[run.jump];
  let entry=previous?.entry??null;
  const point=jump&&plan.points.find(p=>p.id===jump.entryId);
  if(point&&point.system===fix.system){
   entry=fix.session&&Math.hypot(...fix.xyz.map((v,i)=>v-point.position[i]!))<=50000?fix:null;
  }
  crossing.current={run,sample:fix,entry};
  if(previous&&travelCrossing(plan,run,jump?entry:previous.sample,fix,Date.now())){
   crossing.current=null;
   progress('complete',session);
  }
 },[session,receipts.routeOrigin,receipts.connection,blocked,busy]);
 function confirmReceiptChanges(actions:Record<string,ReceiptAction>,token:string,expected:string){
  if(worker.current||!writable())return;
  const prior=current.current;
  try{
   if(JSON.stringify(prior)!==expected)throw Error('운항이나 수신 내용이 바뀌었습니다. 변경 내용을 다시 열어 확인하세요.');
   prepareReceiptUpdate(prior,actions,token);
   const stored=localStorage.getItem(sessionKey);
   setBusy(true);setError('');
   const next=new Worker(new URL('./flight.worker.mjs',import.meta.url),{type:'module'});worker.current=next;
   const finish=()=>{next.terminate();if(worker.current===next)worker.current=null;setBusy(false);};
   next.onmessage=({data}:{data:{session?:Session;error?:string}})=>{
    if(worker.current!==next)return;finish();if(!writable())return;
    try{
     const latest=receiptSource.current;
     const observed=latest.phase==='loaded'&&!latest.cached?observeReceipts(current.current,latest.rawCards):current.current;
     if(JSON.stringify(observed)!==expected||localStorage.getItem(sessionKey)!==stored)throw Error('계산 중 운항이나 수신 내용이 바뀌었습니다. 기존 운항을 유지합니다. 다시 확인하세요.');
     if(data.error||!data.session)throw Error(data.error||'재계산 결과를 읽지 못했습니다.');
     validateFlight(data.session);
     try{persistRestoredFlight(localStorage,data.session,exportFlight(prior));}catch{throw Error('변경을 저장하지 못해 기존 운항을 유지합니다. 저장 공간을 확인하고 다시 시도하세요.');}
     savedRaw.current=JSON.stringify(data.session);current.current=data.session;setSession(data.session);setStorageError('');
     try{updateFlightHistory(data.session,prior.run!);}catch{setStorageError('운항 기록을 저장하지 못했습니다. 운항 백업을 내려받으세요.');}
    }catch(e){setError((e as Error).message);}
   };
   next.onerror=()=>{finish();setError('재계산하지 못했습니다. 기존 경로·선적·완료 기록을 유지합니다.');};
   next.postMessage({receiptUpdate:{session:prior,actions,token}});
  }catch(e){worker.current?.terminate();worker.current=null;setBusy(false);setError((e as Error).message);}
 }
 function dischargeHeld(ids:string[],expected:string){
  if(worker.current||!writable())return;
  const prior=current.current,stored=localStorage.getItem(sessionKey);
  if(JSON.stringify(prior)!==expected){setError('운항 내용이 바뀌었습니다. 보류 화물을 다시 확인하세요.');return;}
  setBusy(true);setError('');
  try{
   const next=new Worker(new URL('./flight.worker.mjs',import.meta.url),{type:'module'});worker.current=next;
   const finish=()=>{next.terminate();if(worker.current===next)worker.current=null;setBusy(false);};
   next.onmessage=({data}:{data:{session?:Session;error?:string}})=>{
    if(worker.current!==next)return;finish();
    try{
     if(!writable()||JSON.stringify(current.current)!==expected||localStorage.getItem(sessionKey)!==stored)throw Error('운항이나 계정이 바뀌었습니다. 보류 화물을 다시 확인하세요.');
     if(data.error||!data.session)throw Error(data.error||'보류 화물 정리 결과를 읽지 못했습니다.');
     validateFlight(data.session);
     try{persistRestoredFlight(localStorage,data.session,exportFlight(prior));}catch{throw Error('저장하지 못해 보류 화물을 그대로 유지합니다. 다시 시도하세요.');}
     savedRaw.current=JSON.stringify(data.session);current.current=data.session;setSession(data.session);setStorageError('');
     try{updateFlightHistory(data.session,prior.run!);}catch{setStorageError('운송기록 저장에 실패했습니다. 운항 백업을 내려받으세요.');}
    }catch(e){setError((e as Error).message);}
   };
   next.onerror=()=>{finish();setError('보류 화물을 정리하지 못했습니다. 기존 선적은 유지됩니다.');};
   next.postMessage({heldUnload:{session:prior,ids}});
  }catch(e){worker.current?.terminate();worker.current=null;setBusy(false);setError((e as Error).message);}
 }
 function backup(){
  const text=restoreBlocked?(initialRaw||exportFlight(current.current)):exportFlight(current.current);
  const blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='stam-flight-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function prepareRestore(text:string){
  if(!ownerReady())throw Error(accountMessage);
  if(worker.current)throw Error('항로 계산이 끝난 뒤 복원하세요.');
  const next=importFlight(text),stamp=JSON.stringify(current.current),stored=localStorage.getItem(sessionKey);
  return {session:next,apply:()=>{
   if(!ownerReady())throw Error(accountMessage);
   if(worker.current||JSON.stringify(current.current)!==stamp||localStorage.getItem(sessionKey)!==stored)throw Error('현재 운항이 변경되었습니다. 백업 파일을 다시 선택해 확인하세요.');
   // Validate again: preview state must not bypass validation or mutate the candidate.
   const restored=importFlight(JSON.stringify(next));
   const previous=blocked?(localStorage.getItem(sessionKey)||exportFlight(current.current)):exportFlight(current.current);
   try{persistRestoredFlight(localStorage,restored,previous);}
   catch{throw Error('복원 전 운항과 복원 결과를 저장하지 못했습니다. 현재 운항을 유지합니다. 저장 공간을 확보한 뒤 다시 시도하세요.');}
   savedRaw.current=JSON.stringify(restored);activateLocations(restored.draft.locationEdits);current.current=restored;setSession(restored);setBlocked(false);setError('');setStorageError('');
  }};
 }
 function previousBackup(){if(!ownerReady())throw Error(accountMessage);const text=localStorage.getItem(previousFlightKey);if(!text)throw Error('복원 전 운항 백업이 없습니다.');return text;}
 function loginBackup(){if(!ownerReady())throw Error(accountMessage);const text=archivedFlight(localStorage,'unassigned')[FLIGHT_KEYS[0]]||archivedFlight(localStorage,'guest')[FLIGHT_KEYS[0]];if(!text)throw Error('로그인 전 운항 백업이 없습니다.');return text;}
 function nextFlight(){
  const s=current.current;
  if(!s.run?.finished||worker.current||!writable())return;
  try{const locationEdits=readPersonalLocations();if(!locationDataFor(locationEdits).locations.some(p=>p.id===s.run!.positionId))throw Error('Current stop missing');commit({version:1,draft:{...s.draft,locationEdits,jobs:[],start:s.run.positionId,received:false,reviewed:false},plan:null,run:null});}
  catch{setError('개인 장소 또는 현재 위치의 좌표를 확인할 수 없습니다. 기존 운항을 유지합니다. 장소 관리에서 확인하세요.');}
 }
 function stop(){if(worker.current||!writable())return;const s=current.current;commit({...s,draft:{...s.draft,reviewed:false},plan:null,run:null});}
 return {session,receipts,voiceCards,applySpokenReceipt,applyQuickReceipt,locationUpdate,refreshLocations,receiptChanges,confirmReceiptChanges,dischargeHeld,change,appendContracts,calculate,previewCopilotEdit,progress,stop,nextFlight,hasSaved,busy,active,blocked,error,storageError,backup,prepareRestore,previousBackup,loginBackup};
}
