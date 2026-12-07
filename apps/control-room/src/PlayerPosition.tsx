import {useEffect,useRef,useState} from 'react';
import {shareGameWindow} from './share-game-window';
import type {PlayerFix as Fix} from '../../../integration/log/live-client.mjs';
import {matchingFrames,stationRows} from '../../../integration/log/atc-stations.mjs';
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

async function readPosition(video:HTMLVideoElement,reader:ReturnType<typeof createOCRReader>,publish:(fix:Fix)=>void,stationOnly:(at:number,rows:NonNullable<Fix['stationFrames']>)=>void){
 // The coordinate rows are right-aligned. The camera and local object rows above
 // them can remain stationary inside a moving ship.
 const w=video.videoWidth,h=video.videoHeight;
 if(!w||!h||video.paused||video.readyState<2)return null;
 const captured=Date.now();
 // Freeze both rows before starting asynchronous recognition.
 const crops=[[41,15,630],[42,13,605],[54,15,630],[15,15,630],[271,15,520],[16,14,610],[28,16,440],[28,17,550],[13,82,720],[12,85,748],[27,17,690],[27,18,708]].map(([y,height,width],index)=>{
  const sw=Math.min(width!,w),sh=height!;
  const factor=index===9||index===11?4:index>=6?3:2;
  const c=document.createElement('canvas');c.width=sw*factor;c.height=sh*factor;
  const ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(video,w-sw,y!,sw,sh,0,0,c.width,c.height);
  const pixels=ctx.getImageData(0,0,c.width,c.height),a=pixels.data;
  let ink=0;
  for(let i=0;i<a.length;i+=4){
   const light=Math.min(a[i]!,a[i+1]!,a[i+2]!);
   if(light>112)ink++;
   const pixel=index<8?(light>112?0:255):255-Math.max(0,Math.min(255,(light-(index%2?60:38))*(index%2?1.9:1.6)));
   a[i]=a[i+1]=a[i+2]=pixel;
  }
  ctx.putImageData(pixels,0,0);
  return {canvas:c,ratio:ink/(c.width*c.height)};
 });
 if(crops.slice(8).every(c=>c.ratio<.009||c.ratio>.65))return null;
 async function decode(group:typeof crops,layout:'block'|'line'='block'){
  const composite=document.createElement('canvas'),gap=8;
  composite.width=Math.max(...group.map(c=>c.canvas.width));
  composite.height=group.reduce((n,c)=>n+c.canvas.height+gap,0);
  const ink=composite.getContext('2d')!;ink.fillStyle='white';ink.fillRect(0,0,composite.width,composite.height);
  let y=0;
  for(const {canvas} of group){ink.drawImage(canvas,composite.width-canvas.width,y);y+=canvas.height+gap;}
  const blob=await new Promise<Blob|null>(resolve=>composite.toBlob(resolve));
  return blob?(await reader.read(new File([blob],'position.png'),undefined,layout)).text:'';
 }
 // Publish the two agreeing solar readings and Root as soon as they are decoded.
 // Optional labels and local coordinates extend that same video sample later.
 const scan=(text:string)=>text.trim().split(/\r?\n/).map(line=>({line,row:positionRow(line)}));
 const solar=(rows:ReturnType<typeof scan>)=>rows.filter(r=>r.row&&/^SolarSystem_\d+$/i.test(r.row.frame));
 const root=(rows:ReturnType<typeof scan>)=>rows.filter(r=>r.row?.frame.toLowerCase()==='root');
 const readings=scan(await decode(crops.slice(0,3)));
 let fix=solar(readings).filter(s=>solar(readings).filter(r=>r.row!.frame===s.row!.frame&&r.row!.xyz.every((v,i)=>v===s.row!.xyz[i])).length>=2)
  .flatMap(s=>root(readings).map(r=>solarFix(s.line,r.line,captured))).find(Boolean);
 if(fix)publish(fix);
 const parent=stationRows(await decode(crops.slice(6,8)));
 let frames=parent.length===2?matchingFrames(parent.slice(0,1),parent.slice(1)):[];
 if(!frames.length){
  const a=stationRows(await decode(crops.slice(10,11),'line'));
  if(a.length)frames=matchingFrames(a,stationRows(await decode(crops.slice(11,12),'line')));
 }
 if(frames.length)stationOnly(captured,frames);
 // Piloting and changes of zone can move the solar lines vertically. Read the
 // full coordinate stack twice with different crops and thresholds in that case.
 if(!fix||!frames.length){
  const left=await decode(crops.slice(8,9)),right=await decode(crops.slice(9,10));
  if(!frames.length){frames=matchingFrames(stationRows(left),stationRows(right));if(frames.length)stationOnly(captured,frames);}
  const a=scan(left),b=scan(right);
  const sa=solar(a)[0],sb=solar(b)[0],ra=root(a)[0],rb=root(b)[0];
  const fa=sa&&ra&&solarFix(sa.line,ra.line,captured),fb=sb&&rb&&solarFix(sb.line,rb.line,captured);
  if(fa&&fb&&fa.frame===fb.frame&&fa.xyz.every((v,i)=>v===fb.xyz[i])){
   fix=fa;
  }
 }
 if(!fix)return null;
 const extra:Fix={...fix,stationFrames:frames};
 const gas=frames.find(v=>v.frame==='p5_l2' || v.frame==='pyro5_l2');
 if(gas&&fix.frame==='SolarSystem_926508131115')extra.p5l2=gas.xyz;
 publish({...extra});
 const decoded=await decode(crops.slice(3,6));
 const place=decoded.replace(/[_\s]+/g,' ').trim();
 if(/Current player location\s*:\s*RR P5 L2/i.test(place)&&
    (/\(LZ\s*:\s*RR P[5S] L2[})]/i.test(place)||/\bZone:\s*rs int p5[l1]2 Pos:/i.test(place)))extra.place='Gaslight';
 if(/Current player location\s*:\s*Stanton[1l] Lorville\s*\(LZ\s*:\s*Stanton[1l] Lorville[})]/i.test(place)||
    /\bZone:\s*Hangar LargeTop Lorville \d+ Pos:/i.test(place))extra.place='Lorville';
 if(extra.place)publish(extra);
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
  const reader=createOCRReader('eng'),stop=new AbortController();
  function post(path:string,data:unknown){
   const token=sessionStorage.getItem('stam-local-log-pairing');
   if(!stopped&&token)void fetch('/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.any([stop.signal,AbortSignal.timeout(1500)])}).catch(()=>{});
  }
  function publish(fix:Fix){
   if(stopped)return;
   setTrack(rows=>appendFix(rows,fix));
   post('player-position',fix);
  }
  async function poll(){
   try{
    const n=video!.getVideoPlaybackQuality().totalVideoFrames;
    if(n===lastFrame)return;
    lastFrame=n;
    await readPosition(video!,reader,publish,(at,stationFrames)=>post('station-fix',{at,stationFrames}));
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
