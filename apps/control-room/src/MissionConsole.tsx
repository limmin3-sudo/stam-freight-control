import {translateError} from '../../../i18n.mjs';
import {ShipPlate} from './ShipPlate';
import {ShipThumbnail} from './ShipThumbnail';
import ShipSelect from './ShipSelect';
import { useEffect, useRef, useState } from 'react';
import type { Locale } from './navigation';
import {receiptCategory} from '../../../integration/log/read-assist.mjs';
import { itinerary, shipmentScu, shipmentUnit, missingStopPrompt, placeName, samples, ships, shipName, needsStopGuidance, receiptRouteLabel, routeReady } from './mission-trial';
import type {useFlight} from './use-flight';
import type { Draft, Job, Place, Shipment } from './mission-trial';
import { InterfaceGlyph } from './InterfaceGlyph';
import './mission-console.css';
import './mission-intake-flow.css';
import {missionFor} from './flight-engine.mjs';
import {quantityPlan} from './mission-quantities.mjs';
import {PortSearch} from './PortSearch';
import {reviewReceipt,reservationBoxes} from './receipt-edit.mjs';
import {refreshSelectedReceipt} from './receipt-cache';
import {useDismissedReceipts} from './use-dismissed-receipts';
import {CargoPanel} from './CargoPanel';
import {planningPartner} from './partner-policy';
import {draftCargoShip,shipIdFor} from './ship-profile.mjs';
import {capacity} from './cargo-plan.mjs';
import {useCargoPreferences} from './use-cargo-preferences';
import type {Session} from './flight-session';
import {MissionReference} from './MissionReference';
import {ReceivedFreightRoute} from './ReceivedFreightRoute';

import {BoxInputs,ContractFields,DeliveryTotalFields,invalidCargo,ReceiptGaps} from './ContractFields';
import type {BoxCounts} from './ContractFields';
import {ContractScreenReader,ScreenOriginals} from './ContractScreenReader';
import {withScreens,type Frame} from './contract-screen';
import {ScreenshotIntake} from './ScreenshotIntake';

