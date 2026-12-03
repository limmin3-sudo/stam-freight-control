import {useEffect,useState} from 'react';
import {createOCRReader} from './contract-intake.mjs';

type Fix={frame:string;xyz:number[];at:number;local?:{frame:string;xyz:number[]};place?:string};
const numeric='(-?\\d{1,12}(?:\\.\\d{1,6})?)\\s*(km|m)';
const row=new RegExp('\\bZone:\\s*(SolarSystem[ _]+\\d+|Root)\\s+Pos:\\s*'+[numeric,numeric,numeric].join('\\s+')+'\\s*$','i');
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

async function readPosition(video:HTMLVideoElement,reader:ReturnType<typeof createOCRReader>){
 // The coordinate rows are right-aligned. The camera and local object rows above
 // them can remain stationary inside a moving ship.
 const w=video.videoWidth,h=video.videoHeight;
 if(!w||!h||video.paused||video.readyState<2)return null;
 const captured=Date.now();
 // Freeze both rows before starting asynchronous recognition.
 const crops=[[41,15,630],[54,15,630],[15,15,630],[42,13,605],[56,12,605],[43,12,625],[271,15,480]].map(([y,height,width])=>{
  const sw=Math.min(width!,w),sh=height!;
  const c=document.createElement('canvas');c.width=sw*4;c.height=sh*4;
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
 async function decode(i:number){
  const blob=await new Promise<Blob|null>(resolve=>crops[i]!.canvas.toBlob(resolve));
  return blob?(await reader.read(new File([blob],'position.png'),undefined,'block')).text:'';
 }
 const solar=await decode(0),alternate=await decode(3);
 const readings=[solar,alternate];
 if(positionRow(solar)?.frame!==positionRow(alternate)?.frame)readings.push(await decode(5));
 const frames=readings.map(line=>positionRow(line)?.frame);
 const agreed=frames.find(frame=>frame&&frames.filter(value=>value===frame).length>=2);
 if(!agreed)return null;
 const candidates=readings.filter(line=>positionRow(line)?.frame===agreed);
 const root=await decode(1);
 let fix=candidates.map(line=>solarFix(line,root,captured)).find(Boolean);
 if(!fix){
  const alternateRoot=await decode(4);
  fix=candidates.map(line=>solarFix(line,alternateRoot,captured)).find(Boolean);
 }
 if(!fix)return null;
 const local=localRow.exec((await decode(2)).trim());
 if(fix&&local&&!/^(?:SolarSystem|Root)\b/i.test(local[1]!)){
  fix.local={frame:local[1]!.trim(),xyz:[2,4,6].map(i=>Number(local[i])*(local[i+1]!.toLowerCase()==='km'?1000:1))};
 }
 const place=(await decode(6)).replace(/[_\s]+/g,' ').trim();
 if(/Current player location\s*:\s*RR P5 L2\s*\(LZ\s*:\s*RR P5 L2[})]/i.test(place))fix.place='Gaslight';
 return fix;
}

export function PlayerPosition({video,en}:{video:HTMLVideoElement|null;en:boolean}){
 const [track,setTrack]=useState<Fix[]>([]),[now,setNow]=useState(Date.now);
 const [useLocal,setUseLocal]=useState(false);
 useEffect(()=>{
  if(!video)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,lastFrame=-1;
  const reader=createOCRReader('eng'),stop=new AbortController();
  async function poll(){
   try{
    const n=video!.getVideoPlaybackQuality().totalVideoFrames;
    if(n===lastFrame)return;
    lastFrame=n;
    const fix=await readPosition(video!,reader);
    if(!fix||stopped||Date.now()-fix.at>4000)return;
    setTrack(rows=>{
     const prior=rows.at(-1);
     if(!prior||prior.frame!==fix.frame||fix.at-prior.at>5000)return [fix];
     return [...rows.slice(-119),fix];
    });
    const token=sessionStorage.getItem('stam-local-log-pairing');
    if(token)await fetch('/api/player-position',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({frame:fix.frame,xyz:fix.xyz,at:fix.at,place:fix.place}),signal:AbortSignal.any([stop.signal,AbortSignal.timeout(1500)])});
   }catch{/* An unreadable or stopped capture ages into a last observation. */}
   finally{if(!stopped)timer=setTimeout(poll,350);}
  }
  void poll();return ()=>{stopped=true;stop.abort();clearTimeout(timer);void reader.close();};
 },[video]);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(t);},[]);
 const last=track.at(-1),live=!!video&&!!last&&now-last.at<4000;
 if(!last)return <p>{en?'Share the game window with r_DisplayInfo 3 visible to track solar coordinates.':'성계 좌표 추적은 게임 창을 공유하고 r_DisplayInfo 3을 켜면 시작합니다.'}</p>;
 const local=useLocal&&last.local;
 let first=track.length-1;
 while(first>0&&(!local||track[first-1]!.local?.frame===local.frame))first--;
 const points=track.slice(first).map(f=>local?f.local!.xyz:f.xyz),base=points[0]!,current=points.at(-1)!;
 const dx=(point:number[])=>point[0]!-base[0]!,dy=(point:number[])=>point[1]!-base[1]!;
 const radius=Math.max(local?1:10,...points.map(f=>Math.max(Math.abs(dx(f)),Math.abs(dy(f)))));
 const x=(point:number[])=>100+90*dx(point)/radius,y=(point:number[])=>100-90*dy(point)/radius;
 return <section><strong>{live?(en?'Observed player position':'현재 관측 위치'):(en?'Last observed position':'마지막 확인 위치')}{last.place&&(en?' · Gaslight':' · 가스라이트')}</strong>
  <p>{en?'Solar XYZ':'성계 XYZ'} · {last.xyz.map(v=>(v/1000).toFixed(4)).join(' / ')} km · <time>{new Date(last.at).toLocaleTimeString()}</time></p>
  {last.local&&<p>{en?'Local XYZ':'구역 XYZ'} · {last.local.xyz.map(v=>v.toFixed(2)).join(' / ')} m <label><input type="checkbox" checked={useLocal} onChange={e=>setUseLocal(e.target.checked)}/>{en?'Plot local movement':'구역 기준 궤적 보기'}</label></p>}
  <svg viewBox="0 0 200 200" width="200" height="200" role="img" aria-label={en?'Movement in the selected XY plane':'선택한 기준계의 XY 이동 궤적'}>
   <path d="M10 100h180 M100 10v180" fill="none" stroke="currentColor" opacity=".3"/>
   <polyline points={points.map(f=>x(f)+','+y(f)).join(' ')} fill="none" stroke="currentColor"/>
   <circle cx={x(current)} cy={y(current)} r="4" fill="currentColor"/>
  </svg><p>{en?'Center to edge':'중심에서 가장자리'} · {radius.toLocaleString(undefined,{maximumFractionDigits:1})} m</p>
 </section>;
}
