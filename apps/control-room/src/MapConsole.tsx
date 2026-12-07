import {MapSaleGoal} from './MapSaleGoal';
import {useChartLook} from './use-chart-look';
import {quantityBasis} from './quantity-basis';
import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import type {useFlight} from './use-flight';
import type {Locale} from './navigation';
import {NavigationChart} from './NavigationChart';
import {PositionMap} from './PositionMap';
import type {ChartCommand} from './NavigationChart';
import {currentLocationData} from './personal-locations.mjs';
import {PortSearch} from './PortSearch';
import {placeName} from './mission-trial';
const CargoViewport=lazy(()=>import('./CargoWorkspace').then(m=>({default:m.CargoViewport})));
import type {CargoShip,Packing} from './cargo-plan.mjs';
import './map-console.css';

export function MapConsole({flight,locale}:{flight:ReturnType<typeof useFlight>;locale:Locale}){
 const {plan,run}=flight.session;
 // Review variants share the same real map and flight state. The approved shell stays unchanged.
 const {look,choose:chooseLook,saved:lookSaved}=useChartLook();
 const [selected,setSelected]=useState(Math.min(run?.index||0,Math.max(0,(plan?.visits.length||1)-1)));
 const [command,setCommand]=useState<ChartCommand>();
 const [orbits,setOrbits]=useState(true),[explore,setExplore]=useState(!plan),[cargo,setCargo]=useState(false),[box,setBox]=useState<string|null>(null),[location,setLocation]=useState('');
 const [browseSystem,setBrowseSystem]=useState('');
 const [quality,setQuality]=useState(()=>{try{return localStorage.getItem('vh-map-quality')||'high';}catch{return 'high';}});
 const en=locale==='en',t=(ko:string,english:string)=>en?english:ko,where=(id:string)=>placeName(id,locale==='ko'?0:1);
 const send=(next:Omit<ChartCommand,'serial'>)=>{if(['system','galaxy','home'].includes(next.kind))setLocation('');setCommand({...next,serial:performance.now()});};
 const stops=useRef<HTMLOListElement>(null);
 const current=Math.min(run?.index||0,Math.max(0,(plan?.visits.length||1)-1));
 useEffect(()=>{setSelected(current);setLocation('');setCargo(false);setBox(null);},[plan,current]);
 useEffect(()=>{stops.current?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'});},[selected]);
 const stopGroups=useMemo(()=>{
  const groups:{locationId:string;indices:number[]}[]=[];
  plan?.visits.forEach((visit,index)=>{
   const last=groups.at(-1);
   if(last?.locationId===visit.locationId)last.indices.push(index);
   else groups.push({locationId:visit.locationId,indices:[index]});
  });
  return groups;
 },[plan]);
 const visit=plan?.visits[selected];
 const previewPacking=useMemo(()=>visit?{...visit.packing,capacity:plan?.capacity||0,used:visit.load} as Packing:null,[visit,plan?.capacity]);
 const minutes=(seconds:number)=>`${Math.max(0,Math.round(seconds/60)).toLocaleString()} ${t('분','min')}`;
 const chooseLocation=(id:string)=>{
  setLocation(id);setBox(null);
  if(plan?.visits[selected]?.locationId===id)return;
  const next=plan?.visits.findIndex((v,i)=>i>=current&&v.locationId===id)??-1;
  const fallback=plan?.visits.findIndex(v=>v.locationId===id)??-1;
  if(next>=0||fallback>=0)setSelected(next>=0?next:fallback);
 };
 const go=(index:number)=>{setSelected(index);setLocation(plan?.visits[index]?.locationId||'');setBox(null);send({kind:'leg',value:index});};
 const href=(screen:string)=>`#/${screen}?lang=${locale}`;
 const selection=visit?.packing.boxes.find(b=>b.boxId===box);
 const cargoName=(name:string)=>locale==='ko'?flight.session.draft.jobs.flatMap(j=>j.shipments).find(s=>s.cargo[1]===name)?.cargo[0]||name:name;
 return <section className="map-monitor" data-chart-look={look} aria-labelledby="chart-title">
  <nav inert={cargo} className="chart-navigation" aria-label={t('콘솔 이동','Console navigation')}><a href={href('mission')}>{t('미션 콘솔','Mission console')}</a><a href={href('map')} aria-current="page">{t('입체 항로지도','3D navigation')}</a><a href={href('operations')}>{t('관제 콘솔','Control console')}</a><select aria-label={t('표시 언어','Display language')} value={locale} onChange={e=>{window.location.hash=`#/map?lang=${e.target.value}`;}}><option value="ko">한국어</option><option value="mix">한/영</option><option value="en">English</option></select></nav>
  <div className="chart-layout" inert={cargo}>
   <section className="chart-space" aria-labelledby="chart-title">
    <header className="chart-title"><div><small>STAM / STELLAR CARTOGRAPHY</small><h1 id="chart-title" tabIndex={-1}>{t('입체 항로지도','3D navigation')}</h1></div><span><i/>{look==='hologram'?t('항법 홀로그램','NAVIGATION HOLOGRAM'):t('실사 항로지도','CELESTIAL NAVIGATION')}</span></header>
    <NavigationChart locale={locale} look={look} plan={plan} index={selected} command={command} orbits={orbits} quality={quality} onSelect={p=>chooseLocation(p.id)}/>
    <div className="chart-look-switch" role="group" aria-label={t('지도 표현','Map appearance')}>{(['physical','hologram'] as const).map(value=><button key={value} aria-pressed={look===value} onClick={()=>chooseLook(value)}>{value==='physical'?t('실사','Physical'):t('홀로그램','Hologram')}</button>)}{!lookSaved&&<small role="status">{t('선택을 저장하지 못했습니다.','Could not remember this choice.')}</small>}</div>
    <div className="chart-view-tools" aria-label={t('지도 시점','Map camera')}>
     <button onClick={()=>send({kind:'home'})}>{t('전체 보기','Reset view')}</button><button onClick={()=>send({kind:'top'})}>{t('위에서','Top view')}</button><button onClick={()=>send({kind:'zoom',value:1.3})} aria-label={t('확대','Zoom in')}>＋</button><button onClick={()=>send({kind:'zoom',value:1/1.3})} aria-label={t('축소','Zoom out')}>−</button><button aria-pressed={orbits} onClick={()=>setOrbits(!orbits)}>{t('궤도','Orbits')}</button>
    </div>
    {location&&<div className="chart-selected" aria-live="polite"><small>{t('선택한 거점','SELECTED LOCATION')}</small><strong data-value="place">{where(location)}</strong>{visit?.locationId===location&&<small>{t('운항 순서','Stop')} {String(selected+1).padStart(2,'0')} · {minutes(visit.elapsed)}</small>}<button onClick={()=>send({kind:'focus',id:location})}>{t('가까이 보기','Focus')} ↗</button></div>}
    <p className="chart-help">{t('드래그 회전 · 우클릭/Shift 이동 · 휠 확대 · 더블클릭 진입 · Esc 상위 보기','Drag to orbit · Right/Shift-drag to pan · Scroll to zoom · Double-click to enter · Esc to go up')}</p>
   </section>
   <aside className="chart-itinerary" aria-label={t('운항 순서','Flight itinerary')}>
    <header><small>FLIGHT / ITINERARY</small><h2>{t('방문 순서','Stop order')} <span>{stopGroups.length}</span></h2><p>{plan?t('거점 선택으로 지도와 작업을 함께 확인하세요.','Select a stop to inspect its route and tasks.'):t('미션을 선택하면 계산한 항로가 여기에 표시됩니다.','Your calculated route appears here after selecting contracts.')}</p>{plan&&<div className="chart-route-summary"><span>{t('작업 단계','Task steps')} <b>{plan.visits.length}</b></span><span>{t('총 예상','Estimated total')} <b>{minutes(plan.seconds)}</b></span><span>{plan.mode==='simple'?t('경로 전용','Route only'):t('경로 · 적재','Route & cargo')}</span></div>}{plan&&plan.visits.length>0&&<button className="chart-current-stop" onClick={()=>go(current)}>{run?.finished?t('마지막 방문 보기','View final stop'):run?.started?t('현재 작업으로','Current task'):t('출발지로','Departure')} ↗</button>}</header>
    {flight.receipts.positionTrack.length>0?<PositionMap track={flight.receipts.positionTrack} connected={flight.receipts.connection==='watching'} en={en}/>:<section className="position-map"><strong>{t('내 위치 · 좌표 대기','My position · Awaiting coordinates')}</strong><p>{t('STAM 앱을 실행하고 게임에서 r_DisplayInfo 3을 켜면 수신한 좌표와 이동 궤적이 여기에 표시됩니다.','Run STAM and enable r_DisplayInfo 3 in game to see the received coordinates and movement trail here.')}</p><button type="button" onClick={()=>flight.receipts.connectCompanion()}>{t('위치 연결 다시 시도','Reconnect position')}</button></section>}
    <MapSaleGoal locale={locale} focus={id=>{chooseLocation(id);send({kind:'focus',id});}}/>
    <button className="chart-explore-toggle" aria-expanded={explore} onClick={()=>setExplore(!explore)}>{t('거점 검색 · 항성계 탐색','Search · Explore systems')} <span>{explore?'−':'＋'}</span></button>
    {explore&&<section className="chart-explore"><PortSearch locale={locale} label={t('거점 검색','Search locations')} onSelect={id=>{chooseLocation(id);send({kind:'focus',id});}}/>
     <div className="chart-systems">{['stanton','pyro','nyx'].map((id,i)=><button key={id} aria-pressed={browseSystem===id} onClick={()=>{setBrowseSystem(id);send({kind:'system',id});}}>{locale==='ko'?['스탠턴','파이로','닉스'][i]:id.toUpperCase()}</button>)}<button onClick={()=>{setBrowseSystem('');send({kind:'galaxy'});}}>{t('항성계 전체','All systems')}</button></div>
     {browseSystem&&<div className="chart-systems" aria-label={t('행성 탐색','Explore planets')}>{currentLocationData().locations.filter(p=>p.system===browseSystem&&p.type==='Planet').map(p=><button type="button" key={p.id} onClick={()=>{setLocation(p.id);send({kind:'focus',id:p.id});}}>{where(p.id)}</button>)}</div>}
     <label>{t('화질','Quality')}<select value={quality} onChange={e=>setQuality(e.target.value)}><option value="normal">{t('보통','Normal')}</option><option value="high">{t('높음','High')}</option><option value="ultra">{t('최고','Ultra')}</option></select></label><small>{t('천체 크기와 근접 간격은 식별을 위한 표시 축척입니다.','Body sizes and nearby spacing use a readable display scale.')}</small>
    </section>}
    <ol className="chart-stops" ref={stops}>{plan&&stopGroups.map(group=><li className="chart-stop-group" key={group.indices[0]}>
     <strong data-value="place">{where(group.locationId)}</strong>
     <ol>{group.indices.map(index=>{const v=plan.visits[index]!;return <li key={index} data-active={selected===index} data-current={!!run?.started&&!run.finished&&current===index} data-complete={!!run?.started&&index<run.index}>
     <button className="chart-stop-select" aria-pressed={selected===index} aria-expanded={selected===index} aria-controls={`chart-stop-details-${index}`} onClick={()=>go(index)}><span className="chart-stop-number">{String(index+1).padStart(2,'0')}</span><span><strong>{v.events.map(e=>e.type==='pickup'?t('픽업','Pickup'):e.type==='delivery'?t('배송','Delivery'):e.type==='waypoint'?t('경유','Waypoint'):t('출발','Departure')).filter((name,i,list)=>list.indexOf(name)===i).join(' · ')}</strong><small>{index===0?t('출발','Departure'):v.leg.meters>=1e9?`${(v.leg.meters/1e9).toFixed(1)} Gm`:`${Math.round(v.leg.meters/1000).toLocaleString()} km`}{index>0?' · '+t('약 ','~')+minutes(v.seconds):''}{run?.started&&index<run.index?' · '+t('완료','Complete'):run?.started&&index===run.index?' · '+t('현재 작업','Current task'):''}</small></span></button>
     <div className="chart-stop-details" id={`chart-stop-details-${index}`} hidden={selected!==index}><p className="chart-stop-arrival">{t('누적 예상','Estimated elapsed')} {minutes(v.elapsed)}</p><ul className="chart-stop-events">{v.events.filter(e=>e.type==='pickup'||e.type==='delivery').map((event,i)=><li key={i} data-kind={event.type}><span>{event.type==='pickup'?'↑':'↓'}</span><div>{event.type==='pickup'?t('픽업','Pickup'):t('배송','Delivery')} · <span data-value="goods">{cargoName(event.commodity)}</span><small data-value="quantity">{event.reservationContinuation||event.reservationScu?t('배송 총량으로 공간 예약','Space reserved by delivery total'):event.pickupQuantityUnknown||plan.mode==='simple'&&!event.scu?t('수량 미확인','Quantity unknown'):`${event.scu} SCU`}{event.estimatedBoxes?' · '+t('상자 예상','Estimated boxes'):''}</small><small>{t('계약','Contract')} {event.missionId?.slice(-7)} · {quantityBasis(flight.session.draft.jobs.find(job=>job.id===event.missionId),locale)}</small>{event.type==='pickup'&&event.deliveryId&&<small data-value="place">→ {where(event.deliveryId)}</small>}</div></li>)}</ul>
     {!!v.jumps.length&&<p className="chart-jumps">{v.jumps.map(j=>`${where(j.entryId)} → ${where(j.exitId)}`).join(' / ')}</p>}
     {plan.mode!=='simple'&&<div className="chart-load"><span>{t('작업 후','After stop')} <b data-value="quantity">{v.load} SCU</b></span><meter min={0} max={Math.max(1,plan.capacity||0)} value={v.load}/>{selected===index&&<button onClick={()=>{setCargo(true);setBox(null);}}>{t('적재 3D 보기','Inspect cargo 3D')} ↗</button>}</div>}
     </div>{selected!==index&&<p className="chart-stop-counts">{v.events.filter(e=>e.type==='pickup').length>0&&<span>↑ {t('픽업','Pickup')} {v.events.filter(e=>e.type==='pickup').length}</span>}{v.events.filter(e=>e.type==='delivery').length>0&&<span>↓ {t('배송','Delivery')} {v.events.filter(e=>e.type==='delivery').length}</span>}</p>}
    </li>;})}</ol></li>)}</ol>
    <footer>{plan?.mode==='simple'&&<p>{t('거점 순서로 안내 중입니다. 적재를 마치면 완료를 알려 주세요.','Following stop order. Confirm when loading is complete.')}</p>}{plan&&run&&!run.started&&!run.finished
      ? <button type="button" className="chart-primary" disabled={flight.busy||flight.blocked} onClick={()=>{if(flight.progress('start',flight.session))window.location.hash=href('operations');}}>{t('운송 시작','Start haul')} →</button>
      : <a className="chart-primary" href={href(plan?'operations':'mission')}>{plan?t('관제 콘솔 열기','Open control console'):t('미션 콘솔로','Mission console')} ↗</a>}
      {flight.error&&<p role="alert">{flight.error}</p>}</footer>
   </aside>
  </div>
  {cargo&&plan&&visit&&plan.mode!=='simple'&&<dialog ref={node=>{if(node&&!node.open)node.showModal();}} className="chart-cargo-overlay" role="dialog" aria-modal="true" aria-label={t('거점 작업 후 적재','Cargo after this stop')} onCancel={e=>{e.preventDefault();setCargo(false);}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setCargo(false);}}}>
   <header><div><small>CARGO / HOLOGRAPHIC INSPECTION</small><h2>{where(visit.locationId)} · {t('작업 후 예상 배치','Planned load after stop')}</h2></div><button autoFocus onClick={()=>setCargo(false)}>{t('닫기','Close')} ×</button></header>
   <Suspense fallback={<p>3D…</p>}><CargoViewport ship={plan.ship as CargoShip} packing={previewPacking} locale={locale} selected={box} onSelect={setBox}/></Suspense>
   <p className="chart-cargo-caption">{selection?`${selection.size} SCU · ${where(selection.dropoffId)} · ${cargoName(selection.commodity)} · ${selection.missionId} · ${quantityBasis(flight.session.draft.jobs.find(job=>job.id===selection.missionId),locale)}`:t('상자를 선택하면 배송지와 소속 계약을 확인합니다. 운항 진행을 바꾸지 않는 계획 미리보기입니다.','Select a crate for destination and contract. This planned preview does not change flight progress.')}</p>
  </dialog>}
 </section>;
}
