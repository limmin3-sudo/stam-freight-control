import navigationFleet from '../../../data/navigation-names.json';
import koreanJokes from '../../../desktop/voices/navigation-chatter-ko.json';
import englishJokes from '../../../desktop/voices/navigation-chatter-en.json';
import {shipLabel} from './ship-catalogue';
import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Locale} from './navigation';
import type {Visit} from './flight-types';
import type {useFlight} from './use-flight';
import type {CompanionSummary,createCompanionDock} from './CompanionDisplay';
import {useCompanionLink} from './use-companion-link';
import {useTradeView} from './use-trade-view';
import {useTradeSuite} from './use-trade-suite';
import {navigatorPlanId,expeditionSummary,remainingSaleGoal,type SuiteCommand} from './trade-expedition';
import {loadMarket,marketWithRecentQuotes,refreshCommodity} from './market-reference';
import type {MarketSnapshot} from './trade-data';
import {tradeLabel} from './trade-labels';
import {tradeCompanion} from './trade-companion';
import {resolveTradeTerminal} from './trade-navigation.mjs';
import {receiptCategory,missingFields,cardDescription} from '../../../integration/log/read-assist.mjs';
import {saleOffers,remainingBuyers,remainingBuyerLabel} from './copilot-market';
import {useObservations} from './TradeFieldReports';
import {priceAnswer,type MarketReply,type SpokenQuote} from './companion-guidance';
import {jobVolume,placeName,routeReady,shipIdFor} from './mission-trial';
import {planningPartner} from './partner-policy';
import {canonicalPlace} from './flight-engine.mjs';
import {findPorts} from './port-search.mjs';
import {applyWord,cancelWord,cargoRoom,changeStops,contractMatches,normalized} from './copilot-navigation';
import {listedPlaceChoice,quantityPlaceNames,receiptVoiceHints,fillSpokenReceipt,isReceiptRemoval,receiptNumber,receiptQuantityEdit,receiptAddress,revisedReceiptQuantity,type ReceiptConversation} from './spoken-receipt';
import {receiptEvidence} from './receipt-cache';
import {contractFields,readContractFields,spokenJob,spokenScu,startsSpokenContract,type ContractFields} from './spoken-contract';
import {currentLocationData,currentLocationPoint} from './personal-locations.mjs';
import './flight-copilot.css';
import {businessWords,changesRouteReply,jokeOfferKo,jokeOfferEn,priceRequest,routeReply,routeRequest,wantsJoke} from './navigation-requests';

import {shipImageRecord} from './ship-image';

