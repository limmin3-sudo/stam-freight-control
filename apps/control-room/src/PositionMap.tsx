import {useEffect,useState} from 'react';
import type {PlayerFix} from '../../../integration/log/live-client.mjs';
import {fixLifetime,movementPlot,type Plane} from './position-track';

export function PositionMap({track,connected,en}:{track:PlayerFix[];connected:boolean;en:boolean}){
 const [now,setNow]=useState(Date.now),[local,setLocal]=useState(false),[plane,setPlane]=useState<Plane>('XY');
 const last=track.at(-1);
 useEffect(()=>{
  if(!last)return;
  // Expire the marker even when the service is silent or the shared window closes.
  const t=setTimeout(()=>setNow(Date.now()),Math.max(0,last.at+fixLifetime-Date.now())+10);
  return ()=>clearTimeout(t);
 },[last]);
 const t=(ko:string,english:string)=>en?english:ko;
 const placeName=(name:string)=>name==='Gaslight'?t('가스라이트','Gaslight'):t('로어빌','Lorville');
 if(!last)return <p>{t('네비게이션에서 게임 창을 공유하고 r_DisplayInfo 3을 켜면 좌표가 표시됩니다.','Share the game window in Navigator and enable r_DisplayInfo 3 to see your coordinates.')}</p>;
 const plot=movementPlot(track,local,plane)!;
 const current=plot.points.at(-1)!;
 const live=connected&&Math.max(now,Date.now())-last.at<fixLifetime;
 const radius=plot.radius>=1000?(plot.radius/1000).toLocaleString()+' km':plot.radius.toLocaleString()+' m';
 return <section className="position-map" data-live={live}>
  <strong>{live?t('현재 관측 위치','Observed player position'):t('마지막 확인 위치','Last observed position')}{last.place&&' · '+placeName(last.place)}</strong>
  <p>{t('성계 XYZ','Solar XYZ')} · {last.xyz.map(v=>(v/1000).toFixed(4)).join(' / ')} km</p>
  {last.local&&<p>{t('구역 XYZ','Local XYZ')} · {last.local.xyz.map(v=>v.toFixed(2)).join(' / ')} m</p>}
  <p>{t('좌표 수신 시각','Position fix time')} · <time dateTime={new Date(last.at).toISOString()}>{new Date(last.at).toLocaleTimeString(en?'en':'ko-KR')}</time></p>
  <div className="position-map-controls">{last.local&&<label><input type="checkbox" checked={local} onChange={e=>setLocal(e.target.checked)}/>{t('구역 기준','Local frame')}</label>}
   <label>{t('표시 평면','Plane')} <select value={plane} onChange={e=>setPlane(e.target.value as Plane)}>{(['XY','XZ','YZ'] as const).map(p=><option key={p}>{p}</option>)}</select></label>
  </div>
  <svg viewBox="0 0 200 200" width="200" height="200" role="img" aria-label={t('플레이어 이동 궤적','Player movement trail')+' · '+plane}>
   <path d="M10 100h180 M100 10v180 M10 10h180v180H10z" fill="none" stroke="currentColor" opacity=".35"/>
   {plot.segments.map((segment,i)=><g key={i}><circle cx={segment[0]![0]} cy={segment[0]![1]} r="1.8" fill="currentColor"/><polyline points={segment.map(p=>p.join(',')).join(' ')} fill="none" stroke="currentColor"/></g>)}
   {plot.anchors.map(({place,index})=>{const [x,y]=plot.points[index]!;return <g key={index}><rect x={x-3} y={y-3} width="6" height="6" fill="none" stroke="currentColor"/><text x={Math.max(34,Math.min(165,x))} y={y>22?y-8:y+16} textAnchor="middle" fill="currentColor" fontSize="8">{placeName(place)}</text></g>;})}
   <circle data-player-point="" cx={current[0]} cy={current[1]} r="4" fill={live?'currentColor':'none'} stroke="currentColor"/>
  </svg>
  <p>{t('중심에서 가장자리','Center to edge')} · {radius}</p>
 </section>;
}
