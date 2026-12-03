import {useEffect,useRef,useState} from 'react';
import {shareGameWindow} from './share-game-window';

type Region={x:number;y:number;width:number;height:number};
const full:Region={x:0,y:0,width:1,height:1};

// The game supplies the map projection and player marker. Keep every frame inside
// this tab; the user can choose the minimap without sharing the surrounding HUD.
export function GameMapView({en}:{en:boolean}){
 const t=(ko:string,english:string)=>en?english:ko;
 const output=useRef<HTMLCanvasElement>(null),capture=useRef<AbortController|null>(null);
 const [video,setVideo]=useState<HTMLVideoElement|null>(null),[picking,setPicking]=useState(false),[error,setError]=useState(false);
 const [region,setRegion]=useState<Region>(full),[selecting,setSelecting]=useState(true),[stamp,setStamp]=useState(0);
 const start=useRef<{x:number;y:number}|null>(null);
 const [selection,setSelection]=useState<Region|null>(null);
 useEffect(()=>()=>capture.current?.abort(),[]);
 async function share(){
  if(capture.current)return;
  const controller=new AbortController();capture.current=controller;setPicking(true);setError(false);
  try{
   await shareGameWindow(controller.signal,video=>{setRegion(full);setSelecting(true);setSelection(null);setVideo(video);setPicking(false);});
  }catch(e){if(!controller.signal.aborted&&(e as Error).name!=='NotAllowedError')setError(true);}
  finally{capture.current=null;setVideo(null);setPicking(false);}
 }
 useEffect(()=>{
  if(!video||!output.current)return;
  const canvas=output.current,ctx=canvas.getContext('2d');
  if(!ctx)return;
  let ticket=0,lastSecond=0;
  function draw(){
   const w=video!.videoWidth,h=video!.videoHeight;
   if(w&&h){
    const sw=region.width*w,sh=region.height*h,scale=Math.min(1,1280/sw,900/sh);
    const cw=Math.max(1,Math.round(sw*scale)),ch=Math.max(1,Math.round(sh*scale));
    if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
    ctx!.drawImage(video!,region.x*w,region.y*h,sw,sh,0,0,cw,ch);
    const now=Date.now();if(now-lastSecond>=1000){setStamp(now);lastSecond=now;}
   }
   ticket=video!.requestVideoFrameCallback(draw);
  }
  draw();return ()=>video.cancelVideoFrameCallback(ticket);
 },[video,region]);
 function point(e:React.PointerEvent<HTMLCanvasElement>){
  const rect=e.currentTarget.getBoundingClientRect();
  return {x:Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))};
 }
 function drag(e:React.PointerEvent<HTMLCanvasElement>){
  if(!start.current)return null;
  const end=point(e);
  return {x:Math.min(start.current.x,end.x),y:Math.min(start.current.y,end.y),width:Math.abs(end.x-start.current.x),height:Math.abs(end.y-start.current.y)};
 }
 return <div className="game-map-view">
  <p>{t('게임에 표시되는 미니맵이나 F2 지도 영역을 이 창에서 볼 수 있습니다. 게임에서 지도를 닫으면 같은 영역의 게임 화면이 보입니다.','Watch the in-game minimap or F2 map here. Closing the map in game shows whatever occupies that part of the window.')}</p>
  {!video?<button type="button" disabled={picking||!navigator.mediaDevices?.getDisplayMedia} onClick={()=>void share()}>{t('게임 창 선택','Choose game window')}</button>:<>
   <p>{selecting?t('보려는 영역의 두 모서리 사이를 드래그하세요.','Drag between two corners of the map area.'):t('마지막 수신','Last frame')+' · '+new Date(stamp).toLocaleTimeString(en?'en':'ko-KR')}</p>
   <div className="game-map-image">
    <canvas ref={output} aria-label={t('공유한 게임 지도 화면','Shared game map view')} onPointerDown={e=>{if(!selecting)return;start.current=point(e);e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(start.current)setSelection(drag(e));}} onPointerCancel={()=>{start.current=null;setSelection(null);}} onPointerUp={e=>{
      const next=drag(e);start.current=null;setSelection(null);
      if(next&&next.width>.01&&next.height>.01){setRegion(next);setSelecting(false);}
    }}/>
    {selection&&<i aria-hidden="true" style={{left:selection.x*100+'%',top:selection.y*100+'%',width:selection.width*100+'%',height:selection.height*100+'%'}}/>}
   </div>
   <div>{selecting?<button type="button" onClick={()=>{setRegion(full);setSelecting(false);}}>{t('전체 지도 화면 사용','Use entire window')}</button>:<button type="button" onClick={()=>{setRegion(full);setSelecting(true);}}>{t('영역 다시 선택','Choose area again')}</button>} <button type="button" onClick={()=>capture.current?.abort()}>{t('공유 중지','Stop sharing')}</button></div>
  </>}
  {error&&<p role="alert">{t('공유 목록에서 스타 시티즌 게임 창을 선택하세요.','Select the Star Citizen game window in the share dialog.')}</p>}
 </div>;
}