import {navigationQuestion} from './navigation-question';
type ManualEntry={stamp:string;until:number;fields:ContractFields;expected?:keyof ContractFields;ids:Partial<Record<'from'|'to',string>>;scope?:{field:'from'|'to';id:string};airport?:'from'|'to';airportQuestion?:'from'|'to'};
type ReceiptEntry={id:string;evidence:string;view:string;until:number;draft:ReceiptConversation;quantityPrompt?:string;placePrompt?:{id:string;names:string[]};reviewQuantity?:boolean;revising?:'row'|'manifest'};
const confirmReadback=(s:string)=>/^(?:맞아|맞아요|맞습니다|정확해|correct|yes)[.!? ]*$/i.test(s.trim());
const reviseReadback=/^(?:아니요|아니야|아니|정정|no\b|correction\b)[\s,，.!:]*/i;
type Proposal={routeList?:boolean;receipt?:ReceiptEntry;id:string;label:string;stamp:string;expires:number;apply:()=>void|Promise<unknown>;undo?:()=>void|Promise<unknown>};
type Choice={label:string;choose:()=>string|Promise<string>};
type Props={downloadUrl:string;flight:ReturnType<typeof useFlight>;locale:Locale;dock:ReturnType<typeof createCompanionDock>};
export function CopilotStation({flight,locale,dock,downloadUrl}:Props){
 const en=locale==='en',t=(ko:string,eng:string)=>en?eng:ko,name=(id:string)=>placeName(id,en?1:0);
 const [enabled,setEnabled]=useTradeView('companion-enabled',true,true),store=useTradeSuite();
 const [social,setSocial]=useTradeView('navigation-chatter',true,true);
 const [shipQuery,setShipQuery]=useState('');
 const findShip=shipQuery.trim().toLowerCase();
 const fleetHits=findShip?navigationFleet.ships.filter(ship=>[ship.name,ship.ko,...ship.aliases].some(v=>v.toLowerCase().includes(findShip))):[];
 const socialBags=useRef<Record<string,typeof koreanJokes>>({});
 const jokeContext=useRef({offer:0,last:0});
 const quoteContext=useRef<{id?:number;side?:'buy'|'sell'|'both';amount?:number;until:number}|null>(null);
 useEffect(()=>{jokeContext.current={offer:0,last:0};quoteContext.current=null;},[locale,store.owner,social]);
 const [input,setInput]=useState(''),[answer,setAnswer]=useState(''),[market,setMarket]=useState<MarketSnapshot|null>(null);
 const [pending,setPending]=useState<Proposal|null>(null),pendingRef=useRef<Proposal|null>(null);
 const [choices,setChoices]=useState<Choice[]>([]),choiceRef=useRef<{rows:Choice[];stamp:string}|null>(null);
 const manual=useRef<ManualEntry|null>(null);
 const undoRef=useRef<{undo?:Proposal['undo'];quick?:boolean}|null>(null),generation=useRef(0),dialog=useRef<HTMLDialogElement>(null);
 const [opened,show]=useState(false);
 useEffect(()=>{dock.open=()=>show(true);return()=>{dock.open=()=>{};};},[dock]);
 useEffect(()=>{if(opened&&!dialog.current?.open)dialog.current?.showModal();},[opened]);
 useEffect(()=>{if(!enabled&&!opened)return;let alive=true;loadMarket().then(m=>{if(alive)setMarket(m);}).catch(()=>{});return()=>{alive=false;};},[enabled,opened]);
 const {session}=flight,{run,plan}=session,visits=plan?.visits.slice(run?.index??0)??[],visit=visits[0],destination=visit&&visit.events.some(e=>e.type==='departure')?visits[1]:visit;
 const activeTrade=useMemo(()=>store.book?.runs.find(r=>expeditionSummary(r).status==='active'),[store.book]);
 const {rows:fieldReports}=useObservations(enabled&&!!activeTrade);
 const trade=useMemo(()=>activeTrade?expeditionSummary(activeTrade):null,[activeTrade]);
 const lots=trade?.holdings.filter(l=>l.terminalId===null)??[],personal=lots.reduce((n,l)=>n+l.quantity,0);
 const goal=activeTrade&&trade?remainingSaleGoal(activeTrade,trade):null;
 const terminal=(id:number)=>{const row=market?.terminals.find(x=>x.id===id);return row?tradeLabel(row.name,'places',locale):'#'+id;};
 const goods=(id:number)=>{const row=market?.commodities.find(x=>x.id===id);return row?tradeLabel(row.name,'goods',locale):'#'+id;};
 const sale=goal?t('판매 목표','Sell')+' · '+goal.quantity+' SCU → '+terminal(goal.terminalId):'';
 const freightLoad=run?.loadScu??run?.aboard.reduce((n,b)=>n+b.size,0)??0;
 const sameShip=!activeTrade||activeTrade.options.shipId===(plan?.ship.id??shipIdFor(session.draft.ship));
 const goalTerminal=goal&&market?.terminals.find(row=>row.id===goal.terminalId);
 const goalPlace=goalTerminal&&resolveTradeTerminal(goalTerminal)?.point.id;
 const saleIndex=goalPlace?visits.findIndex(v=>v.locationId===goalPlace):-1;
 const buyingLeg=saleIndex>=0?visits.slice(0,saleIndex+1):visits;
 const room=sameShip?cargoRoom(plan,buyingLeg,freightLoad,personal):null;
 const tradeDeck=useMemo(()=>activeTrade&&trade?tradeCompanion(activeTrade,trade,terminal,goods,en):null,[activeTrade,trade,market,locale]);
 const tradeBrief=tradeDeck?.guidance.task??'';
 const flightStart=flight.active?(run?.startedAt??0):0,tradeId=activeTrade?.id??'';
 const [manualMode,setManualMode]=useTradeView('navigator-mode',{mode:'',flightStart:0,tradeId:''});
 const prefer=manualMode.flightStart===flightStart&&manualMode.tradeId===tradeId?manualMode.mode:'';
 const automaticMode=tradeId&&Date.parse(activeTrade!.at)>=flightStart?'personal':flightStart?'flight':'';
 const staged=store.book?.plans.find(p=>p.id===navigatorPlanId);
 const selectedMode=prefer||automaticMode||(staged?'personal':'');
 function usingTradeDeck(){return selectedMode==='personal';}
 const [rowPage,setRowPage]=useState({raw:store.raw,index:0});
 const pageIndex=rowPage.raw===store.raw?rowPage.index:0;
 const perPage=48;
 const actionId=useMemo(()=>crypto.randomUUID(),[store.raw,store.owner,selectedMode,pageIndex,en]);
 type Buyer={label:string;terminalId:number;quantity:number;lotId:string};
 const [buyerMenu,setBuyerMenu]=useState<{id:string;token:string;rows:Buyer[]}|null>(null);
 const menu=buyerMenu?.id===actionId?buyerMenu:null;
 const actionToken=menu?.token??actionId;
 const tradeCommandBusy=useRef(false);
 const facilityFor=(event:Visit['events'][number])=>{
  if(!destination)return '';
  const job=session.draft.jobs.find(j=>j.id===event.missionId);
  const pickup=event.type==='pickup';
  const facility=job?.shipments.find(row=>canonicalPlace(pickup?row.from:row.to)===destination.locationId&&(pickup?row.pickupFacility:row.deliveryFacility));
  const label=pickup?facility?.pickupFacility:facility?.deliveryFacility;
  return label?' · '+label[en?1:0]:'';
 };
 const task=flight.active&&destination?name(destination.locationId)+' · '+destination.events.filter(e=>['pickup','delivery'].includes(e.type)&&!e.reservationContinuation).map(e=>(e.type==='pickup'?t('픽업','Pick up'):t('배송','Deliver'))+' '+tradeLabel(e.commodity,'goods',locale)+' '+(e.pickupQuantityUnknown||!e.scu?'?':e.scu)+' SCU'+facilityFor(e)).join(' / '):'';
 let recommendation=sale||tradeBrief||task||t('미션콘솔에서 함선과 출발지를 정하거나 무역관제실에서 운항을 시작하세요.','Set up freight in the mission console or start a trade expedition.');
 if(flight.active&&room!==null){
  const scope=saleIndex>=0?t('판매처에 도착할 때까지','Before reaching the buyer'):t('남은 운항에서','Across the remaining flight');
  recommendation=room>=0?scope+' '+t('계약 화물 자리를 남기면 ','you can reserve the contract cargo and buy ')+room+' SCU'+t(' 더 살 수 있어요.','.'):t('계약과 개인 화물이 함선 용량을 ','Contract and trade cargo exceed capacity by ')+(-room)+' SCU'+t(' 초과해요. 먼저 배송하거나 판매하세요.','. Deliver or sell first.');
 }
 if(flight.receiptChanges.length)recommendation=t('수신 계약이 바뀌었어요. 계약 변경 검토를 먼저 열어 주세요.','Review the changed freight contract first.');
 const suggested=flight.active?flight.voiceCards.filter(j=>routeReady(j)&&!session.draft.jobs.some(x=>x.id===j.id)):[];
 const suggestion=suggested.length?t('추가 가능한 수신 계약 ','New contracts available: ')+suggested.length+t('건. 추가할까요?',' — add one?'):'';
 const revision=useMemo(()=>crypto.randomUUID(),[session,store.raw,store.owner,flight.receipts.cards,flight.blocked]);
 const availableCards=flight.voiceCards;
 const readyCards=availableCards.filter(routeReady);
 const pendingCards=availableCards.filter(j=>!routeReady(j)&&receiptCategory(j)==='freight');
 const unclassified=availableCards.filter(j=>!routeReady(j)&&receiptCategory(j)==='unknown').length;
 const firstPending=pendingCards[0];
 const fieldLabels:Record<string,string>={pickup:t('픽업지','pickup'),destination:t('배송지','destination'),cargo:t('품목','commodity'),quantity:t('수량','quantity')};
 const liveInbox=flight.receipts.phase==='loaded'&&!flight.receipts.cached&&!flight.blocked&&!flight.busy&&!flight.receiptChanges.length;
 const additions=suggested.filter(j=>plan?.mode==='simple'||planningPartner([j],'navigator')==='navigator');
 const inboxAction=!liveInbox?'':flight.active?(additions.length?'add':''):run?.finished?'':plan&&run?'start':readyCards.length?'plan':'';
 const inboxFingerprint=JSON.stringify([availableCards.map(j=>[j.id,j.signature,j.shipments,j.reservations]),inboxAction]);
 const inboxId=useMemo(()=>crypto.randomUUID(),[session,inboxFingerprint,selectedMode]);
 const changingInbox=useRef(false);
 const intakeLabel=[t(`수신 ${availableCards.length} · 경로 준비 ${readyCards.length}`,`Received ${availableCards.length} · Ready ${readyCards.length}`),
  unclassified?t('분류 확인 ','Unclassified ')+unclassified:'',
  firstPending?cardDescription(firstPending,en)+' · '+t('확인 필요 ','Check ')+missingFields(firstPending).map(f=>fieldLabels[f]).join(', '):''].filter(Boolean).join(' · ');
 const inboxLabel=[intakeLabel,liveInbox&&flight.active&&suggested.length>additions.length?t('적재 계산에 수량 필요 '+(suggested.length-additions.length)+'건','Quantity needed for '+(suggested.length-additions.length)+' cargo plans'):'',flight.error].filter(Boolean).join(' · ').slice(0,180);
 const inbox=liveInbox&&availableCards.length?{id:inboxId,label:inboxLabel,action:inboxAction,options:inboxAction==='add'?additions.slice(0,100).map(j=>{
  const r=j.shipments[0];return [j.title[en?1:0],r&&[r.from&&name(r.from),r.to&&name(r.to)].filter(Boolean).join(' → '),jobVolume(j)?jobVolume(j)+' SCU':'',j.id.slice(-6)].filter(Boolean).join(' · ').slice(0,160);
 }):[]}:undefined;
 const receiptHints=useMemo(()=>receiptVoiceHints(flight.voiceCards),[flight.voiceCards]);
 const receiptOrder=JSON.stringify(flight.voiceCards.map(j=>j.id));
 const receiptView=useMemo(()=>crypto.randomUUID(),[receiptOrder]);
 const latestFlight=useRef(flight);latestFlight.current=flight;
 const filling=useRef<ReceiptEntry|null>(null);
 const live=useRef(revision);live.current=revision;
 const proposal=(p:Proposal|null)=>{pendingRef.current=p;setPending(p);};
 function clear(){jokeContext.current={offer:0,last:0};quoteContext.current=null;filling.current=null;manual.current=null;unitFollowup.current=null;recordContext.current=null;generation.current++;proposal(null);choiceRef.current=null;setChoices([]);undoRef.current=null;setAnswer('');follow.current=null;}
 useEffect(()=>{
  generation.current++;
  filling.current=null;
  manual.current=null;
  unitFollowup.current=null;
  pendingRef.current=null;
  choiceRef.current=null;
  setPending(null);
  setChoices([]);
  setAnswer('');
 },[en]);
 const unitFollowup=useRef<{stamp:string;until:number;kind:'buy'|'sell';index:number;qty:number}|null>(null);
 const recordContext=useRef<{lot:string;revision:string}|null>(null);
 const follow=useRef<{lot:string;at:number;revision:string}|null>(null);
 useEffect(()=>{const boundary=()=>{clear();setEnabled(false);show(false);};window.addEventListener('stam-account-boundary',boundary);return()=>window.removeEventListener('stam-account-boundary',boundary);},[setEnabled]);
 useEffect(()=>{if(pendingRef.current&&pendingRef.current.stamp!==revision)proposal(null);if(choiceRef.current?.stamp!==revision){choiceRef.current=null;setChoices([]);}},[revision]);
 useEffect(()=>{
  if(!pending)return;
  const timer=setTimeout(()=>{if(pendingRef.current?.id===pending.id){proposal(null);setAnswer(t('변경안이 만료됐어요. 다시 요청해 주세요.','Change expired. Please ask again.'));}},Math.max(0,pending.expires-Date.now()));
  return()=>clearTimeout(timer);
 },[pending]);
 function offer(label:string,apply:Proposal['apply'],undo?:Proposal['undo'],receipt?:ReceiptEntry,routeList=false){
  if(live.current!==revision)throw Error(t('운항 상태가 바뀌었어요. 다시 요청하세요.','The plan changed. Ask again.'));
  proposal({id:crypto.randomUUID(),label,stamp:revision,expires:Date.now()+90000,apply,undo,receipt,routeList});
  if(routeList)return label+' · '+t('말씀하신 거점들로 경로를 짤까요?','Shall I plan a route through those stops?');
  if(receipt)return label+' '+t('맞습니까?','Is that correct?');
  return label+' '+t('적용할까요?','Apply this change?');
 }
 function ask(label:string,rows:Choice[]){
  choiceRef.current={rows,stamp:revision};setChoices(rows);
  return label+' '+rows.map((r,i)=>(i+1)+'. '+r.label).join(' / ');
 }
 async function decide(id:string,accept:boolean){
  const p=pendingRef.current;
  if(p&&p.id!==id)return stale();
  if(!p||p.stamp!==live.current||p.receipt&&p.receipt.view!==receiptView||Date.now()>p.expires){proposal(null);return t('계획이 바뀌었거나 확인 시간이 지났어요. 다시 요청하세요.','Plan changed or confirmation expired. Ask again.');}
  proposal(null);if(!accept)return t('변경을 취소했어요.','Change cancelled.');
  await p.apply();undoRef.current=p.undo?{undo:p.undo,quick:!!p.receipt?.reviewQuantity}:null;
  if(p.receipt)return t('계약에 반영했어요.','Receipt updated.');
  return t('반영했어요.','Applied.')+' '+p.label;
 }
 async function preview(edit:Parameters<typeof flight.previewCopilotEdit>[0],label:string):Promise<string>{
  const serial=generation.current,result=await flight.previewCopilotEdit(edit);
  if(serial!==generation.current||live.current!==revision)return t('새 요청이나 운항 변경으로 이전 제안을 닫았어요.','The earlier request has expired.');
  const roomAfter=sameShip?cargoRoom(result.plan,result.plan.visits,freightLoad,personal):null;
  if(roomAfter!==null&&roomAfter<0){
   const added=edit.add??edit.manualJob;
   if(added&&!edit.deferUntil){
    const currentStops=visits.filter(v=>!v.events.some(e=>e.type==='departure')).map(v=>v.locationId);
    const pickups=[...new Set(added.shipments.map(row=>canonicalPlace(row.from)))];
    const deliveries=[...new Set(added.shipments.map(row=>canonicalPlace(row.to)))];
    if(currentStops.length)return preview({...edit,stops:[...currentStops,...pickups,...deliveries],deferUntil:currentStops.length},label+' · '+t('기존 배송 후 새 계약 픽업','collect the new contract after existing deliveries'));
   }
   return t('개인 화물을 포함하면 ','Including trade cargo, capacity is short by ')+(-roomAfter)+t(' SCU 초과예요. 기존 배송을 먼저 끝내거나 개인 화물을 내려 주세요.',' SCU. Free up cargo space before collecting more.');
  }
  const path=result.plan.visits.filter(v=>!v.events.some(e=>e.type==='departure')).map(v=>name(v.locationId)).join(' → ');
  return offer(label+' · '+(path||t('남은 거점 없음','No remaining stops')),result.apply,result.undo);
 }
 const stale=()=>t('운항이 바뀌었어요. 다시 요청하세요.','Plan changed. Ask again.');
 function tradeOffer(command:SuiteCommand,label:string){
  const owner=store.owner,raw=store.raw;let committed:string|undefined;
  const reverse:SuiteCommand|undefined=command.kind==='saleGoal'&&activeTrade?{kind:'saleGoal',runId:activeTrade.id,goal:activeTrade.saleGoal??null}:command.kind==='event'?{kind:'undo',runId:command.runId}:undefined;
  return offer(label,async()=>{
   if(store.owner!==owner||live.current!==revision)throw Error(stale());
   committed=JSON.stringify(await store.dispatch(command,raw));
  },reverse?async()=>{if(!committed)throw Error(stale());await store.dispatch(reverse,committed);}:undefined);
 }
 function planSale(lot:typeof lots[number],at:number,quantity:number){
  if(!activeTrade)return stale();
  if(quantity<=0||quantity>lot.quantity||quantity%lot.boxSize)return t('판매량은 보유량 이하, 상자 크기의 배수여야 해요.','Use a whole box quantity within your holding.')+' '+lot.quantity+' SCU / '+lot.boxSize+' SCU.';
  follow.current={lot:lot.id,at,revision};
  return tradeOffer({kind:'saleGoal',runId:activeTrade.id,goal:{lotId:lot.id,quantity,terminalId:at,sinceEvent:activeTrade.events.length}},t('판매 계획','Sale plan')+' · '+goods(lot.commodityId)+' '+quantity+' SCU → '+terminal(at)+' · '+t('예상 잔량','Will remain')+' '+(lot.quantity-quantity)+' SCU');
 }
 async function compareSales(data:MarketSnapshot,id:number,units:number){
  const request=generation.current;
  await refreshCommodity(data,id).catch(()=>{});const prices=marketWithRecentQuotes(data);
  if(request!==generation.current||revision!==live.current)return stale();
  const rows=saleOffers(prices,id,units,new Set(visits.map(v=>v.locationId)));
  if(!rows.length)return priceAnswer(prices,'sell',id,en,units);
  const offerLabel=(r:typeof rows[number])=>(r.onRoute?t('항로 내','On route'):t('항로 밖','Off route'))+' · '+terminal(r.terminal.id)+' · '+r.fill+' SCU × '+r.price.toLocaleString()+' aUEC · '+new Date(r.reported).toLocaleString(en?'en-GB':'ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const stock=lots.filter(l=>l.commodityId===id);
  if(stock.length!==1)return rows.map(offerLabel).join(' / ');
  const lot=stock[0]!;
  if(rows.length===1)follow.current={lot:lot.id,at:rows[0]!.terminal.id,revision};
  return ask(t('판매 후보예요. 몇 번을 계획에 넣을까요?','Which buyer would you like to plan for?'),rows.map(r=>({label:offerLabel(r),choose:()=>planSale(lot,r.terminal.id,Math.floor(Math.min(r.fill,lot.quantity)/lot.boxSize)*lot.boxSize)})));
 }
 function choose<T>(list:T[],label:(item:T)=>string,act:(item:T)=>Promise<string>|string,prompt:string){
  if(!list.length)return t('일치하는 항목이 없어요. 이름을 다시 확인해 주세요.','No match. Check the name and ask again.');
  if(list.length===1)return act(list[0]!);
  const page=(offset:number):string=>{
   const batch:Choice[]=list.slice(offset,offset+5).map(item=>({label:label(item),choose:()=>act(item)}));
   if(list.length>offset+5)batch.push({label:t('다음 후보','More choices'),choose:()=>page(offset+5)});
   return ask(prompt,batch);
  };
  return page(0);
 }
 async function manualContract(text:string):Promise<string>{
  if(!flight.active)return t('운항을 시작한 뒤 추가할 미션을 말씀해 주세요.','Start the flight before adding a mission in progress.');
  const prior=manual.current;
  const draft=prior&&prior.stamp===revision&&prior.until>Date.now()?prior:{stamp:revision,until:0,fields:{},ids:{}} as ManualEntry;
  draft.until=Date.now()+90000;manual.current=draft;
  const typed=readContractFields(text,draft.expected);
  if(Object.keys(typed).length){
   for(const key of ['from','to'] as const)if(typed[key]){delete draft.ids[key];if(draft.airport===key)delete draft.airport;}
   Object.assign(draft.fields,typed);
  }else if(!Object.keys(draft.fields).length){
   draft.expected='from';
   return t('미션 내용을 말해 주세요. 어디서 무엇을 얼마나 싣고 어디로 가나요?','Tell me about the mission. Where are you picking up, what and how much, and where are you delivering?');
  }
  const prompts={from:t('어디서 실으시나요?','Where do you pick up?'),to:t('어디에 배송하시나요?','Where do you deliver?'),cargo:t('무슨 물품을 싣나요?','Which cargo are you hauling?'),quantity:t('몇 SCU를 싣나요?','How many SCU are you hauling?')};
  const process=async():Promise<string>=>{
   for(const key of contractFields){
    draft.expected=key;
    const value=draft.fields[key];if(!value)return prompts[key];
    if(key==='cargo'||key==='quantity'||draft.ids[key])continue;
    const scope=draft.scope?.field===key?draft.scope:undefined;
    const airport=/^(?:어거스트|오거스트)\s*던로우\s*(?:우주항|공항|우주공항)|^august dunlow/i.test(value);
    const query=airport?'Orison':value;
    const matches=findPorts(query).filter(p=>!scope||currentLocationPoint(p.id)?.parentId===scope.id);
    const exact=matches.filter(p=>[p.name,name(p.id),placeName(p.id,0),placeName(p.id,1)].some(n=>normalized(n)===normalized(query)));
    const accept=async(id:string):Promise<string>=>{
     const place=currentLocationPoint(id);
     if(place?.type==='Planet'||place?.type==='Moon'){
      draft.scope={field:key,id};delete draft.fields[key];
      const children=currentLocationData().locations.filter(p=>p.parentId===id&&['LandingZone','Outpost','Manmade'].includes(p.type))
       .sort((a,b)=>Number(b.type==='LandingZone')-Number(a.type==='LandingZone'));
      const examples=children.slice(0,3).map(p=>name(p.id)).join(', ');
      return name(id)+' '+prompts[key]+(examples?' '+t('예를 들면 ','For example, ')+examples+'.':'');
     }
     if(place?.name==='Orison'&&place.system==='stanton'&&!airport){
      draft.airportQuestion=key;draft.ids[key]=id;
      return t('오리슨은 어거스트 던로우 우주항인가요? 맞으면 “응”, 다른 곳이면 지명을 말해 주세요.','Is the Orison stop August Dunlow Spaceport? Say yes or name another stop.');
     }
     draft.ids[key]=id;if(airport)draft.airport=key;delete draft.scope;return process();
    };
    if(!matches.length){delete draft.fields[key];return t('그 위치를 찾지 못했어요. ','I could not find that location. ')+prompts[key];}
    return choose(exact.length?exact:matches,p=>name(p.id),p=>accept(p.id),prompts[key]);
   }
   const {from,to}=draft.ids;
   if(!from||!to)return prompts.from;
   if(from===to){delete draft.ids.to;delete draft.fields.to;delete draft.airportQuestion;if(draft.airport==='to')delete draft.airport;draft.expected='to';return t('픽업지와 배송지가 같아요. 다른 배송지를 알려 주세요.','The two stops match. Which other stop is the delivery?');}
   const scu=spokenScu(draft.fields.quantity!);
   if(!scu){delete draft.fields.quantity;draft.expected='quantity';return t('수량은 1에서 10,000 사이의 정수 SCU로 말해 주세요.','Give a whole quantity from 1 to 10,000 SCU.');}
   const job=spokenJob(from,to,draft.fields.cargo!,scu);
   const facility=t('어거스트 던로우 우주항','August Dunlow Spaceport');
   if(draft.airport){
    const row=job.shipments[0]!;
    if(draft.airport==='from')row.pickupFacility=['어거스트 던로우 우주항','August Dunlow Spaceport'];
    else row.deliveryFacility=['어거스트 던로우 우주항','August Dunlow Spaceport'];
   }
   const label=(key:'from'|'to')=>name(draft.ids[key]!)+(draft.airport===key?' ('+facility+')':'');
   manual.current=null;
   return preview({manualJob:job},job.title[en?1:0]+' '+scu+' SCU · '+label('from')+' → '+label('to'));
  };
  return process();
 }
 function receiptRequest(text:string,reviewQuantity=false):string|null{
  const target=receiptAddress(text);
  if(isReceiptRemoval(text)){filling.current=null;return null;}
  if(!target&&!filling.current)return null;
  if(!target&&cancelWord(text)){filling.current=null;return t('계약 보완을 취소했어요.','Receipt edit cancelled.');}
  if(target){
   manual.current=null;choiceRef.current=null;setChoices([]);proposal(null);
   const card=target.number?flight.voiceCards[target.number-1]:undefined;
   if(!card){filling.current=null;return t('STAM 수신 카드에 표시된 번호를 알려주세요.','Give the number shown on the STAM receipt.');}
   filling.current={id:card.id,evidence:receiptEvidence(card),view:receiptView,until:Date.now()+90000,draft:{fields:{}}};
  }
  const entry=filling.current!,i=flight.voiceCards.findIndex(j=>j.id===entry.id),card=flight.voiceCards[i];
  if(!card||entry.view!==receiptView||entry.evidence!==receiptEvidence(card)||Date.now()>entry.until||
    flight.receipts.cached||flight.receipts.phase!=='loaded'||flight.busy||flight.blocked){
   filling.current=null;return t('수신 목록을 다시 확인하고 현재 계약 번호를 말해 주세요.','Check the current receipt number and ask again.');
  }
  entry.until=Date.now()+90000;
  let detail=target?target.body:text;
  if(/(?:하지\s*마|바꾸지|말고|아니고|대신|맞아[?]|[?？]|어디|얼마|몇\s*SCU|how many|instead of)/i.test(detail))return t('변경할 최종 값만 말씀해 주세요.','Give the final value to change.');
  if(entry.revising){
   detail=detail.replace(reviseReadback,'').trim();
   const units=revisedReceiptQuantity(detail);
   if(entry.revising==='row'&&units)detail='수량은 '+units+' SCU';
   else if(!detail||units||!/(?:에서|배송지|수거지|픽업지|출발지|도착지|목적지|품목|수량|화물|\bfrom\b|\bto\b|\brow\b)/i.test(detail)){
    return entry.revising==='row'?t('정정할 수량 또는 항목을 말씀해 주세요.','Give the corrected quantity or name the field.'):t('어느 거점이나 화물 줄의 수량을 정정할까요? 거점과 수량을 함께 말씀해 주세요.','Which stop or shipment row needs a correction? Give its name and quantity.');
   }
   if(entry.revising==='row'){
    const field=units||/수량|quantity/i.test(detail)?'scu':/배송지|도착지|목적지|^to\b/i.test(detail)?'to':/픽업지|수거지|출발지|에서|^from\b/i.test(detail)?'from':/품목|화물/i.test(detail)?'cargo':undefined;
    if(field){delete entry.draft.fields[field];entry.draft.expected=field;}
   }
   delete entry.revising;
  }
  entry.quantityPrompt=undefined;entry.placePrompt=undefined;
  if(reviewQuantity)entry.reviewQuantity=true;
  const quantity=entry.draft.repaired?undefined:receiptQuantityEdit(card,detail,entry.draft,en);
  if(reviewQuantity&&!quantity)return stale();
  const result=quantity??fillSpokenReceipt(card,detail,entry.draft,en);
  const prefix=en?'Receipt '+(i+1):(i+1)+'번 계약';
  if(!result.job){
   const names=quantity&&quantityPlaceNames(entry.draft);
   if(names&&names.length<=12&&new Set(names).size===names.length&&names.every(n=>/^[가-힣 ]{2,32}$/.test(n)))entry.placePrompt={id:crypto.randomUUID(),names};
   if(quantity?.unchanged)filling.current=null;
   else if(entry.draft.quantitySelector!==undefined)entry.quantityPrompt=crypto.randomUUID();
   return prefix+' · '+result.question;
  }
  if(quantity?.row!==undefined)entry.draft.row=quantity.row;
  const corrected=result.job;
  filling.current=null;
  const selected=flight.session.draft.jobs.some(j=>j.id===card.id);
  if(entry.draft.row!==undefined&&!('summary' in result&&result.summary)&&!entry.draft.repaired&&!(selected&&flight.session.plan)){
   const row=corrected.shipments[entry.draft.row]!;
   if(entry.reviewQuantity&&quantity){
    let undo:Proposal['undo'];
    const label=prefix+' · '+name(row.to)+' · '+row.cargo[en?1:0]+' '+row.scu+' SCU';
    return offer(label,()=>{undo=latestFlight.current.applyQuickReceipt(card,corrected);},()=>undo?.(),entry);
   }
   const undo=flight.applyQuickReceipt(card,corrected);
   undoRef.current={quick:true,undo};
   return prefix+' · '+(quantity?(row.to?name(row.to)+' ':'')+(row.cargo[en?1:0]?row.cargo[en?1:0]+' ':'')+row.scu+' SCU':name(row.from)+' → '+name(row.to)+' · '+row.cargo[en?1:0]+' '+(row.scu||'?')+' SCU')+t(' 반영했어요.',' updated.');
  }
  if('summary' in result&&result.summary)return offer(prefix+' · '+result.summary,()=>{latestFlight.current.applySpokenReceipt(card,corrected);},undefined,entry);
  const row=corrected.shipments[entry.draft.row!]!;
  const amountLabel=row.scu?row.scu+' SCU':t('수량 미확인','quantity unconfirmed');
  const label=en?prefix+'. Pick up at '+name(row.from)+', deliver to '+name(row.to)+', '+row.cargo[1]+', '+amountLabel+'.':
   prefix+'. '+name(row.from)+'에서 수거, '+name(row.to)+'에 '+row.cargo[0]+' '+amountLabel+' 배송.';
  return offer(label,()=>{latestFlight.current.applySpokenReceipt(card,corrected);},undefined,entry);
 }
 function amendReceipt(id:string,text:string){
  const p=pendingRef.current;
  if(!p?.receipt||p.id!==id||p.stamp!==live.current||p.receipt.view!==receiptView||Date.now()>p.expires)return stale();
  proposal(null);
  const entry=p.receipt;entry.until=Date.now()+90000;entry.revising=entry.draft.row===undefined?'manifest':'row';filling.current=entry;
  return receiptRequest(text)??stale();
 }
 async function interpret(text:string):Promise<string>{
  text=text.trim().replace(/^(?:잡담|이어서|chat|follow up)(?:[ ,，:]+|$)/i,'');
  const request=normalized(text);
  if(['잡담꺼','잡담그만','chatteroff','잡담켜','chatteron'].includes(request)){
   const on=request==='잡담켜'||request==='chatteron';setSocial(on);return on?t('잡담을 켰습니다.','Chatter on.'):t('잡담을 껐습니다.','Chatter off.');
  }
  const waiting=pendingRef.current;
  if(waiting?.routeList){
   const reply=routeReply(text);if(reply!==undefined)return decide(waiting.id,reply);
   if(changesRouteReply(text)){proposal(null);return t('기존 제안을 취소했어요. 바뀐 거점 목록을 다시 말씀해 주세요.','Proposal cancelled. Tell me the revised stop list.');}
   return t('거점 목록을 확인 중이에요. 경로를 짤까요?','I am waiting for confirmation. Plan this route?');
  }
  const topic=navigationQuestion(text);
  if(topic==='destination'||topic==='finalStop'||topic==='task'||topic==='remainingRoute'){
   const state=display(),nav=state.navigation;
   const reply=topic==='destination'?nav?.destination||state.guidance?.destination:
    topic==='task'?state.guidance?.task:topic==='remainingRoute'?nav?.route?.join(' → '):
    nav&&!nav.finished&&plan?.visits.length?name(plan.visits[plan.visits.length-1]!.locationId):'';
   return reply||t('현재 확인된 운항 정보가 없어요.','No confirmed flight information yet.');
  }
  const clock=Date.now(),answerKey=normalized(text);
  const accepted=/^(응|네|그래|좋아|해줘|들려줘|yes|sure|okay)$/.test(answerKey);
  const declined=/^(아니|아니요|됐어|괜찮아|다음에|no|nothanks)$/.test(answerKey);
  const more=/^(하나더|한편더|또해줘|onemore|anotherone)$/.test(answerKey);
  const inTask=Boolean(pendingRef.current||filling.current||manual.current||choiceRef.current||unitFollowup.current);
  const offered=jokeContext.current.offer>clock&&!inTask;
  jokeContext.current.offer=0;
  if(offered&&declined){jokeContext.current.last=0;return t('알겠어요.','Understood.');}
  if(wantsJoke(text)||(offered&&accepted)||(more&&!inTask&&jokeContext.current.last>clock)){
   if(!social)return t('잡담이 꺼져 있습니다.','Chatter is off.');
   const language=en?'en':'ko';let bag=socialBags.current[language];if(!bag?.length)bag=socialBags.current[language]=(en?englishJokes:koreanJokes).slice();
   const [joke]=bag.splice(Math.floor(Math.random()*bag.length),1);
   jokeContext.current.last=clock+90000;return joke!.text;
  }
  jokeContext.current.last=0;
  const route=routeRequest(text);
  if(route&&!inTask){
   const stops=visits.filter(v=>!v.events.some(e=>e.type==='departure')).map(v=>v.locationId);
   const extras=visits.filter(v=>v.events.length&&v.events.every(e=>e.type==='waypoint')).map(v=>v.locationId);
   const calculate=(ids:string[]|undefined,from?:string,opt?:string[],distanceOrder?:{end?:string})=>new Promise<void>((resolve,reject)=>flight.calculate(()=>{location.hash='#/map?lang='+locale;resolve();},false,undefined,ids,from,opt,message=>reject(Error(message)),distanceOrder));
   if(route.kind==='optimize'){
    if(!session.draft.jobs.length&&!stops.length)return t('먼저 방문할 거점을 알려 주세요.','Name the stops to visit first.');
    const manual=session.draft.jobs.length?undefined:stops;
    return flight.active?preview({stops:manual,optimizeStops:extras},t('남은 경로 최적화','Optimize remaining route')):
     offer(t('방문 경로 최적화','Optimize itinerary'),()=>calculate(manual,plan?.startId,extras));
   }
   const lookup=(query:string,done:(id:string)=>string|Promise<string>)=>{
    const hits=findPorts(query),same=hits.filter(p=>[p.name,name(p.id),p.id].some(v=>normalized(v).replaceAll('정거장','스테이션')===normalized(query).replaceAll('정거장','스테이션')));
    return choose(same.length?same:hits,p=>name(p.id),p=>done(p.id),t('어느 거점을 뜻하나요?','Which stop do you mean?'));
   };
   const build=(from?:string)=>{
    const targets=route.kind==='list'?route.names:route.kind==='plan'?[...route.via,route.to]:[route.to];
    const resolve=(index:number,resolved:string[]):string|Promise<string>=>lookup(targets[index]!,to=>{
     const selected=[...resolved,to];
     if(index+1<targets.length)return resolve(index+1,selected);
     if(route.kind==='list'){
      const end=route.end?selected.at(-1):undefined;
      const places=[...new Set([...extras,...selected])];
      const shortest=!session.draft.jobs.length&&places.length<=14;
      const title=(shortest?t('최단거리 방문 순서 계산','Calculate shortest stop order'):t('거리 기준 방문 순서 계산','Optimize by distance'))+' · '+places.map(name).join(', ');
      const manual=session.draft.jobs.length?undefined:places;
      return offer(title,async()=>{
       if(!flight.active){await calculate(manual,undefined,places,{end});return;}
       const result=await flight.previewCopilotEdit({stops:manual,optimizeStops:places,distanceOrder:{end}});
       if(live.current!==revision)throw Error(stale());
       const room=sameShip?cargoRoom(result.plan,result.plan.visits,freightLoad,personal):null;
       if(room!==null&&room<0)throw Error(t('남은 적재 공간이 부족합니다.','Insufficient remaining cargo capacity.'));
       await result.apply();
      },undefined,undefined,true);
     }
     if(flight.active&&from&&from!==(run?.positionId??plan?.startId))return t('진행 중인 운항은 현재 위치에서 경로를 변경해 주세요.','Edit the active route from its current position.');
     if(route.kind==='add'&&stops.includes(to))return t('이미 남은 경로에 있는 거점이에요.','That stop is already on your route.');
     const ids=route.kind==='add'&&stops.length?[...stops.slice(0,-1),to,stops.at(-1)!]:session.draft.jobs.length?[...stops,...selected]:selected;
     const title=(from?name(from)+' → ':'')+ids.map(name).join(' → ');
     if(flight.active)return preview({stops:ids},title);
     const origin=from??(plan?.startId==='stam:flight-origin'?undefined:plan?.startId);
     if(session.draft.jobs.length&&!plan)return offer(title,()=>calculate(undefined,origin,selected));
     return offer(title,()=>calculate(ids,origin));
    });
    return resolve(0,[]);
   };
   return route.kind==='plan'&&route.from?lookup(route.from,build):build();
  }
  const price=priceRequest(text),prior=quoteContext.current;
  if(!inTask&&(price||prior&&prior.until>clock&&!route)){
   const data=market??await loadMarket(),q=normalized(text);
   const matches=data.commodities.map(c=>({c,n:Math.max(0,...[c.name,c.code??'',tradeLabel(c.name,'goods','ko')].filter(x=>x&&
     (x.length===1?new RegExp('(?:^|\\s)'+x+'(?:$|\\s|은|는|을|를|이|가|의)').test(text):q.includes(normalized(x)))).map(x=>x.length))})).filter(x=>x.n);
   const max=Math.max(0,...matches.map(m=>m.n)),matched=matches.filter(x=>x.n===max);
   const continued=prior&&prior.until>clock&&(matched.length||/^(매입|구매|판매|둘다|살때|팔때|buy|sell|both)[.!? ]*$/i.test(text.trim()));
   quoteContext.current=null;
   if(price||continued){
    const id=matched.length===1?matched[0]!.c.id:matched.length?undefined:continued?prior?.id:undefined;
    const side=price?.side??(/^(매입|구매|살때|buy)$/i.test(q)?'buy':/^(판매|팔때|sell)$/i.test(q)?'sell':/^(둘다|both)$/i.test(q)?'both':continued?prior?.side:undefined);
    const amount=price?.amount??(continued?prior?.amount:undefined);
    if(price?.bad)return t('수량은 양의 정수 SCU로 말씀해 주세요.','Use a positive whole SCU quantity.');
    if(!id||!side){quoteContext.current={id,side,amount,until:clock+60000};
     return !id?t('어떤 품목의 시세인가요?','Which commodity should I check?'):t('매입가와 판매가 중 어느 쪽인가요? 둘 다 조회할 수도 있어요.','Buy price, sell price, or both?');}
    await refreshCommodity(data,id).catch(()=>{});const quotes=marketWithRecentQuotes(data);
    return (side==='both'?(['buy','sell'] as const):[side]).map(s=>priceAnswer(quotes,s,id,en,amount)).join(' / ');
   }
  }
  if(inbox&&!usingTradeDeck()&&!pendingRef.current&&((inbox.action==='plan'&&/^(준비된계약으로|준비된계약|선택한계약으로)?경로계산(해줘|해|해주세요)?$|^planroute$/.test(request))||
     (inbox.action==='start'&&/^(운송시작(해줘|해|해주세요)?|starthaul)$/.test(request)))){
   const result=await execute('inbox:'+inbox.id+':'+inbox.action);
   return typeof result==='string'?result:'';
  }
  if(/^(?:(?:방금|직전|마지막)\s*(?:변경|거|것|작업)?\s*)?(?:되돌(?:려|리기)(?:\s*줘)?|undo(?: last (?:change|edit))?)[.! ]*$/i.test(text.trim())&&undoRef.current?.quick){
   const undo=undoRef.current.undo!;
   filling.current=null;proposal(null);await undo();undoRef.current=null;
   return t('직전 계약 변경을 되돌렸어요.','Last receipt change undone.');
  }
  const currentOffer=pendingRef.current;
  if(currentOffer?.receipt){
   if(confirmReadback(text))return decide(currentOffer.id,true);
   if(reviseReadback.test(text))return amendReceipt(currentOffer.id,text);
  }
  const receipt=receiptRequest(text);if(receipt!==null)return receipt;
  if(recordContext.current?.revision===revision&&/^[\d,]+\s*(?:scu|에스씨유).*?(?:단가|개당|at)\s*[\d,]+/i.test(text)){
   const lot=lots.find(l=>l.id===recordContext.current?.lot);if(lot){follow.current={lot:lot.id,at:trade!.position,revision};text+=' '+t('팔았어','sold');}
  }
  recordContext.current=null;
  if(/^(?:거기(?:서)?\s*)?[0-9,]+\s*(?:SCU|에스씨유)?\s*만[.! ]*$/i.test(text)&&(follow.current?.revision===revision||goal))text+=' 팔아';
  const draft=manual.current;
  if(draft&&(draft.stamp!==revision||Date.now()>draft.until)){manual.current=null;choiceRef.current=null;setChoices([]);}
  if(unitFollowup.current&&cancelWord(text)){unitFollowup.current=null;return t('거래 입력을 취소했어요.','Trade entry cancelled.');}
  if(manual.current&&cancelWord(text)){manual.current=null;choiceRef.current=null;setChoices([]);return t('미션 입력을 취소했어요.','Mission entry cancelled.');}
  if(applyWord(text)||cancelWord(text)){const p=pendingRef.current;if(p)return decide(p.id,applyWord(text));choiceRef.current=null;setChoices([]);return t('대기 중인 변경안이 없어요.','No pending change.');}
  const menu=choiceRef.current;
  if(menu?.stamp===revision){const ordinal=text.trim().match(/^([1-6])\s*(?:번|번째)?$/),pick=ordinal?menu.rows[Number(ordinal[1])-1]:menu.rows.find(r=>normalized(r.label)===normalized(text));
   if(pick){choiceRef.current=null;setChoices([]);return pick.choose();}}
  if(manual.current||startsSpokenContract(text)){
   proposal(null);choiceRef.current=null;setChoices([]);
   const draft=manual.current,field=draft?.airportQuestion;
   if(draft&&field){
    delete draft.airportQuestion;
    if(/^(?:그냥\s*)?(?:오리슨(?:까지만|으로만|만)|city only)[.! ]*$/i.test(text.trim())){delete draft.scope;return manualContract('');}
    if(/^(?:응|네|예|맞아(?:요)?|그래|yes|yep)[.! ]*$/i.test(text.trim())){draft.airport=field;delete draft.scope;return manualContract('');}
    delete draft.ids[field];delete draft.fields[field];draft.expected=field;
    if(/^(아니(?:요|야)?|no)[.! ]*$/i.test(text.trim()))return t('그럼 어느 거점인가요?','Which stop should I use?');
   }
   return manualContract(text);
  }

  if(unitFollowup.current&&!/^(?:단가|개당|at|[0-9])/i.test(text.trim()))unitFollowup.current=null;
  if(/되돌|^undo/i.test(text)){const last=undoRef.current;if(!last?.undo)return t('되돌릴 변경이 없어요.','There is no route edit to undo.');return offer(t('직전 변경 되돌리기','Undo last route edit'),last.undo);}
  if(/여유|얼마나 더|free space/i.test(text)&&flight.active&&room===null)return sameShip?t('경로 전용 운항이거나 화물 수량이 미확인이라 매입 가능량을 계산할 수 없어요.','Route-only or unknown cargo quantities prevent a capacity estimate.'):t('운송과 개인 무역에 서로 다른 함선이 설정돼 있어요. 같은 함선으로 설정하면 합산할 수 있어요.','Freight and trade use different ships. Select the same ship for a combined estimate.');
  if(/추천|여유|얼마나 더|recommend|free space/i.test(text)&&!/판매|팔|sell|buyer/i.test(text))return recommendation;
  if(/다음.*(뭐|어디)|뭘 해|next (task|stop)/i.test(text))return tradeDeck&&usingTradeDeck()?tradeDeck.guidance.task:[task,sale||tradeBrief].filter(Boolean).join(' / ')||recommendation;
  proposal(null);choiceRef.current=null;setChoices([]);
  if(/미션|계약|contract|mission/i.test(text)&&/추가|넣어|빼|제외|삭제|add|remove/i.test(text)){
   const remove=/빼|제외|삭제|remove/i.test(text);
   const candidates=remove?session.draft.jobs.filter(j=>!session.receiptReview?.excluded.includes(j.id)&&visits.some(v=>v.events.some(e=>e.missionId===j.id))):flight.voiceCards.filter(j=>routeReady(j)&&!session.draft.jobs.some(old=>old.id===j.id));
   const numbered=remove?receiptNumber(text):null;
   const matched=numbered===null?contractMatches(candidates,text):candidates.filter(j=>j.id===flight.voiceCards[numbered-1]?.id);
   return choose(matched,j=>j.title[en?1:0]+' · '+jobVolume(j)+' SCU',j=>preview(remove?{exclude:j.id}:{add:j},j.title[en?1:0]+' '+(remove?t('운항에서 제외','remove from flight'):t('운항에 추가','add to flight'))),t('어느 계약인가요? 번호로 답해 주세요.','Which contract? Say its number.'));
  }
  if(/^(?:(?:남은\s*)?(?:경로|항로)(?:를)?\s*(?:다시\s*(?:짜|계산)|재계산)(?:해)?(?:줘|주세요)?|recalculate (?:the )?route|reroute)[.!? ]*$/i.test(text.trim())){
   return preview({},t('현재 위치에서 남은 항로 재계산','Recalculate remaining route from current position'));
  }
  if(/판매처.*항로|항로에도 넣어|add sale stop/i.test(text)&&goal&&market){
   const term=market.terminals.find(x=>x.id===goal.terminalId),stop=term&&resolveTradeTerminal(term)?.point.id;
   if(!stop)return t('거래소에 대응하는 항법 좌표가 확인되지 않았어요. 거점 이름을 지정해 주세요.','Terminal coordinates are unconfirmed. Specify a stop.');
   const remaining=visits.filter(v=>!v.events.some(e=>e.type==='departure')).map(v=>v.locationId);
   if(remaining.includes(stop))return t('이미 남은 항로에 있는 판매처예요.','This buyer is already on your remaining route.');
   return preview({stops:[...remaining,stop]},t('판매처를 마지막 거점으로 추가','Add buyer after freight stops'));
  }
  if(/들러|경유|먼저 가|stop at|via /i.test(text)){
   const chunks=text.replace(/\s*(?:경유지?에서?\s*빼줘|경유지?\s*(?:추가|제외)|들러(?:줘)?|먼저 가|경유(?:해줘|해)?)\s*[.!?]?$/,'').replace(/^(?:stop at|via)\s+/i,'').split(/\s*다음에?\s*/);
   const find=(s:string,act:(id:string)=>string|Promise<string>)=>{const q=s.trim().replace(/(?:에서|에|을|를)$/,'');const hits=findPorts(q);const exact=hits.filter(p=>[p.id,p.name,name(p.id)].some(n=>normalized(n)===normalized(q)));return choose(exact.length?exact:hits,p=>name(p.id),p=>act(p.id),t('어느 거점인가요?','Which stop?'));};
   const modify=(id:string,anchor?:string)=>preview({stops:changeStops(visits.filter(v=>!v.events.some(e=>e.type==='departure')).map(v=>v.locationId),id,anchor,/빼|제외/.test(text))},t('남은 항로 변경','Edit remaining route'));
   return chunks.length===2?find(chunks[0]!,a=>find(chunks[1]!,id=>modify(id,a))):find(chunks[0]!,id=>modify(id));
  }
  if(usingTradeDeck()&&tradeDeck&&trade&&activeTrade&&trade.target===null){
   const form=unitFollowup.current;
   const priceReply=/^(?:(?:단가|개당|at)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:원|크레딧|auec)?[.! ]*$/i.exec(text);
   const short=/^(?:나\s*)?([\d,]+|한|두|세|네|[일이삼사오육칠팔구십백천]+)\s*(?:SCU|에스씨유|개)?\s*(?:만|밖에)?\s*(샀어|매입했어|팔았어|팔렸어)(?:요)?[.! ]*$/i.exec(text.trim());
   if(short){
    const kind=/팔/.test(short[2]!)?'sell':'buy',n=short[1]!;
    const qty=spokenScu(({한:'1',두:'2',세:'3',네:'4'} as Record<string,string>)[n]??n);
    const rows=kind==='buy'?tradeDeck.control.purchases:tradeDeck.control.holdings;
    if(!qty||!rows.length)return t('현재 품목과 수량을 확인하세요.','Check the current item and quantity.');
    return choose(rows,r=>r.label+' · '+r.qty+' SCU',row=>{
     if(qty>row.qty||qty%row.box)return t('현재 수량과 상자 크기를 확인하세요. 다른 규격은 매입 기록에서 선택하세요.','Check the quantity and box size. Use Record buy for another box size.');
     unitFollowup.current={stamp:actionId,until:Date.now()+90000,kind,index:rows.indexOf(row),qty};
     return row.label+' '+qty+' SCU · '+t('실제 단가는 얼마였나요?','What was the actual unit price?');
    },t('어느 화물인가요?','Which cargo?'));
   }
   if(priceReply&&form&&form.stamp===actionId&&form.until>Date.now()){
    const row=(form.kind==='buy'?tradeDeck.control.purchases:tradeDeck.control.holdings)[form.index];
    const unit=Number(priceReply[1]!.replaceAll(',','')),amount=Math.round(unit*form.qty*100)/100;
    if(!row||unit<=0||!Number.isFinite(amount))return t('실제 단가를 다시 말씀해 주세요.','Repeat the actual unit price.');
    unitFollowup.current=null;
    return tradeOffer({kind:'event',runId:activeTrade.id,event:{id:crypto.randomUUID(),at:new Date().toISOString(),kind:form.kind,lotId:form.kind==='buy'?crypto.randomUUID():row.lotId,commodityId:row.commodityId,boxSize:row.box,quantity:form.qty,amount,ownership:'owned',terminalId:trade.position,note:''}},row.label+' '+form.qty+' SCU × '+unit+' aUEC · '+t(form.kind==='buy'?'매입':'판매',form.kind));
   }
  }
  if(/무역.*(출발|도착)|trade (depart|arrive)/i.test(text)&&activeTrade&&trade){
   const arriving=/도착|arrive/i.test(text),at=arriving?trade.target:tradeDeck?.control.buyer;
   if(!at||(!arriving&&(trade.target!==null||trade.position===at)))return t('현재 위치와 무역 목표를 확인하세요.','Check the current position and sale target.');
   return tradeOffer({kind:'event',runId:activeTrade.id,event:{id:crypto.randomUUID(),kind:arriving?'arrive':'depart',at:new Date().toISOString(),terminalId:at,note:''}},terminal(at)+(arriving?t(' 무역 도착 기록',' · record trade arrival'):t(' 방면 무역 출발 기록',' · record trade departure')));
  }
  if(/샀어|매입했|매입 완료|bought/i.test(text)&&!/어디|팔|where/i.test(text)){
   if(!activeTrade||!trade||!market)return t('개인 무역 운항을 열고 거래소를 확인하세요.','Open a personal expedition and check its terminal.');
   if(trade.target!==null)return t('먼저 거래소 도착을 기록해 주세요.','Record arrival at the terminal first.');
   const amount=text.match(/([\d,]+)\s*(?:SCU|에스씨유)/i),price=text.match(/(?:단가|개당|at)\s*([\d,]+(?:\.\d+)?)/i);
   if(!amount||!price)return t('품목, 수량, 실제 단가를 알려 주세요. 예를 들어 “티타늄 8 SCU 단가 100에 샀어”예요.','Give the commodity, quantity and unit price, e.g. “bought titanium 8 SCU at 100”.');
   const units=Number(amount[1]!.replaceAll(',','')),total=Math.round(units*Number(price[1]!.replaceAll(',',''))*100)/100;
   if(!Number.isSafeInteger(units)||units<=0||!Number.isFinite(total)||total>trade.cash)return t('수량 또는 현재 무역 자본을 확인하세요.','Check the quantity and available cash.');
   if(units+personal>activeTrade.options.capacity)return t('개인 무역 함선의 적재 한도를 초과해요.','This exceeds the trade ship capacity.');
   const q=normalized(text),candidates=market.commodities.filter(c=>[c.name,goods(c.id)].some(n=>q.includes(normalized(n))));
   return choose(candidates,c=>goods(c.id),c=>{
    const record=(size:number)=>tradeOffer({kind:'event',runId:activeTrade.id,event:{kind:'buy',id:crypto.randomUUID(),at:new Date().toISOString(),lotId:crypto.randomUUID(),terminalId:trade.position,commodityId:c.id,ownership:'owned',quantity:units,boxSize:size,amount:total,note:''}},goods(c.id)+' '+units+' SCU · '+size+' SCU/'+t('상자','box')+' · '+total.toLocaleString()+' aUEC '+t('매입 기록','purchase')+(room!==null&&units>room?t(' · 다음 계약 픽업 전에 공간 확보 필요',' · free space before the next freight pickup'):''));
    const sizes=[1,2,4,8,16,24,32].filter(n=>units%n===0);
    return choose(sizes,n=>n+' SCU',record,t('실제로 실은 상자는 몇 SCU짜리인가요?','What size boxes did you load?'));
   },t('어떤 품목인가요?','Which commodity?'));
  }
  if(/팔|판매|sell|sold/i.test(text)){
   if(!trade||!activeTrade||!lots.length)return t('개인 무역 장부에 선내 화물을 먼저 등록해 주세요.','Register your cargo in the personal trade ledger first.');
   if(!market)return t('시세 자료를 준비 중이에요. 잠시 뒤 다시 요청하세요.','Market data is unavailable. Try again shortly.');
   const record=/팔았|판매 완료|sold/i.test(text),q=normalized(text);
   const remembered=follow.current?.revision===revision?follow.current:null;
   const mentioned=market.commodities.filter(c=>[goods(c.id),c.name].some(n=>n&&q.includes(normalized(n))));
   if(mentioned.length&&!mentioned.some(c=>lots.some(l=>l.commodityId===c.id)))return t('그 품목은 선내 개인 화물에 없어요. 거래 장부를 확인해 주세요.','That commodity is not aboard. Check the personal ledger.');
   const named=lots.filter(l=>[goods(l.commodityId),market.commodities.find(c=>c.id===l.commodityId)?.name].some(n=>n&&q.includes(normalized(n))));
   const quantity=text.match(/(\d[\d,]*)\s*(?:scu|에스씨유|만\s*팔|\s+팔았)/i);
   const opt=named.length?named:remembered?lots.filter(l=>l.id===remembered.lot):lots;
   return choose(opt,l=>goods(l.commodityId)+' '+l.quantity+' SCU · '+l.boxSize+' SCU/상자',async lot=>{
    const units=quantity?Number(quantity[1]!.replaceAll(',','')):lot.quantity;
    if(/어디|시세|추천|where|recommend/i.test(text))return compareSales(market,lot.commodityId,units);
    if(record){
     if(trade.target!==null)return t('장부에서 거래소 도착을 먼저 확인하세요.','Confirm arrival in the ledger first.');
     const unit=text.match(/(?:단가|개당|at)\s*([\d,]+(?:\.\d+)?)/i);
     if(!quantity||!unit){recordContext.current={lot:lot.id,revision};return t('실제 판매량과 단가가 얼마였나요? 예를 들어 “티타늄 80 SCU 단가 2000에 팔았어”라고 해 주세요.','Give the quantity and actual unit price, for example “sold titanium 80 SCU at 2000”.');}
     if(units<1||units>lot.quantity||units%lot.boxSize)return t('보유량과 상자 단위를 확인해 주세요.','Check the holding and box size.');
     const total=Math.round(units*Number(unit[1]!.replaceAll(',',''))*100)/100;
     return tradeOffer({kind:'event',runId:activeTrade.id,event:{id:crypto.randomUUID(),kind:'sell',at:new Date().toISOString(),lotId:lot.id,terminalId:trade.position,quantity:units,amount:total,note:''}},terminal(trade.position)+' · '+goods(lot.commodityId)+' '+units+' SCU · '+total.toLocaleString()+' aUEC '+t('판매 기록','sale entry'));
    }
    const terminals=market.terminals.filter(p=>[p.name,p.location,tradeLabel(p.name,'places',locale),tradeLabel(p.location,'places',locale)].some(n=>n&&q.includes(normalized(n))));
    if(!terminals.length&&remembered)return planSale(lot,remembered.at,units);
    if(!terminals.length&&goal&&goal.lotId===lot.id&&/거기|there|만\s*팔/.test(text))return planSale(lot,goal.terminalId,units);
    const candidates=terminals.length?terminals:market.terminals.filter(p=>market.quotes.some(row=>row.terminalId===p.id&&row.commodityId===lot.commodityId&&(row.sell??0)>0));
    return choose(candidates,p=>terminal(p.id),p=>planSale(lot,p.id,units),t('어느 거래소에서 팔까요?','Which terminal will you sell at?'));
   },t('어느 선내 화물인가요?','Which cargo lot?'));
  }
  if(social&&!businessWords.test(text)&&!inTask){jokeContext.current.offer=Date.now()+30000;return t(jokeOfferKo,jokeOfferEn);}
  return t('경유지 변경, 수신 계약 추가·제외, 판매 계획이나 실제 판매 기록을 말해 주세요.','Request a stop, add or remove a contract, plan a sale or record an actual sale.');
 }
 async function execute(command:string):Promise<string|MarketReply|void>{
  if(command==='ui-language:en'||command==='ui-language:ko'||command==='ui-language:mix'){
   const language=command.slice(12);
   const [path,search]=location.hash.split('?');
   const query=new URLSearchParams(search);
   if(query.get('lang')!==language){
    query.set('lang',language);
    location.hash=(path||'#/division')+'?'+query;
   }
   return;
  }
  try{
   if(command.startsWith('inbox:')){
    const [,stamp,op,index]=command.split(':');
    if(!inbox||stamp!==inboxId||op!==inbox.action||changingInbox.current||pendingRef.current)return stale();
    changingInbox.current=true;
    try{
     if(op==='start'){if(!flight.progress('start',session))return stale();location.hash='#/operations?lang='+locale;return t('운송을 시작합니다.','Haul started.');}
     if(op==='plan'){
      const manualJobs=session.draft.jobs.filter(j=>!j.signature&&routeReady(j));
      const jobs=[...manualJobs,...readyCards];
      flight.change({...session.draft,jobs,partner:planningPartner(jobs,session.draft.partner),partnerSelected:true,reviewed:false});
      flight.calculate(()=>{location.hash='#/map?lang='+locale;});
      return t('준비된 계약으로 경로를 계산합니다.','Planning the ready contracts.');
     }
     const job=additions[Number(index)];if(op!=='add'||!job)return stale();
     const result=await flight.previewCopilotEdit({add:job});await result.apply();
     undoRef.current={undo:result.undo};return t('계약을 추가하고 남은 경로를 계산했어요.','Contract added and remaining route updated.');
    }finally{changingInbox.current=false;}
   }
   if(command==='mode-flight'||command==='mode-trade'){
    unitFollowup.current=null;filling.current=null;manual.current=null;proposal(null);choiceRef.current=null;setChoices([]);setBuyerMenu(null);setManualMode({flightStart,tradeId,mode:command==='mode-flight'?'flight':'personal'});
    return;
   }
   if(command.startsWith('trade-action:')){
    const [,stamp,op,index,quantity,price,box]=command.split(':');
    if(op==='start'&&usingTradeDeck()&&!activeTrade&&staged&&stamp===actionToken){
     await store.dispatch({kind:'startNavigator',id:crypto.randomUUID()},store.raw);
     return t('무역을 시작합니다.','Trade started.');
    }
    if(!usingTradeDeck()||!tradeDeck||!activeTrade||!trade||stamp!==actionToken||tradeCommandBusy.current)return stale();
    tradeCommandBusy.current=true;
    try{
     const c=tradeDeck.control,idx=Number(index);
     const save=(event:Extract<SuiteCommand,{kind:'event'}>['event'])=>store.dispatch({kind:'event',runId:activeTrade.id,event},store.raw);
     const event={id:crypto.randomUUID(),at:new Date().toISOString(),note:''};
     if(op==='depart'||op==='arrive'){
      const at=op==='arrive'?trade.target:c.buyer;
      if(c.action!==op||!at)return stale();
      await save({...event,kind:op,terminalId:at});return terminal(at);
     }
     if(op==='buyer'){
      const choice=menu?.rows[idx];if(!choice)return stale();
      await store.dispatch({kind:'saleGoal',runId:activeTrade.id,goal:{lotId:choice.lotId,terminalId:choice.terminalId,quantity:choice.quantity,sinceEvent:activeTrade.events.length}},store.raw);
      setBuyerMenu(null);return choice.label;
     }
     if(op==='dismiss'){setBuyerMenu(null);return;}
     if(op==='prev'||op==='next'){
      const lastPage=Math.ceil(Math.max(c.purchases.length,c.holdings.length)/perPage)-1;
      setRowPage({raw:store.raw,index:Math.max(0,Math.min(lastPage,pageIndex+(op==='next'?1:-1)))});return;
     }
     if(trade.target!==null||!Number.isInteger(idx))return stale();
     const row=(op==='buy'?c.purchases:c.holdings)[pageIndex*perPage+idx];
     if(!row)return stale();
     if(op==='compare'){
      if(!market)return t('시세 준비 중','Loading prices');
      await refreshCommodity(market,row.commodityId).catch(()=>{});
      const data=marketWithRecentQuotes(market);
      const rows=remainingBuyers(data,activeTrade,trade,row,fieldReports).map(o=>({
       terminalId:o.terminalId,quantity:o.fill,lotId:row.lotId,label:remainingBuyerLabel(o,terminal(o.terminalId),en)
      }));
      if(!rows.length)return t('현재 패치의 최근 24시간 내 수요 보고가 없어요.','No reported demand in the past 24 hours for this patch.');
      setBuyerMenu({id:actionId,token:crypto.randomUUID(),rows});return t('판매처 선택에서 비교하세요.','Choose a buyer to compare offers.');
     }
     const units=Number(quantity),unit=Number(price),size=Number(box),amount=Math.round(units*unit*100)/100;
     if((op!=='buy'&&op!=='sell')||!Number.isSafeInteger(units)||units<1||units>row.qty||![1,2,4,8,16,24,32].includes(size)||units%size||!Number.isFinite(unit)||unit<=0||!Number.isSafeInteger(Math.round(amount*100)))return t('수량·상자·실제 단가를 확인하세요.','Check quantity, box size and actual unit price.');
     if(op==='buy'){
      if(units+personal>activeTrade.options.capacity||amount>trade.cash)return t('적재 한도와 자금을 확인하세요.','Check capacity and available funds.');
      await save({...event,kind:'buy',terminalId:trade.position,lotId:crypto.randomUUID(),commodityId:row.commodityId,quantity:units,boxSize:size,amount,ownership:'owned'});
     }else{
      if(size!==row.box)return stale();
      await save({...event,kind:'sell',terminalId:trade.position,lotId:row.lotId,quantity:units,amount});
     }
     return row.label+' '+units+' SCU · '+t('기록했습니다.','Recorded.');
    }finally{tradeCommandBusy.current=false;}
   }
   const place=/^receipt-place:([a-f0-9-]{36}):(heard|review|reply):(.+)$/u.exec(command);
   if(place){
    const entry=filling.current,menu=entry?.placePrompt,scope=entry?.draft.quantityPlace;
    if(!menu||!scope||place[1]!==menu.id||Date.now()>entry.until)return stale();
    const option=place[2]==='reply'?1+listedPlaceChoice(place[3]!,scope):Number(place[3]);
    let reply:string;
    if(Number.isInteger(option)&&option>0&&option<=menu.names.length){
     reply=receiptRequest(option+'번',place[2]==='review')??stale();
    }else{
     entry.placePrompt={id:crypto.randomUUID(),names:menu.names};
     reply=t('목록에 있는 거점 이름이나 번호를 말씀해 주세요. ','Say a listed place or number. ')+menu.names.join(' / ');
    }
    setAnswer(reply);return reply;
   }
   const estimate=/^receipt-review:([a-f0-9-]{36}):(.+)$/u.exec(command);
   if(estimate){
    const [,stamp,body]=estimate;
    const valid=receiptAddress(body!)?stamp===receiptView:stamp===filling.current?.quantityPrompt&&/^[1-9]\d?$/.test(body!);
    const reply=valid?(receiptRequest(body!,true)??stale()):stale();setAnswer(reply);return reply;
   }
   const amendment=/^receipt-amend:([a-f0-9-]{36}):(.+)$/u.exec(command);
   if(amendment){const reply=amendReceipt(amendment[1]!,amendment[2]!);setAnswer(reply);return reply;}
   if(command.startsWith('receipt-say:')){
    ++generation.current;
    const view=command.slice(12,48);
    if(view!==receiptView||command[48]!==':'){filling.current=null;const reply=stale();setAnswer(reply);return reply;}
    const body=command.slice(49);
    const reply=(isReceiptRemoval(body)?await interpret(body):receiptRequest(body))??t('어느 계약인가요?','Which receipt?');setAnswer(reply);
    if(pendingRef.current&&pendingRef.current.label.length>210)return t('변경 내역이 길어요. 웹 네비게이션에서 전체 화물과 수량을 확인하고 적용해 주세요.','Review the full manifest and apply it in web navigation.');
    return reply;
   }
   if(command.startsWith('copilot-say:')){
    const serial=++generation.current;
    const result=await interpret(command.slice(12));
    if(serial!==generation.current||!result)return;
    setAnswer(result);return result;
   }
   const decision=/^copilot-(apply|cancel):(.+)$/.exec(command);
   if(decision){const result=await decide(decision[2]!,decision[1]==='apply');setAnswer(result);return result;}
   const quote=/^quote-(buy|sell|both):(\d+)(?::(\d+))?$/.exec(command);
   if(quote){
    const data=dock.read()?.market??market??await loadMarket(),id=Number(quote[2]),units=quote[3]?Number(quote[3]):undefined;
    await refreshCommodity(data,id).catch(()=>{});const prices=marketWithRecentQuotes(data);
    const sides:('buy'|'sell')[]=quote[1]==='both'?['buy','sell']:[quote[1] as 'buy'|'sell'];
    const quotes:SpokenQuote[]=[];
    const text=sides.map(side=>priceAnswer(prices,side,id,en,units,quotes)).join(' / ');
    return {text,quotes:quotes.length===sides.length?quotes:[]};
   }
   if(command==='complete-flight:'+stepId&&stepId){flight.progress('complete',session);return;}
   const view=dock.read();if(view){view.onCommand(command);return;}
   if(['open-flight','show-my-work','open-trade','show-prices'].includes(command))location.hash=(command==='open-flight'||command==='show-my-work'?'#/operations?lang=':'#/division?facility=trade&room='+(command==='show-prices'?'market':'trade-operations')+'&lang=')+locale;
  }catch(e){
  const detail=e instanceof Error?e.message:'';
  const message=detail&&(!en||!/[가-힣]/.test(detail))?detail:stale();
  setAnswer(message);return message;
 }
 }
 const stepId=useMemo(()=>flight.active&&!flight.blocked&&!flight.busy&&!flight.receiptChanges.length&&visit?crypto.randomUUID():undefined,[session,flight.active,flight.blocked,flight.busy,flight.receiptChanges.length,visit]);
 const step=visit?.jumps[run?.jump??0]?'jump':visit?.events.some(e=>e.type==='departure')?'departure':visit?.events.every(e=>e.type==='pickup')?'pickup':visit?.events.every(e=>e.type==='delivery')?'delivery':'stop';
 function display():CompanionSummary{
  const view=dock.read()?.summary;
  const partner=plan||run||session.draft.partnerSelected||session.draft.partner==='navigator' ? (plan?.mode==='simple'?'operator':session.draft.partner) : undefined;
  if(view?.mode==='fleet'&&!prefer)return {...view,partner,switchable:true};
  if(usingTradeDeck()){
   if(!tradeDeck&&staged){
    const itinerary=[staged.options.originId,...staged.route.legs.map(l=>l.destinationId)].map(terminal).join(' → ');
    return {mode:'personal',title:t('무역 시작 대기','Trade ready'),lines:[itinerary,staged.name],switchable:true,partner,
     tradeAction:{action:'start',id:actionToken,prev:false,next:false,buy:[],sell:[],buyers:[]}};
   }
   if(!tradeDeck)return {mode:'personal',title:t('무역','Trade'),lines:[t('무역 계획에서 관제로 인계하세요.','Start a route in trade control.')],switchable:true,partner};
   const {control,...summary}=tradeDeck;
   const rows=(items:typeof control.holdings)=>items.slice(pageIndex*perPage,(pageIndex+1)*perPage).map(row=>({label:row.label.slice(0,100),qty:row.qty,box:row.box,...('suggested' in row?{suggested:row.suggested}:{})}));
   return {...summary,...(menu?{lines:menu.rows.map(r=>r.label).slice(0,6)}:{}),partner,switchable:true,tradeAction:{id:actionToken,...(control.partial&&!menu&&pageIndex===0?{remaining:control.partial.lot.quantity}:{}),prev:pageIndex>0,next:(pageIndex+1)*perPage<Math.max(control.purchases.length,control.holdings.length),action:menu?'buyer':control.action,buy:rows(control.purchases),sell:rows(control.holdings),buyers:menu?.rows.map(r=>r.label.slice(0,160))??[]}};
  }
  const fallback:CompanionSummary={mode:flight.active||inbox?'flight':'personal',title:t('운항 네비게이션','Navigation'),lines:[task,sale].filter(Boolean),guidance:{task:(task||sale||tradeBrief).slice(0,220),destination:destination?name(destination.locationId):tradeBrief,load:task.slice(0,220)},step,stepId};
  const main=(selectedMode==='flight'||!selectedMode&&!!inbox)&&view?.mode!=='flight'?{...fallback,mode:'flight' as const,lines:task?[task]:[t('운송 시작 대기','Waiting for a haul')],guidance:{task,destination:destination?name(destination.locationId):''}}:view??fallback,notes=[...main.lines,...(!view||view.mode!=='flight'?[task]:[]),...(selectedMode==='flight'?[]:[sale||tradeBrief]),suggestion].filter(Boolean);
  const jump=visit?.jumps[run?.jump??0];
  const events=jump||run?.finished?[]:(destination?.events??[]).filter(e=>(e.type==='pickup'||e.type==='delivery')&&!e.reservationContinuation);
  const navigation=main.mode==='flight'&&run&&plan?{
   destination:(run.finished?'':jump?jump.exitName:destination?name(destination.locationId):'').slice(0,100),
   departureId:!jump&&visit?.events.length&&visit.events.every(e=>e.type==='departure')?visit.locationId:undefined,
   destinationId:jump?.exitId??destination?.locationId,targetVisit:run.index+(destination!==visit&&!jump?2:1),startedAt:run.since!==null&&run.started?run.startedAt??undefined:undefined,
   ship:shipLabel(plan.ship.id,plan.ship.name,locale).slice(0,100),shipArt:shipImageRecord(plan.ship.id)?.file??'',
   visitNumber:Math.min(run.index+1,plan.visits.length),visitCount:plan.visits.length,finished:!!run.finished,route:run.finished?[]:visits.slice(0,256).map(v=>name(v.locationId).slice(0,100)),routeIds:run.finished?[]:visits.slice(0,256).map(v=>v.locationId),
   cargo:events.slice(0,128).map(e=>({action:e.type as 'pickup'|'delivery',item:tradeLabel(e.commodity,'goods',locale).slice(0,100),scu:e.pickupQuantityUnknown||!e.scu?null:e.scu})),
   extra:Math.max(0,events.length-128)
  }:undefined;
  return {...main,inbox:main.mode==='flight'?inbox:undefined,switchable:true,navigation,partner,lines:[...new Set(notes.length?notes:[recommendation])].slice(0,6),guidance:{...main.guidance,task:[main.guidance?.task,selectedMode==='flight'?'':sale,suggestion].filter(Boolean).join(' / ').slice(0,220)||recommendation.slice(0,220)}};
 }
 const status=useCompanionLink(enabled,{language:locale,routeReadback:!!pending?.routeList,receiptReadback:!!pending?.receipt,rideChat:false,display,receiptView,receiptHints,placePrompt:()=>filling.current&&filling.current.until>Date.now()?filling.current.placePrompt:undefined,quantityPrompt:()=>filling.current&&filling.current.until>Date.now()?filling.current.quantityPrompt:undefined,receiptFollowup:()=>!!filling.current&&filling.current.until>Date.now(),awaitingDetails:()=>manual.current?.stamp===live.current&&manual.current.until>Date.now()||unitFollowup.current?.stamp===actionId&&unitFollowup.current.until>Date.now(),proposal:pending&&(pending.routeList||pending.label.length<=210)?pending.id:undefined,proposalText:pending?.label,execute,clear});
 const linkLabel:Record<string,string>={connected:t('앱 연결됨','App connected'),older:t('음성 편집은 앱 업데이트 필요','Update app for voice editing'),offline:t('네비게이션 연결 대기','Waiting for companion'),busy:t('다른 탭 연결 중','Connected in another tab'),upgrade:t('앱 업데이트 필요','App update required'),connecting:t('연결 중','Connecting')};
 return <><button type="button" className="space-group-button" aria-haspopup="dialog" onClick={()=>show(true)}><svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><circle cx="24" cy="24" r="18"/><path d="m32 13-5 15-12 7 5-16Z"/></svg><span><small>STAM / NAVIGATION</small><strong>{t('네비게이션','NAVIGATION')}</strong></span><span className="space-group-chevron" aria-hidden="true">›</span></button>{opened&&createPortal(<dialog className="copilot-dialog" ref={dialog} onClose={()=>show(false)} aria-labelledby="copilot-heading"><header><h2 id="copilot-heading">{t('운항 네비게이션','Navigation')}</h2><button onClick={()=>dialog.current?.close()}>{t('닫기','Close')}</button></header>
 <p className="copilot-position">{task||sale||recommendation}</p>{task&&sale&&<p>{sale}</p>}
 <p>{t('수신 계약','Received contracts')} {flight.receipts.cards.length} · {enabled?linkLabel[status]:t('웹에서 사용 중','Web only')}</p>
 <div className="copilot-connection-actions">
  <a className="copilot-download" href={downloadUrl} target="_blank" rel="noopener noreferrer">
   <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
   {t('네비게이션 다운로드','Download navigation')}
  </a>
  <button aria-pressed={enabled} onClick={()=>{if(enabled)clear();setEnabled(!enabled);}}>{enabled?t('네비게이션 연결 해제','Disconnect STAM Navigation'):t('네비게이션 연결','Connect STAM Navigation')}</button>
 </div>
 <details><summary>{t('네비게이션 함선 목록','Navigation fleet')}</summary><label>{t('기종 찾기','Find a model')} <input value={shipQuery} onChange={e=>setShipQuery(e.target.value)} placeholder="M80, Gladius, Carrack"/></label><small>{findShip?fleetHits.length:navigationFleet.ships.length} {t('개 기종·파생형','models and variants')}</small>{findShip&&<ul style={{maxHeight:210,overflowY:'auto'}}>{fleetHits.map(ship=><li key={ship.id}>{en?ship.name:ship.ko+' · '+ship.name}</li>)}</ul>}</details>
 <label><input type="checkbox" checked={social} onChange={e=>setSocial(e.target.checked)}/>{t("아재개그","Dad jokes")}</label>
 <form onSubmit={e=>{e.preventDefault();if(input.trim())void execute('copilot-say:'+input.trim());setInput('');}}><label htmlFor="copilot-request">{t('네비게이션에 요청','Ask navigation')}</label><div><input id="copilot-request" maxLength={160} value={input} onChange={e=>setInput(e.target.value)} placeholder={t('로어빌 다음에 에어리어18 들러','Stop at Lorville')}/><button>{t('전달','Send')}</button></div></form>
 <div className="copilot-actions">{[t('다음에 뭐 해?','Next task'),t('매입 여유 추천','Recommend free space'),t('새 미션 등록','New mission'),t('받은 미션 추가','Add received contract'),...(flight.active?[t('미션 제외','Remove contract'),t('경로 다시 짜줘','Recalculate route')]:[]),...(goal&&flight.active?[t('판매처를 항로에 추가','Add sale stop')]:[])].map(s=><button key={s} onClick={()=>void execute('copilot-say:'+s)}>{s}</button>)}</div>
 <p role="status" className="copilot-answer">{answer}</p>{choices.map((c,i)=><button key={i} onClick={()=>void execute('copilot-say:'+String(i+1))}>{i+1}. {c.label}</button>)}{pending&&<div className="copilot-actions"><button onClick={()=>void execute('copilot-apply:'+pending.id)}>{t('적용','Apply')}</button><button onClick={()=>void execute('copilot-cancel:'+pending.id)}>{t('취소','Cancel')}</button></div>}</dialog>,document.body)}</>;
}
