import {useEffect,useRef,useState} from 'react';
import {shareGameWindow} from './share-game-window';
import type {PlayerFix as Fix} from '../../../integration/log/live-client.mjs';
import {appendFix} from './position-track';
import {PositionMap} from './PositionMap';
import {createOCRReader} from './contract-intake.mjs';

const numeric='(-?\\d{1,12}(?:\\.\\d{1,6})?)\\s*(km|m)';
const row=new RegExp('\\b(SolarSystem[ _]+\\d+|Root)\\s+Pos:\\s*'+[numeric,numeric,numeric].join('\\s+')+'\\s*$','i');
function positionRow(line:string){
 const m=row.exec(line.trim());
 if(!m)return null;
 return {frame:m[1]!.replace(/[ _]+/g,'_'),xyz:[2,4,6].map(i=>Number(m[i])*(m[i+1]!.toLowerCase()==='km'?1000:1))};
}

// Both positions are sampled from the same decoded frame. An unresolved frame
// transform or disagreement between the two printed triples leaves the last fix intact.
export function solarFix(solar:string,root:string,at:number):Fix|null{
 const a=positionRow(solar),b=positionRow(root);
 return a&&b&&/^SolarSystem_\d+$/i.test(a.frame)&&b.frame.toLowerCase()==='root'&&
   a.xyz.every((v,i)=>v===b.xyz[i])?{...a,at}:null;
}
const localRow=new RegExp('\\bZone:\\s*([a-z][a-z0-9_ ]{1,90}?)\\s+Pos:\\s*'+[numeric,numeric,numeric].join('\\s+')+'\\s*$','i');

async function readPosition(video:HTMLVideoElement,reader:ReturnType<typeof createOCRReader>,publish:(fix:Fix)=>void){
 // The coordinate rows are right-aligned. The camera and local object rows above
 // them can remain stationary inside a moving ship.
 const w=video.videoWidth,h=video.videoHeight;
 if(!w||!h||video.paused||video.readyState<2)return null;
 const captured=Date.now();
 // Freeze both rows before starting asynchronous recognition.
 const crops=[[41,15,630],[42,13,605],[54,15,630],[15,15,630],[271,15,520],[16,14,610]].map(([y,height,width])=>{
  const sw=Math.min(width!,w),sh=height!;
  const c=document.createElement('canvas');c.width=sw*2;c.height=sh*2;
  const ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(video,w-sw,y!,sw,sh,0,0,c.width,c.height);
  const pixels=ctx.getImageData(0,0,c.width,c.height),a=pixels.data;
  let ink=0;
  for(let i=0;i<a.length;i+=4){
   const white=Math.min(a[i]!,a[i+1]!,a[i+2]!)>112;
   if(white)ink++;
   a[i]=a[i+1]=a[i+2]=white?0:255;
  }
  ctx.putImageData(pixels,0,0);
  return {canvas:c,ratio:ink/(c.width*c.height)};
 });
 if(crops.slice(0,2).some(c=>c.ratio<.018||c.ratio>.60))return null;
 async function decode(group:typeof crops){
  const composite=document.createElement('canvas'),gap=8;
  composite.width=Math.max(...group.map(c=>c.canvas.width));
  composite.height=group.reduce((n,c)=>n+c.canvas.height+gap,0);
  const ink=composite.getContext('2d')!;ink.fillStyle='white';ink.fillRect(0,0,composite.width,composite.height);
  let y=0;
  for(const {canvas} of group){ink.drawImage(canvas,composite.width-canvas.width,y);y+=canvas.height+gap;}
  const blob=await new Promise<Blob|null>(resolve=>composite.toBlob(resolve));
  return blob?(await reader.read(new File([blob],'position.png'),undefined,'block')).text:'';
 }
 // Publish the two agreeing solar readings and Root as soon as they are decoded.
 // Optional labels and local coordinates extend that same video sample later.
 const lines=(await decode(crops.slice(0,3))).trim().split(/\r?\n/);
 const readings=lines.map(line=>({line,row:positionRow(line)}));
 const solar=readings.filter(r=>r.row&&/^SolarSystem_\d+$/i.test(r.row.frame));
 const root=readings.filter(r=>r.row?.frame.toLowerCase()==='root');
 const fix=solar.filter(s=>solar.filter(r=>r.row!.frame===s.row!.frame).length>=2)
  .flatMap(s=>root.map(r=>solarFix(s.line,r.line,captured))).find(Boolean);
 if(!fix)return null;
 publish(fix);
 const decoded=await decode(crops.slice(3)),extra:Fix={...fix};
 const locals=decoded.trim().split(/\r?\n/).map(line=>localRow.exec(line.trim())).filter(m=>m&&!/^(?:SolarSystem[ _]|Root$)/i.test(m[1]!));
 const local=locals.find(sample=>locals.filter(m=>m!.slice(1).join(' ')===sample!.slice(1).join(' ')).length>=2);
 if(local){
  extra.local={frame:local[1]!.trim(),xyz:[2,4,6].map(i=>Number(local[i])*(local[i+1]!.toLowerCase()==='km'?1000:1))};
 }
 const place=decoded.replace(/[_\s]+/g,' ').trim();
 if(/Current player location\s*:\s*RR P5 L2/i.test(place)&&
    (/\(LZ\s*:\s*RR P[5S] L2[})]/i.test(place)||/\bZone:\s*rs int p5[l1]2 Pos:/i.test(place)))extra.place='Gaslight';
 if(/Current player location\s*:\s*Stanton[1l] Lorville\s*\(LZ\s*:\s*Stanton[1l] Lorville[})]/i.test(place)||
    /\bZone:\s*Hangar LargeTop Lorville \d+ Pos:/i.test(place))extra.place='Lorville';
 if(extra.local||extra.place)publish(extra);
}

