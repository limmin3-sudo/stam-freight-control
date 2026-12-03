import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {PlayerPosition} from './PlayerPosition';
import {useLogReceipts} from './use-log-receipts';
import {useContractScreens} from './use-contract-screens';
import {ContractScreenReader,ScreenOriginals} from './ContractScreenReader';
import {withScreens} from './contract-screen';
import {receiptCategory} from '../../../integration/log/read-assist.mjs';
import {placeName,receiptRouteLabel,routeReady,missingStopPrompt} from './mission-trial';
import korean from '../../../data/stam-korean.json';
import './navigator-reader.css';

function Reader(){
 const [video,setVideo]=useState<HTMLVideoElement|null>(null);
 const receipts=useLogReceipts(),archive=useContractScreens(receipts.cards);
 const en=new URLSearchParams(location.search).get('lang')==='en';const n=en?1:0;
 const place=receipts.lastPlace;
 const places:Record<string,string>=korean.places;
 return <><header><small>STAM NAVIGATOR</small><h1>{en?'Accepted contracts':'수락한 운송 계약'}</h1></header>
  {place&&<p>{place.kind==='inventory'?(en?'Last inventory request':'마지막 창고 조회'):(en?'Last projected route origin':'마지막 항로 계산 출발지')} · {en?place.name:places[place.name]||place.name} · <time dateTime={place.at}>{new Date(place.at).toLocaleString(en?'en':'ko-KR')}</time> · Game.log {place.line}
    {place.changedAt&&<> · {en?'Inventory location changed':'이후 창고 위치 변경'} <time dateTime={place.changedAt}>{new Date(place.changedAt).toLocaleTimeString(en?'en':'ko-KR')}</time></>}</p>}
  <ContractScreenReader en={en} locked={receipts.phase==='mixed'||receipts.cached} jobs={receipts.cards.map(j=>withScreens(j,archive.frames[j.id]||[]))} frames={archive.frames} attach={archive.attach} onVideo={setVideo}/>
  <PlayerPosition video={video} en={en}/>
  {archive.syncPending&&<p role="status">{en?'Original saved · retrying sync':'원본 저장됨 · 동기화 재시도 중'}</p>}
  {archive.error&&<p role="alert">{en?'Originals unavailable':'원본 저장소를 열 수 없습니다.'}</p>}
  {!receipts.cards.length&&<p>{en?'Waiting for accepted contracts in Game.log.':'Game.log에서 수락한 계약을 기다립니다.'}</p>}
  {receipts.cards.filter(j=>j.state!=='ended').map(raw=>{
    const frames=archive.frames[raw.id]||[],job=withScreens(raw,frames);
    return <article key={job.id}><small>{job.id.slice(-8)}</small><h2>{job.title[n]}</h2>
     {job.state!=='conflict'?<p>{receiptRouteLabel(job,en)}</p>:<p>{en?'Conflicting records':'기록 충돌'}</p>}
     {job.state==='incomplete'&&!routeReady(job)&&receiptCategory(job)==='freight'&&<p>{missingStopPrompt(job,en)}</p>}
     {!job.rewardUnknown&&<b>{job.pay.toLocaleString()} aUEC</b>}
     {job.shipments.map(r=><p key={r.id}>{r.cargo[n]} · {r.scu||'?'} SCU · {r.pickupFacility?.[n]||placeName(r.from,n)} → {r.deliveryFacility?.[n]||placeName(r.to,n)}</p>)}
     <ScreenOriginals frames={frames} en={en}/></article>;
  })}</>;
}
createRoot(document.querySelector('#root')!).render(<Reader/>);