type Props = {contractsOpen:boolean;onContractsOpen:(open:boolean)=>void;session?:Session; draft:Draft; locale:Locale; change:(d:Draft)=>void; locked:boolean; onReview:(draft?:Draft)=>void; receipts:ReturnType<typeof useFlight>['receipts']};
function JobDetails({job,locale}:{job:Job;locale:Locale}) {
  const n=locale==='ko'?0:1;
  const en=locale==='en';
  const rows=job.shipments;
  if(!rows.length) return <span>{en?'Awaiting cargo details':'화물 정보 미확인'}</span>;
  const stops = (side:'from'|'to') => {
    const groups = new Map<string,{known:number; unknown:boolean}>();
    for (const row of rows) {
      const id = row[side];
      const group = groups.get(id) ?? {known:0, unknown:false};
      const amount = shipmentScu(row);
      if (amount > 0) group.known += amount;
      else group.unknown = true;
      groups.set(id, group);
    }
    if (side==='to') {
      for (const [id, quantity] of Object.entries(job.reservations ?? {})) {
        if (quantity>0) groups.set(id,{known:quantity,unknown:false});
      }
    }
    return Array.from(groups, ([id,{known,unknown}]) => <dd key={id}>
      <span data-value="place">{placeName(id,n)}</span>
      <b data-value="quantity">{unknown ? (known ? `${known} + ?` : '?') : known} {shipmentUnit(rows.filter(row=>row[side]===id),en,known)}</b>
    </dd>);
  };
  const pickups=new Set(rows.map(row=>row.from).filter(Boolean)).size;
  const deliveries=new Set(rows.map(row=>row.to).filter(Boolean)).size;
  const kinds=new Set(rows.map(row=>row.cargo[n])).size;
  return <><dl className="receipt-stops">
    <div><dt>{en?'Pickup':'픽업'}</dt>{stops('from')}</div>
    <div><dt>{en?'Delivery':'배송'}</dt>{stops('to')}</div>
  </dl><details className="shipment-details"><summary>
    {en?`${pickups} pickups · ${deliveries} deliveries · ${kinds} cargo types`:`픽업 ${pickups}곳 · 배송 ${deliveries}곳 · 화물 ${kinds}종`}
  </summary><ul>{rows.map(row=><li key={row.id}><strong><span data-value="goods">{row.cargo[n]||(en?'Item unknown':'품목 미확인')}</span> · <span data-value="quantity">{shipmentScu(row)?shipmentScu(row)+' '+shipmentUnit([row],en,shipmentScu(row)):(en?'Pickup share unknown':'픽업 수량 미확인')}</span></strong>
    {row.parcelContents&&<small>{en?'Parcel contents at issue':'지급 시 소포 내용물'} · {row.parcelContents.itemCount} × {row.parcelContents.scuPerItem} SCU</small>}
    <span data-value="place">{placeName(row.from,n)}{row.pickupFacility?.[n] && ` · ${row.pickupFacility[n]}`} → {placeName(row.to,n)}{row.deliveryFacility?.[n] && ` · ${row.deliveryFacility[n]}`}</span></li>)}</ul>
    {Object.entries(job.reservations||{}).map(([id,scu])=><p key={id}>{placeName(id,n)} · {en?'Reserved delivery total':'배송 총량 예약'} {scu} {shipmentUnit(rows.filter(row=>row.to===id),en,scu)}</p>)}
    {job.hints?.filter(h=>!job.reservations?.[h.place]).map((h,i)=><p key={i}>{en?'Logged delivery goal':'로그 배송 목표'} · {h.cargo} {h.scu} SCU · {h.name||placeName(h.place,n)}</p>)}</details></>;
}
export function MissionConsole({draft:d,locale,change,receipts,locked,onReview,session,contractsOpen,onContractsOpen}:Props) {
  const t = (ko:string,en:string)=>locale==='en'?en:ko;
  const n = locale==='ko'?0:1;
  const [form,setForm] = useState<Job|null>(null);
  const manualEntry=useRef<HTMLDetailsElement>(null);
  const logInput=useRef<HTMLInputElement>(null);
  const editorHeading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    if(!form)return;
    editorHeading.current?.scrollIntoView({block:'nearest',behavior:'instant'});
    editorHeading.current?.focus({preventScroll:true});
  },[form?.id]);
  const [input,setInput]=useState(''),[pendingForms,setPendingForms]=useState<Job[]>([]);
  const [intakeError,setIntakeError]=useState('');
  async function reviewText(){
    try{const {textContracts}=await import('./contract-intake.mjs');const [first,...rest]=textContracts(input).filter(j=>!d.jobs.some(old=>old.id===j.id));
      if(!first){setIntakeError(t('새 계약이 없습니다.','No new contracts.'));return;}
      if(manualEntry.current)manualEntry.current.open=true;
      setForm(first);setPendingForms(rest);setIntakeError('');}
    catch(error){setIntakeError(String(error));}
  }
  const [reviewCargo,setReviewCargo]=useState(false);
  const edit = (patch:Partial<Draft>)=>change({...d,...patch,reviewed:false});
  const [sampleMode,setSampleMode]=useState<boolean|null>(null);
  const showLog = sampleMode===null ? receipts.phase!=='idle'||!d.received : !sampleMode;
  const {archive,scanned}=receipts;
  const appliedScreens=useRef(new Map<string,Frame[]>())
  // Keep already selected contracts in sync before the flight is launched.
  useEffect(()=>{
    if(locked||form||!d.jobs.length)return;
    let changed=false;
    const jobs=d.jobs.map(j=>{
      const latest=scanned.find(x=>x.id===j.id);
      let next=refreshSelectedReceipt(j,latest,receipts.phase==='loaded'&&!receipts.cached);
      const frames=archive.frames[j.id];
      const previous=appliedScreens.current.get(j.id);
      if(frames?.length&&latest?.signature===j.signature&&(latest?.state==='ready'||latest?.state==='incomplete')&&
        !(previous?.length===frames.length&&previous.every((f,i)=>f.key===frames[i]?.key))){
        appliedScreens.current.set(j.id,frames);
        if(next===j)next=withScreens(j,frames);
      }
      if(next===j||JSON.stringify(next)===JSON.stringify(j))return j;
      changed=true;return next;
    });
    if(changed)change({...d,jobs,reviewed:false});
  },[scanned,archive.frames,receipts.phase,receipts.cached,locked,form,d,change]);
  const inbox=showLog?scanned:(d.received?samples:[]);
  const sampleDismissed=useDismissedReceipts(true);
  const {dismissed,update:updateDismissed,failed:dismissFailed}=showLog?receipts.hiddenReceipts:sampleDismissed;
  const [showEnded,setShowEnded]=useState(false);
  const retained=inbox.filter(j=>!dismissed.has(j.id));
  const numbered=showLog?retained.filter(j=>j.state==='ready'||j.state==='incomplete'):[];
  const endedCount=retained.filter(j=>j.state==='ended').length;
  const incoming=retained.filter(j=>showEnded || j.state!=='ended');
  const cards=[...incoming.map(j=>d.jobs.find(old=>old.id===j.id && old.signature===j.signature)||j),...d.jobs.filter(j=>!inbox.some(c=>c.id===j.id))];
  const restorable=inbox.filter(j=>dismissed.has(j.id));
  const simple = d.partner==='operator';
  const allowUpperBounds=false;
  // A card, the selection summary and the launch button share the same evidence this render.
  const quantities=new Map<Job,ReturnType<typeof quantityPlan>>();
  function info(job:Job){
    const existing=quantities.get(job);
    if(existing)return existing;
    const result=quantityPlan(missionFor(job),allowUpperBounds);
    quantities.set(job,result);
    return result;
  }
  const eligible=(job:Job)=>routeReady(job);
  const [checked,setChecked]=useState<string[]>([]);
  const selectionKey=(j:Job)=>JSON.stringify([j.id,j.signature,j.reviewedReceipt]);
  const selectedCards=cards.filter(j=>checked.includes(selectionKey(j)));
  const canAdd=(j:Job)=>eligible(j) && !d.jobs.some(job=>job.id===j.id);
  const where = (p:Place)=>placeName(p,n);
  const routeJobs=d.jobs.filter(job=>{
    const live=job.signature?scanned.find(r=>r.id===job.id):undefined;
    return eligible(job)&&(!live||live.signature===job.signature&&live.state!=='ended'&&live.state!=='conflict');
  });
  const heldCount=d.jobs.length-routeJobs.length;
  const acceptedFreight=retained.filter(job=>job.state!=='ended'&&receiptCategory(job)==='freight');
  const routableFreight=acceptedFreight.filter(eligible);
  const awaitingStops=acceptedFreight.length-routableFreight.length;
  const unknownQuantity=routeJobs.some(j=>!info(j).ready||needsStopGuidance(j));
  const parcelRoute=routeJobs.some(j=>j.shipments.some(row=>row.parcelContents));
  const partialVolume=parcelRoute?routeJobs.some(j=>info(j).deliveries.some(g=>!g.confirmed)):unknownQuantity;
  const total=routeJobs.reduce((a,j)=>a+info(j).scu,0);
  const pay=routeJobs.reduce((a,j)=>a+(j.rewardUnknown?0:j.pay),0);
  const estimated=routeJobs.some(j=>info(j).certainty==='upper-bound');
  const cargoPreferences=useCargoPreferences();
  const activeShip=session?.run?.started&&!session.run.finished&&session.plan?.mode!=='simple'?session.plan?.ship:undefined;
  const hold=capacity(activeShip||draftCargoShip(d,cargoPreferences?.disabled[shipIdFor(d.ship)]));
  const [totals,setTotals]=useState<Record<string,string>>({});
  const [quickError,setQuickError]=useState('');
  const totalKey=(job:Job,place:string)=>JSON.stringify([job.id,job.signature,place]);
  function withPendingTotals(job:Job){
    if(simple)return job;
    let next=job;
    for(const place of new Set(job.shipments.map(r=>r.to).filter(Boolean))){
      const value=totals[totalKey(job,place)];
      if(value===undefined)continue;
      const amount=Number(value);
      if(!value.trim()||!Number.isSafeInteger(amount)||amount<=0)throw Error(t('배송 총량은 1 이상의 정수로 입력하세요.','Enter a positive whole-number delivery total.'));
      const live=job.signature?receipts.cards.find(c=>c.id===job.id):undefined;
      if(live && (live.signature!==job.signature||live.state==='ended'||live.state==='conflict'))throw Error(t('수신 기록이 바뀌었습니다. 해당 계약을 다시 확인하세요.','The receipt changed. Review this contract again.'));
      const source={...next,state:next.state||'incomplete'} as Job;
      // Changed totals invalidate that delivery's old box allocation, not other deliveries.
      const boxes={...reservationBoxes(next)};delete boxes[place];
      next=reviewReceipt(source,{...source,reservations:{...source.reservations,[place]:amount}},true,boxes);
    }
    return next;
  }
  function clearPending(job:Job){setTotals(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!job.shipments.some(r=>key===totalKey(job,r.to)))));}
  function applyTotals(job:Job){
    try{const next=withPendingTotals(job);receipts.saveCorrection(next);if(d.jobs.some(j=>j.id===job.id))edit({jobs:d.jobs.map(j=>j.id===next.id?next:j)});clearPending(job);setQuickError('');}
    catch(error){setQuickError((error as Error).message);}
  }
  function toggleJob(job:Job){
    if(locked||form)return;
    if(d.jobs.some(j=>j.id===job.id)){edit({jobs:d.jobs.filter(j=>j.id!==job.id)});return;}
    try{const next=withPendingTotals(job);if(!eligible(next))return;receipts.saveCorrection(next);clearPending(job);edit({jobs:[...d.jobs,next]});setQuickError('');}
    catch(error){setQuickError((error as Error).message);}
  }
  function calculate(stopsOnly=false,selection=routeJobs){
    try{const jobs=selection.map(withPendingTotals);if(!jobs.length||jobs.some(j=>!eligible(j)))throw Error(t('선택한 계약의 픽업지와 배송지를 확인하세요.','Check the selected contracts’ pickup and delivery locations.'));
      jobs.forEach(job=>receipts.saveCorrection(job));setTotals({});setQuickError('');onReview({...d,jobs,partner:stopsOnly?'operator':planningPartner(jobs,d.partner),partnerSelected:true,allowUpperBounds:false,reviewed:false});
    }catch(error){setQuickError((error as Error).message);}
  }
  function routeOnly(job:Job,preferSelectedPartner=false){
    if(locked)return;
    try{
      const live=job.signature?receipts.cards.find(card=>card.id===job.id):undefined;
      if(job.signature&&!live)throw Error(t('수신함에서 최신 계약을 다시 확인하세요.','Reopen the latest receipt.'));
      const corrected=job.signature?reviewReceipt(live,job,true,groupBoxes):job;
      const jobs=[...d.jobs.filter(old=>old.id!==job.id),corrected];
      if(jobs.some(item=>!routeReady(item)||item.shipments.some(row=>row.from===row.to)))
        throw Error(t('서로 다른 픽업지와 배송지를 선택하세요.','Choose distinct pickup and delivery locations.'));
      if(job.signature)receipts.saveCorrection(corrected);
      setForm(null);setPendingForms([]);setTotals({});setQuickError('');
      onReview({...d,jobs,partner:preferSelectedPartner?planningPartner(jobs,d.partner):'operator',partnerSelected:true,allowUpperBounds:false,reviewed:false});
    }catch(error){if(form)setFormError((error as Error).message);else setQuickError((error as Error).message);}

  }
  const newRow = ():Shipment=>({id:crypto.randomUUID(),cargo:['',''],from:d.start,to:'',scu:0});
  const editingReceipt=form?.state==='incomplete' || form?.state==='ready';
  const manifestJob=form && d.jobs.find(job=>job.id===form.id);
  const cargoOnly=!!manifestJob && form?.state==='ready';
  function dismiss(ids:string[]){
    if(form && !manifestJob && ids.includes(form.id))setForm(null);
    updateDismissed(ids);
    setChecked([]);
  }
  const [groupBoxes,setGroupBoxes]=useState<Record<string,BoxCounts>>({});
  const [gapSource,setGapSource]=useState<Job|null>(null);
  const [formError,setFormError]=useState('');
  function openReceipt(job:Job){
    const shipments=job.shipments.length?job.shipments:[{id:crypto.randomUUID(),cargo:['',''] as [string,string],from:'',to:'',scu:0}];
    setGapSource(job.signature&&job.state==='incomplete'?job:null);
    setGroupBoxes(reservationBoxes(job));
    setForm({...job,shipments});setFormError('');setPendingForms([]);
  }
  const quantityOptional=(row:Shipment)=>!!form?.reservations?.[row.to] || simple;
  const invalidRows=!!form && invalidCargo(form,n,quantityOptional);
  const [managing,setManaging]=useState(false);
  const manifestHeading=useRef<HTMLHeadingElement>(null);
  const gaps=gapSource?.id===form?.id&&editingReceipt?gapSource:null;
  const editor=form && <form className="manifest-editor" onSubmit={e=>{e.preventDefault(); if(invalidRows || locked)return;
        let saved={...form,title:form.title[n].trim()?form.title:form.shipments[0]!.cargo};
        if(editingReceipt){
          try{
            const live=form.signature?receipts.cards.find(c=>c.id===form.id):undefined;
            if(live && (live.signature!==form.signature || live.state==='ended' || live.state==='conflict'))
              throw Error(t('수신 기록이 바뀌었습니다. 수신함에서 다시 확인하세요.','The receipt changed. Review it in the inbox.'));
            saved=reviewReceipt(manifestJob || live,saved,simple,groupBoxes);
          }
          catch(error){setFormError((error as Error).message);return;}
        }
        setFormError('');
        if(editingReceipt){
          if(saved.signature)receipts.saveCorrection(saved);
          if(!gaps&&!d.jobs.some(j=>j.id===saved.id)){setForm(null);return;}
        }
        edit({jobs:d.jobs.some(j=>j.id===form.id)?d.jobs.map(j=>j.id===form.id?saved:j):[...d.jobs,saved]});setForm(pendingForms[0]||null);setPendingForms(pendingForms.slice(1))}}>
        {gaps?<><ReceiptGaps form={form} source={gaps} setForm={setForm} locale={locale}/>
          <button type="button" onClick={()=>setGapSource(null)}>{t('전체 항목 수정','Edit all fields')}</button></>:<ContractFields form={form} setForm={setForm} locale={locale} cargoOnly={cargoOnly} quantityOptional={quantityOptional}/>}
        {!editingReceipt&&<DeliveryTotalFields form={form} setForm={setForm} locale={locale}/>}
        {editingReceipt && (!cargoOnly || Object.keys(manifestJob?.reservations||{}).length>0) && [...new Set(form.shipments.map(r=>r.to).filter(Boolean))].filter(id=>!gaps||gaps.shipments.some(row=>row.to===id&&!row.scu&&!gaps.reservations?.[id])||form.shipments.some(row=>row.to===id&&!row.scu&&!form.reservations?.[id])).map(id=><label key={id}>{where(id)} · {t('배송 총량 (선택)','Delivery total (optional)')} {shipmentUnit(form.shipments.filter(row=>row.to===id),!!n)}
          <input type="number" min="1" value={form.reservations?.[id]??''} onChange={e=>{
            const totals={...form.reservations};if(e.target.value)totals[id]=Number(e.target.value);else delete totals[id];
            setForm({...form,reservations:totals});
          }}/></label>)}
        {editingReceipt&&!gaps&&Object.entries(form.reservations||{}).filter(([place])=>form.shipments.filter(r=>r.to===place && !r.scu).length>1).map(([place,total])=>
          <fieldset key={place}><legend>{where(place)} · {t('배송 총량의 상자 규격','Containers for delivery total')} ({total} {shipmentUnit(form.shipments.filter(row=>row.to===place),!!n,total)})</legend>
            <BoxInputs boxes={groupBoxes[place]} onChange={boxes=>setGroupBoxes({...groupBoxes,[place]:boxes})}/>
          </fieldset>)}
        {editingReceipt&&formError&&<p role="alert">{translateError(formError,locale==='en','Could not update the contract. Check the details and try again.')}</p>}
        <div>{!cargoOnly&&!gaps&&<button type="button" onClick={()=>setForm({...form,shipments:[...form.shipments,newRow()]})}>{t('+ 운송 항목','+ Shipment')}</button>} <button type="submit" disabled={invalidRows}>{cargoOnly?t('화물 수정 저장','Save cargo changes'):gaps&&!manifestJob?t('저장하고 이번 운송에 추가','Save and select'):editingReceipt?t('보완한 카드 저장','Save card details'):t('계약 저장','Save contract')}</button>{(editingReceipt||!simple)&&routeReady(form)&&(!info(form).ready||!!gaps)&&<button type="button" onClick={()=>routeOnly(form,!!gaps&&!invalidRows)}>{gaps&&!invalidRows?t('보완하고 경로 계산','Save and plan route'):t('총 SCU 입력 없이 경로만 계속','Continue route without total SCU')}</button>} <button type="button" onClick={()=>{setForm(null);setPendingForms([]);}}>{t('취소','Cancel')}</button></div>
      </form>;
  const stepTitle=useRef<HTMLHeadingElement>(null);
  const lastStep=useRef(contractsOpen);
  useEffect(()=>{
    if(lastStep.current!==contractsOpen){
      lastStep.current=contractsOpen;
      stepTitle.current?.focus({preventScroll:true});
      stepTitle.current?.scrollIntoView({block:'nearest'});
    }
  },[contractsOpen]);
  const customShip=d.customShip?.id===d.ship?d.customShip:undefined;
  const currentShipName=customShip?.name??shipName(d.ship);
  const currentCapacity=customShip?customShip.grids.reduce((total,grid)=>total+grid.w*grid.h*grid.l,0):ships[d.ship];
  return <section className="manifest flight-manifest mission-screen">
    <header className="dispatch-header">
      <h1 ref={stepTitle} tabIndex={-1}>{contractsOpen?t('운송 계약','Freight contracts'):t('운항 준비','Flight setup')}</h1>
      <div className="dispatch-tools">
        {receipts.boarded&&<span className="boarded-craft" aria-live="polite">{t('탑승 중','On board')} · {locale==='ko'?receipts.boarded.ko:receipts.boarded.name}</span>}
        {contractsOpen&&<button type="button" className="dispatch-back" disabled={locked||!!form} onClick={()=>onContractsOpen(false)}>{t('← 운항 준비','← Flight setup')}</button>}
        <button type="button" popoverTarget="mission-backups">{t('백업·복원','Backup & restore')}</button>
      </div>
    </header>
    {showLog && receipts.phase==='loaded' && !receipts.cached && (receipts.source==='companion'||receipts.source==='browser') && acceptedFreight.length>0 &&
      <ReceivedFreightRoute jobs={acceptedFreight} draft={d} en={locale==='en'} locked={locked||!!form}
        open={jobs=>onReview({...d,jobs,partner:'operator',partnerSelected:true,allowUpperBounds:false,reviewed:false})}/>}
    <fieldset disabled={locked} className="dispatch-controls" aria-label={contractsOpen?t('운송 계약','Freight contracts'):t('운항 준비','Flight setup')}>
    <div hidden={contractsOpen} className="dispatch-setup">
      <div className="dispatch-ship">
        <ShipThumbnail id={d.ship} name={currentShipName} en={locale==='en'}/>
        <ShipPlate name={currentShipName} capacity={currentCapacity} capacityLabel={t('총 적재 용량','Cargo capacity')}/>
      </div>
      <div className="mission-preflight">
        <ShipSelect locale={locale} value={d.ship} onChange={id=>edit({ship:id})} options={[...(d.customShip?.id===d.ship&&!ships[d.ship]?[{id:d.customShip.id,name:d.customShip.name,capacity:d.customShip.grids.reduce((sum,g)=>sum+g.w*g.h*g.l,0)}]:[]),...Object.keys(ships).map(id=>({id,name:shipName(id),capacity:ships[id]!}))]}/>
        <label><input type="checkbox" checked={!d.manualDeparture} onChange={e=>edit({manualDeparture:!e.target.checked})}/>{t('내 위치에서 출발','Depart from my position')}</label>
        {!d.manualDeparture&&receipts.routeOrigin?<span>{t('함선 좌표 수신 중','Receiving flight coordinates')} · {receipts.routeOrigin.system}</span>:
          <PortSearch locale={locale} label={!d.manualDeparture?t('출발지 직접 선택','Choose departure manually'):t('출발지','Departure')} value={d.start} onSelect={start=>edit({start,manualDeparture:true})}/>}

        <label>{t('경로 계산 방식','Route planning')}<select aria-label={t('경로 계산 방식','Route planning')} value={d.partner} onChange={e=>edit({partner:e.target.value as Draft['partner']})}><option value="operator">{t('거점 방문 순서','Visit order')}</option><option value="navigator">{t('방문 순서와 적재 배치','Visit order and stowage')}</option></select></label>
        <p className="mission-partner-note">{simple?t('적재는 직접 · 같은 행성권에서 픽업한 뒤 배송합니다.','Load cargo yourself · Pick up within one region, then deliver.'):t('픽업을 묶고, 각 구간의 적재 가능 여부까지 계산합니다.','Batch pickups and check cargo fit at every stop.')}</p>
        <button type="button" className="dispatch-next" onClick={()=>{
          if(!d.partnerSelected)edit({partnerSelected:true,allowUpperBounds:false});
          onContractsOpen(true);
        }}>{t('다음 · 계약 불러오기','Next · Import contracts')} →</button>
      </div>
    </div>
    <div hidden={!contractsOpen} className="dispatch-contracts">
    <ContractScreenReader jobs={scanned} liveJobs={receipts.liveCards} en={locale==='en'} locked={locked||!!form} frames={archive.frames} attach={archive.attach}/>
    {archive.syncPending&&<p role="status">{t('원본 저장됨 · 네비게이션 동기화 재시도 중','Original saved · retrying Navigator sync')}</p>}
    {archive.error&&<p role="status">{t('계약 원본 저장소를 열 수 없습니다. 브라우저 저장 공간을 확인하세요.','Contract originals are unavailable. Check browser storage.')}</p>}
    <details className="dispatch-intake" open={cards.length===0}>
      <summary>{t('계약 가져오기', 'Import contracts')}</summary>
      <section className="mission-intake" aria-label={t('계약 가져오기', 'Import contracts')}>
      <div className="mission-source-grid">
        <div hidden={!!session?.run?.started&&!session.run.finished} className="mission-source receipt-import"><h3>Game.log</h3><p>{t('수주한 계약을 로그에서 가져옵니다.','Read your accepted contracts from the game log.')}</p>
          <input hidden ref={logInput} type="file" accept=".log" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file){setChecked([]);setSampleMode(false);receipts.read(file);}}}/>
          <div className="source-actions"><button type="button" disabled={!!form} aria-pressed={receipts.source==='companion'} onClick={()=>{setSampleMode(false);if(receipts.source==='companion')receipts.stopWatching();else receipts.connectCompanion();}}>{receipts.source==='companion'?t('앱 연결 중지','Disconnect app'):t('네비게이션 연결','Connect STAM Navigation')}</button>
          <button type="button" disabled={!!form} onClick={()=>logInput.current?.click()}>{t('Game.log 선택','Choose Game.log')}</button>
          {receipts.canWatch&&<button type="button" disabled={!!form} aria-pressed={receipts.source==='browser'&&receipts.watching} onClick={()=>{if(receipts.source==='browser'&&receipts.watching)receipts.stopWatching();else{setSampleMode(false);void receipts.follow();}}}>{receipts.source==='browser'&&receipts.watching?t('파일 감시 중지','Stop file watching'):t('브라우저로 감시','Watch in browser')}</button>}</div>
          {receipts.source==='companion'&&<small role="status">{receipts.connection==='watching'?t('앱 자동 수신 중','Receiving from app'):receipts.connection==='catching-up'?t('앱에서 로그를 읽고 있습니다.','App is reading the log.'):receipts.connection==='waiting-file'?t('앱 연결됨 · 게임 로그 생성 대기','App connected · Waiting for Game.log'):receipts.connection==='error'?t('앱 연결을 확인하세요. 이전 수신 기록은 유지됩니다.','Check the app connection. Previous receipts are retained.'):t('네비게이션를 실행하세요. 실행하면 자동 연결됩니다.','Start STAM Navigation to connect automatically.')}</small>}
        </div>
        <div className="mission-source mission-source-shot"><h3>{t('스크린샷 자동 인식','Screenshot recognition')}</h3><p>{t('OCR로 읽은 내용을 확인·수정한 뒤 추가합니다.','Review and correct the OCR result before adding it.')}</p>
          <ScreenshotIntake locale={locale} locked={locked||!!form} simple={simple} jobs={d.jobs} onAdd={job=>edit({jobs:[...d.jobs,job]})} onRouteOnly={routeOnly}/>
        </div>
        <div className="mission-source"><h3>{t('직접 입력','Manual entry')}</h3><p>{t('새 계약을 작성하거나 계약 원문을 가져옵니다.','Create a contract or import its original text.')}</p>
          <div className="source-actions"><button type="button" disabled={!!form} onClick={()=>setForm({id:crypto.randomUUID(),title:['',''],shipments:[newRow()],pay:0,rewardUnknown:true})}>{t('+ 직접 입력','+ Manual entry')}</button>
          <button type="button" disabled={!!form} aria-controls="mission-text-import" onClick={()=>{if(manualEntry.current){manualEntry.current.open=!manualEntry.current.open;if(manualEntry.current.open)manualEntry.current.querySelector('textarea')?.focus();}}}>{t('텍스트 가져오기','Import text')}</button></div>
        </div>
      </div>
      <div className="mission-source-footer"><p role="status">{showLog?(receipts.phase==='reading'?t('로그를 읽고 있습니다.','Reading log…'):receipts.phase==='mixed'?t('여러 플레이어의 기록이 섞였습니다. 현재 Game.log를 선택하세요.','Mixed players. Select the current Game.log.'):receipts.phase==='error'&&receipts.fileUnavailable?t('선택한 파일을 읽는 동안 파일이 변경됐거나 접근할 수 없었습니다. Game.log 사본을 선택하세요.','The selected file changed or could not be accessed during reading. Select a copy of Game.log.'):receipts.phase==='error'?t('로그를 읽지 못했습니다. 이전 수신 기록은 유지됩니다.','Could not read log. Previous receipts are retained.'):receipts.phase==='loaded'?(receipts.cached?t(`저장된 수신 계약 ${receipts.cards.length}건 · 로그 미연결`,`${receipts.cards.length} saved receipts · Log not connected`):t(`수신 계약 ${receipts.cards.length}건`,`${receipts.cards.length} received contracts`)):''):t('예시 계약을 보고 사용법을 확인할 수 있습니다.','Try sample contracts to explore the flow.')}</p>
        <div className="source-actions"><button type="button" disabled={!!form} onClick={()=>{setSampleMode(true);edit({received:true});}}>{t('예시 계약 보기','Show sample contracts')}</button>
        {showLog&&receipts.phase!=='idle'&&<small>{t('수신함과 저장한 보완 내용은 이 탭에서만 보관됩니다. 네비게이션는 새로고침 후에도 자동 연결됩니다.','Receipts and saved corrections stay in this tab only. STAM Navigation reconnects after reloading.')}</small>}
        {receipts.storageError&&<p role="alert">{receipts.storageError==='restore'?t('저장된 수신함을 읽지 못했습니다. 로그를 다시 선택하세요. 선택한 운항 계약은 유지됩니다.','Could not restore this tab’s inbox. Select the log again. Selected flight contracts are retained.'):t('수신함을 이 탭에 저장하지 못했습니다. 현재 내용은 화면에 유지되지만 새로고침하면 마지막 저장 상태로 돌아갑니다.','Could not save this tab’s inbox. Current receipts remain on screen; reloading restores the last saved state.')}</p>}
        {!showLog&&receipts.phase!=='idle'&&<button type="button" disabled={!!form} onClick={()=>setSampleMode(false)}>{t('읽은 로그 보기','View log receipts')}</button>}</div>
      </div>
      <details ref={manualEntry} id="mission-text-import" className="manifest-intake manual-entry"><summary>{t('계약 원문 가져오기','Import contract text')}</summary>
        <label>{t('계약 원문','Contract text')}<textarea rows={4} value={input} onChange={e=>setInput(e.target.value)}/></label>
        <button type="button" disabled={!input.trim()||!!form} onClick={()=>void reviewText()}>{t('읽은 계약 검토','Review parsed contracts')}</button>
        {intakeError&&<p role="alert">{intakeError}</p>}
      </details>
    </section>
    </details>
    {form&&<section className="mission-contract-editor" aria-labelledby="mission-editor-title"><h2 id="mission-editor-title" ref={editorHeading} tabIndex={-1}>{editingReceipt||manifestJob?t('계약 내용 수정','Edit contract details'):t('읽은 계약 확인 · 직접 입력','Review or enter contract')}</h2>{editor}</section>}
    <div className="manifest-cols">
    <section className="manifest-work manifest-inbox" aria-labelledby="mission-inbox-title">
      <header className="inbox-header"><div className="manifest-head"><InterfaceGlyph kind="mission"/><div><h2 id="mission-inbox-title">{t('받은 계약', 'Contract inbox')}</h2></div></div><span className="mission-count">{cards.length} {t('건','contracts')}</span></header>
      <div className="mission-toolbar">
        <button type="button" disabled={!!form||!cards.some(canAdd)} onClick={()=>edit({jobs:[...d.jobs,...cards.filter(canAdd)]})}>{t('선택 가능한 계약 모두 선택','Select available')}</button>
        <button type="button" disabled={!!form||!d.jobs.length} onClick={()=>edit({jobs:[]})}>{t('선택 해제','Clear selection')}</button>
      </div>
      <p className="quantity-guide">{simple?t('수량을 몰라도 픽업지와 배송지가 확인되면 경로를 짤 수 있습니다. 적재 공간은 계산하지 않습니다.','Known pickup and delivery locations are enough for route guidance. Cargo fit is not checked.'):t('배송지별 총 SCU를 알면 적재까지 계산합니다. 입력 없이 계속하면 네비게이션이 경로만 안내합니다.','Known delivery totals enable cargo planning. Continue without totals for stop-by-stop guidance.')}</p>
      {cards.length>0&&<div className="receipt-grid">{cards.map(j=>{
        const ordinal=numbered.findIndex(r=>r.id===j.id)+1;
        const added=d.jobs.some(job=>job.id===j.id),q=info(j),key=selectionKey(j);
        const goods=[...new Set(j.shipments.map(row=>row.cargo[n]).filter(Boolean))];
        const titleIsGoods=goods.length===1&&goods[0]===j.title[n];
        const stateLabel={parcel:t('지급 시 소포 내용물 확인 · 격자 배치 미확인','Parcel contents at issue · Grid layout unknown'),boxes:t('상자 구성 확인','Known containers'),quantity:t('총량 확인 · 배치 예상','Known total · Estimated boxes'),'upper-bound':t('최대치 기준 · 실제 수량 미확인','Upper bound · Actual unknown'),unavailable:t('수량 미확인','Quantity unknown')}[q.certainty];
        const blocked=j.state==='ended'||j.state==='conflict'||!routeReady(j);
        return <article className="receipt-card" data-state={added?'checked':'new'} key={j.id} onClick={event=>{if((event.target as Element).closest('button,input,label,select,summary,details,a')||locked||form)return;if(!managing&&!added&&!eligible(j)&&j.state==='incomplete')openReceipt(j);else toggleJob(j);}}>
          <label className="receipt-select"><span className="receipt-top"><span>{ordinal>0&&(n?'#'+ordinal+' · ':ordinal+'번 · ')}{j.state==='ended'?t('종료된 계약','Ended'):j.state==='conflict'?t('기록 충돌','Conflicting records'):added?t('선택됨','Selected'):t('수신 계약','Received')}</span><input type="checkbox" disabled={!!form||(!managing&&!added&&!eligible(j))} checked={managing?checked.includes(key):added} aria-label={j.title[n]+' · '+t('계약 선택','Select contract')} onChange={e=>managing?setChecked(e.target.checked?[...checked,key]:checked.filter(id=>id!==key)):toggleJob(j)}/></span><strong data-value={titleIsGoods?'goods':undefined}>{j.title[n]}{!titleIsGoods&&goods.length>0&&<small className="receipt-goods" data-value="goods" title={goods.join(' · ')}>{goods.join(' · ')}</small>}</strong></label>
          <span className="certainty" data-certainty={q.certainty}>{j.signature?receiptRouteLabel(j,!!n):stateLabel}</span>{needsStopGuidance(j)&&<p>{t('로그에서 확인된 거점 경로','Route through observed stops')} · {j.observedStops!.pickup.map(p=>where(p)).join(' / ')} → {j.observedStops!.dropoff.map(p=>where(p)).join(' / ')}</p>}{j.signature&&j.state==='incomplete'&&!routeReady(j)&&receiptCategory(j)==='freight'&&<p>{missingStopPrompt(j,!!n)}</p>}<JobDetails job={j} locale={locale}/><MissionReference job={j} locale={locale}/><ScreenOriginals frames={archive.frames[j.id]||[]} en={locale==='en'}/>
          {!simple&&!blocked&&q.deliveries.some(group=>group.unknown)&&<details className="receipt-quantities"><summary>{t('배송 수량 입력','Enter delivery quantity')}</summary><div className="quick-totals">{[...new Set(j.shipments.filter(r=>!shipmentScu(r)||j.reservations?.[r.to]).map(r=>r.to))].map(place=>{
            const group=q.deliveries.find(g=>g.id===missionFor({...j,shipments:j.shipments.filter(r=>r.to===place),mission:undefined}).cargo[0]?.dropoffId);
            return <label key={place}>{where(place)}<span>{t('배송 총량','Delivery total')} · {shipmentUnit(j.shipments.filter(row=>row.to===place),!!n)}{group&&!group.confirmed&&group.total>0?' / '+t('최대 ','max ')+group.total:''}</span><input type="number" min="1" step="1" aria-label={j.title[n]+' · '+where(place)+' · '+shipmentUnit(j.shipments.filter(row=>row.to===place),!!n)} placeholder={t('실제 총량 입력','Actual total')} value={totals[totalKey(j,place)]??j.reservations?.[place]??''} onChange={e=>{setQuickError('');setTotals(old=>({...old,[totalKey(j,place)]:e.target.value}));}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyTotals(j);}}}/></label>;
          })}<button type="button" disabled={!!form||!j.shipments.some(r=>totals[totalKey(j,r.to)]!==undefined)} onClick={()=>applyTotals(j)}>{t('수량 반영','Apply totals')}</button><small>{t('픽업별 분배를 몰라도 배송 총량을 한 번만 예약합니다.','One reservation per delivery, even when pickup shares are unknown.')}</small></div></details>}
          <footer className="receipt-bottom"><b data-value="quantity">{q.scu>0?`${q.scu} ${shipmentUnit(j.shipments,!!n,q.scu)}${q.certainty==='upper-bound'?t(' 예상',' est.'):''}`:t('총량 미확인','Total unknown')}</b><span data-value="price">{j.rewardUnknown?t('보상 미확인','Reward unknown'):`${j.pay.toLocaleString()} aUEC`}</span><button type="button" className="receipt-correct" disabled={!!form||j.state==='ended'||j.state==='conflict'} onClick={()=>openReceipt(j)}>{j.signature&&j.state==='incomplete'?t('누락 항목 보완','Fill missing details'):t('상세 · 수정','Details · Edit')}</button>{managing&&<button type="button" onClick={()=>dismiss([j.id])}>{t('삭제','Delete')}</button>}</footer>
        </article>;
      })}</div>}
      {!cards.length&&<div className="mission-empty"><InterfaceGlyph kind="mission"/><h3>{t('받은 계약을 이곳에 모읍니다','Your contracts arrive here')}</h3><button type="button" onClick={event=>{const intake=event.currentTarget.closest('.dispatch-contracts')?.querySelector<HTMLDetailsElement>('.dispatch-intake');if(intake){intake.open=true;intake.querySelector<HTMLElement>('summary')?.focus();}}}>{t('첫 계약 가져오기', 'Import your first contract')}</button></div>}
      {quickError&&<p className="mission-error" role="alert">{translateError(quickError,locale==='en','Could not update the contract. Check the details and try again.')}</p>}
      {dismissFailed&&<p role="alert">{t('수신함 정리를 저장하지 못했습니다.','Could not save inbox changes.')}</p>}
      {!!inbox.length&&<details className="manifest-intake receipt-manage" onToggle={e=>{setManaging(e.currentTarget.open);setChecked([]);}}><summary>{t('수신함 정리','Manage inbox')}</summary><div className="receipt-tools"><button type="button" disabled={!selectedCards.length} onClick={()=>dismiss(selectedCards.map(j=>j.id))}>{t('선택 삭제','Delete selected')}</button><button type="button" disabled={!retained.length} onClick={()=>dismiss(retained.map(j=>j.id))}>{t('수신함 비우기','Clear inbox')}</button>{!!restorable.length&&<button type="button" onClick={()=>updateDismissed(restorable.map(j=>j.id),true)}>{t('삭제 카드 복원','Restore cards')} ({restorable.length})</button>}{!!endedCount&&<button type="button" aria-pressed={showEnded} onClick={()=>setShowEnded(!showEnded)}>{t('종료된 계약 보기','Show ended contracts')} ({endedCount})</button>}</div></details>}
    </section>
    <aside className="manifest-summary" aria-labelledby="mission-flight-title"><h2 id="mission-flight-title" ref={manifestHeading} tabIndex={-1}>{t('이번 운송','This flight')}</h2>{!d.jobs.length && <div className="selection-count">0 <span>{t('개 계약 선택','contracts selected')}</span></div>}
      {d.jobs.length>0 && <details className="manifest-selection"><summary>{d.jobs.length} {t('개 계약 선택','contracts selected')}</summary>
        <div className="selected-contracts">{d.jobs.map(j=><div className="manifest-row" key={j.id}><div><b>{j.title[n]}</b><span data-value="quantity">{info(j).scu||'—'} {shipmentUnit(j.shipments,!!n,info(j).scu)}{info(j).certainty==='upper-bound'?t(' 예상',' est.'):''}</span></div><button type="button" aria-label={j.title[n]+' '+t('선택 해제','Deselect')} disabled={!!form} onClick={()=>toggleJob(j)}>−</button></div>)}</div>
      </details>}
      <dl><dt>{t('총 운송량','Total freight')}</dt><dd data-value="quantity">{total} {shipmentUnit(routeJobs.flatMap(job=>job.shipments),!!n,total)}{estimated?t(' 예상',' est.'):partialVolume?t(' 확인분',' known'):''}</dd>{!simple&&<><dt>{t('사용 가능한 적재 용량','Available cargo capacity')}</dt><dd data-value="quantity">{hold} SCU</dd></>}<dt>{t('입력된 보상 합계','Entered rewards')}</dt><dd data-value="price">{pay.toLocaleString()} aUEC</dd></dl>
      {d.jobs.some(j=>j.rewardUnknown)&&<p>{t('보상 미확인 계약은 합계에서 제외됩니다.','Unknown rewards are excluded.')}</p>}
      <p className="mission-summary-note">{simple?t('적재는 직접 관리합니다. 거점 방문 순서만 계산합니다.','Manage cargo yourself. Only the visit order is calculated.'):parcelRoute?t('지급 시 소포 내용량으로 경로를 계산합니다. 소포의 격자 배치는 미확인입니다.','The route uses parcel contents at issue. The grid arrangement is unknown.'):unknownQuantity?t('총 SCU를 입력하지 않고 계산하면 거점 경로 안내로 전환합니다.','Continue without total SCU to use stop-by-stop guidance.'):t('총 운송량은 동시에 싣는 양과 다릅니다. 각 구간의 공간과 상자 배치를 함께 확인합니다.','Total freight differs from peak load. Every leg is checked for capacity and box fit.')}</p>
      {!simple&&!unknownQuantity&&routeJobs.length>0&&<button type="button" disabled={locked||!!form} onClick={()=>calculate(true)}>{t('픽업·배송 경로만 계산','Plan stops only')}</button>}
      {heldCount>0&&<p role="status">{t(`선택한 계약 중 ${heldCount}건은 수신 기록을 다시 확인해야 합니다. 경로에는 준비된 ${routeJobs.length}건만 포함됩니다.`,`Review ${heldCount} selected receipts. Only the ${routeJobs.length} ready contracts will be routed.`)}</p>}
      {showLog&&receipts.phase==='loaded'&&!receipts.cached&&acceptedFreight.length>0&&<>
        <button type="button" disabled={locked||!!form||heldCount>0||!routableFreight.length} onClick={()=>{
          const jobs=new Map(routeJobs.map(job=>[job.id,job]));
          for(const job of routableFreight)if(!jobs.has(job.id))jobs.set(job.id,job);
          calculate(false,[...jobs.values()]);
        }}>{awaitingStops?t(`경로 가능한 수신 계약 ${routableFreight.length}건 계산`,`Plan ${routableFreight.length} routable receipts`):t(`수신 운송 계약 전체 ${routableFreight.length}건 경로 계산`,`Plan all ${routableFreight.length} received freight contracts`)}</button>
        {awaitingStops>0&&<p role="status">{t(`${awaitingStops}건은 픽업·배송지 또는 계약 기록 확인이 필요합니다.`,`${awaitingStops} receipts need a stop or contract check.`)}</p>}
      </>}
      <button type="button" className="manifest-primary dispatch-launch" disabled={!routeJobs.length||!!form} onClick={()=>calculate()}><InterfaceGlyph kind="map"/><span>{form?t('편집을 마쳐 주세요','Finish editing'):simple||unknownQuantity?t('선택한 계약으로 경로 계산','Plan selected route'):t('선택한 계약으로 경로·적재 계산','Plan route & cargo')}</span><b aria-hidden="true">↗</b></button>
      {!simple&&<button type="button" className="cargo-review-toggle" aria-expanded={reviewCargo} onClick={()=>setReviewCargo(!reviewCargo)}>{t('적재 상세 열기','Open cargo details')}</button>}
    </aside></div>{!simple&&reviewCargo&&<div className="departure-cargo-review"><CargoPanel draft={d} locale={locale} session={session}/></div>}
    </div>
    </fieldset>
  </section>;
}