export function PlayerPosition({video:shared,en}:{video:HTMLVideoElement|null;en:boolean}){
 const [track,setTrack]=useState<Fix[]>([]),[own,setOwn]=useState<HTMLVideoElement|null>(null);
 const [choosing,setChoosing]=useState(false),[failed,setFailed]=useState(false);
 const capture=useRef<AbortController|null>(null);
 const video=shared??own;
 useEffect(()=>{if(shared)capture.current?.abort();},[shared]);
 useEffect(()=>()=>{capture.current?.abort();},[]);
 async function share(){
  if(capture.current)return;
  const controller=new AbortController();capture.current=controller;setChoosing(true);setFailed(false);
  try{await shareGameWindow(controller.signal,video=>{setChoosing(false);setOwn(video);});}
  catch(error){if(!controller.signal.aborted&&(error as Error).name!=='NotAllowedError')setFailed(true);}
  finally{capture.current=null;setOwn(null);setChoosing(false);}
 }
 useEffect(()=>{
  if(!video)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,lastFrame=-1;
  let zone='',zoneToken='';
  const reader=createOCRReader('eng'),stop=new AbortController();
  function publish(fix:Fix){
   if(stopped)return;
   setTrack(rows=>appendFix(rows,fix));
   if(fix.local&&fix.local.frame!==zone){
    zone=fix.local.frame;
    // Keep raw local object names in the shared window. The chart only needs frame continuity.
    zoneToken='Zone_'+(crypto.getRandomValues(new Uint32Array(1))[0]!%1_000_000_000);
   }
   const token=sessionStorage.getItem('stam-local-log-pairing');
   const payload={...fix,local:fix.local?{frame:zoneToken,xyz:fix.local.xyz}:undefined};
   if(token)void fetch('/api/player-position',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.any([stop.signal,AbortSignal.timeout(1500)])}).catch(()=>{});
  }
  async function poll(){
   try{
    const n=video!.getVideoPlaybackQuality().totalVideoFrames;
    if(n===lastFrame)return;
    lastFrame=n;
    await readPosition(video!,reader,publish);
   }catch{/* An unreadable or stopped capture ages into a last observation. */}
   finally{if(!stopped)timer=setTimeout(poll,350);}
  }
  void poll();return ()=>{stopped=true;stop.abort();clearTimeout(timer);void reader.close();};
 },[video]);
 return <section>
  {!shared&&<button type="button" disabled={choosing||!navigator.mediaDevices?.getDisplayMedia} onClick={()=>own?capture.current?.abort():void share()}>{own?(en?'Stop position tracking':'위치 추적 중지'):(en?'Share window for position':'위치 추적용 게임 창 공유')}</button>}
  {failed&&<p role="alert">{en?'Choose the Star Citizen game window.':'공유 목록에서 스타 시티즌 게임 창을 선택하세요.'}</p>}
  <PositionMap track={track} connected={!!video} en={en}/>
 </section>;
}