export function TrialBrief({draft:d,locale,operations=false}:{draft:Draft;locale:Locale;operations?:boolean}) {
  const n=locale==='ko'?0:1, en=locale==='en';
  const stops=itinerary(d);
  const [cargoOpen,setCargoOpen]=useState(false);
  return <section className="trial-brief"><small>{operations?'OPERATIONS':'DEPARTURE BRIEF'}</small>
    <h2>{operations?(en?'First stop':'첫 거점 작업'):(en?'Planned calls':'이번 운송의 방문 순서')}</h2>
    <ol>{(operations?stops.slice(0,1):stops).map((s,i)=><li key={i}><b>{placeName(s.place,n)}</b>
      {s.tasks.length?s.tasks.map(({load,job,shipment})=><span className="trial-task" key={job.id+':'+shipment.id+':'+load}>
        {load?(en?'Load ':'픽업 '):(en?'Unload ':'배송 ')}{shipment.cargo[n]} {shipment.scu?shipment.scu+' '+shipmentUnit([shipment],en,shipment.scu):(en?'· share unknown':'· 분배 미확인')} · {job.title[n]}
        {load?' → ':' ← '}{placeName(load?shipment.to:shipment.from,n)}</span>):<span>{en?'Depart':'출발'}</span>}
      {[...new Set(s.tasks.filter(task=>!task.load&&task.job.reservations?.[s.place]).map(task=>task.job))].map(job=><span key={job.id}>{job.title[n]} · {en?'Delivery total':'배송 총량'} {job.reservations?.[s.place]} {shipmentUnit(job.shipments.filter(row=>row.to===s.place),en,job.reservations?.[s.place])}</span>)}</li>)}</ol>
    {!operations&&d.partner==='navigator'&&<><button className="cargo-review-toggle" aria-expanded={cargoOpen} onClick={()=>setCargoOpen(!cargoOpen)}>{en?'Review cargo in 3D':'적재 3D 검토'}</button>{cargoOpen&&<CargoPanel draft={d} locale={locale}/>}</>}
    <div><a href={'#/mission?lang='+locale}>{en?'Edit manifest':'계약 수정'}</a>{!operations&&<a className="manifest-primary" href={'#/operations?lang='+locale}>{en?'Open control console':'관제 콘솔로'} →</a>}</div>
  </section>;
}
