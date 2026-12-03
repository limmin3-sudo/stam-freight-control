// A window picker is shown only in response to a click. A single running OCR
// pass owns each frame; stopping the picker also stops the tracks and reader.
import {createOCRReader} from './contract-intake.mjs';
import {parseMissionText} from '../../../ocr.mjs';
import {objectiveScore,readFrame,type Frame} from './contract-screen';

function canvas(width:number,height:number){
 const image=document.createElement('canvas');image.width=width;image.height=height;return image;
}
function crop(source:CanvasImageSource,x:number,y:number,w:number,h:number,scale:number){
 const out=canvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
 out.getContext('2d')!.drawImage(source,x,y,w,h,0,0,out.width,out.height);return out;
}
// Local contrast extracts bright glyphs over the translucent mobiGlas
// background. Compare the decoded objectives from both images.
function contrasted(source:HTMLCanvasElement){
 const out=canvas(source.width,source.height),ctx=out.getContext('2d')!;
 ctx.filter='blur(5px)';ctx.drawImage(source,0,0);
 const background=ctx.getImageData(0,0,out.width,out.height).data;
 const pixels=source.getContext('2d')!.getImageData(0,0,out.width,out.height);
 const a=pixels.data;
 for(let i=0;i<a.length;i+=4){
  const delta=.299*(a[i]!-background[i]!)+.587*(a[i+1]!-background[i+1]!)+.114*(a[i+2]!-background[i+2]!);
  a[i]=a[i+1]=a[i+2]=delta>24?0:255;
 }
 ctx.putImageData(pixels,0,0);return out;
}
// The game prints light objective text on a translucent panel. Remove the
// scenery from this pass and leave gaps between numbered objective groups.
function brightText(source:HTMLCanvasElement){
 const out=canvas(source.width,source.height),ctx=out.getContext('2d')!;
 ctx.drawImage(source,0,0);
 const pixels=ctx.getImageData(0,0,out.width,out.height),a=pixels.data;
 for(let i=0;i<a.length;i+=4)a[i]=a[i+1]=a[i+2]=Math.min(a[i]!,a[i+1]!,a[i+2]!)>140?0:255;
 ctx.putImageData(pixels,0,0);return out;
}
// The active mobiGlas tab has a teal fill. A new UI skin or uncertain
// highlight must ask for the receipt instead of silently attaching an offer.
function acceptedTab(source:CanvasImageSource,left:number,core:number,h:number){
 const tabs=crop(source,left+.315*core,.045*h,.18*core,.095*h,.35);
 const {width:w,height}=tabs;
 const a=tabs.getContext('2d')!.getImageData(0,0,w,height).data;
 const tint=(lo:number,hi:number)=>{
  let hits=0,total=0;
  for(let y=0;y<height;y++)for(let x=Math.floor(lo*w);x<hi*w;x++){
   const i=(y*w+x)*4,r=a[i]!,g=a[i+1]!,b=a[i+2]!;
   if(g-r>20&&g>b+3&&g>60)hits++;
   total++;
  }
  return hits/total;
 };
 const offers=tint(.14,.45),accepted=tint(.58,.89);
 return accepted>.10&&accepted>offers*2;
}
function encode(image:HTMLCanvasElement,type:'image/png'|'image/jpeg'){
 return new Promise<Blob>((resolve,reject)=>image.toBlob(b=>b?resolve(b):reject(Error('capture')),type,.89));
}
export type ReadOutcome={code:'complete'|'partial'|'choose'|'unreadable'|'error'|'cancel';destination?:string;details?:string};
export type ReadOnce=(changedOnly?:boolean)=>Promise<ReadOutcome>;

export async function captureContracts(language:'eng'|'kor',signal:AbortSignal,
 onFrame:(frame:Frame)=>Promise<ReadOutcome>,onReady:(read:ReadOnce)=>void,onVideo?:(video:HTMLVideoElement|null)=>void){
 const stream=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'window'},audio:false});
 const video=document.createElement('video'),track=stream.getVideoTracks()[0]!;
 const reader=createOCRReader(language);
 let busy=false,stopped=false;
 let finish:()=>void=()=>{};
 const ended=new Promise<void>(resolve=>{finish=resolve;});
 function stop(){
  if(stopped)return;
  stopped=true;signal.removeEventListener('abort',stop);track.removeEventListener('ended',stop);
  stream.getTracks().forEach(t=>t.stop());video.pause();video.srcObject=null;onVideo?.(null);void reader.close();finish();
 }
 let lastPrint:Uint8ClampedArray|undefined;
 async function read(changedOnly=false):Promise<ReadOutcome>{
  if(stopped||busy)return {code:'cancel'};
  busy=true;
  try{
   const w=video.videoWidth,h=video.videoHeight;
   if(!w||!h)return {code:'unreadable'};
   const core=Math.min(w,h*16/9),x=(w-core)/2;
   // Freeze before the first await so scrolling during OCR cannot mix contracts.
   const frozen=canvas(w,h);
   frozen.getContext('2d')!.drawImage(video,0,0);
   const active=acceptedTab(frozen,x,core,h);
   if(changedOnly){
    if(!active){lastPrint=undefined;return {code:'cancel'};}
    // Compare the bright glyphs in the contract columns before starting OCR.
    // Exact comparison keeps a one-digit quantity or a changed stop visible.
    const preview=crop(frozen,x+.32*core,.145*h,.67*core,.61*h,.55);
    const bytes=preview.getContext('2d')!.getImageData(0,0,preview.width,preview.height).data;
    const print=new Uint8ClampedArray(bytes.length/4);
    for(let i=0;i<print.length;i++)print[i]=Math.min(bytes[4*i]!,bytes[4*i+1]!,bytes[4*i+2]!)>140?1:0;
    if(lastPrint?.length===print.length&&print.every((pixel,i)=>pixel===lastPrint![i]))return {code:'cancel'};
    lastPrint=print;
   }
   const scale=Math.min(3,Math.max(1.4,2200/core));
   const header=crop(frozen,x+.32*core,.145*h,.67*core,.11*h,scale);
   const goals=crop(frozen,x+.615*core,.255*h,.375*core,.50*h,language==='eng'?1:scale);
   async function decode(surface:HTMLCanvasElement,name:string,layout?:'line'|'block'){
    if(stopped)throw Error('cancelled');
    return (await reader.read(new File([await encode(surface,'image/png')],name),undefined,layout)).text;
   }
   let body=await decode(goals,'goals.png');
   if(language==='kor'){
    const alt=await decode(brightText(goals),'light-text.png','block');
    if(objectiveScore(alt)>objectiveScore(body))body=alt;
   }
   const retryContrast=language==='eng'?/objective|deliver|collect|SCU/i.test(body):objectiveScore(body)===0;
   if(retryContrast){
    const alt=await decode(contrasted(goals),'contrast.png');
    if(objectiveScore(alt)>objectiveScore(body))body=alt;
   }
   if(!/SCU|주요\s*목표|primary\s*objectives|에서\s*(?:수집|수령)|\bcollect\b/i.test(body))return {code:'unreadable'};
   let top=await decode(header,'contract.png');
   if(language==='kor'){
    const title=crop(frozen,x+.342*core,.161*h,.315*core,.105*h,1.6);
    const lines=(await decode(brightText(title),'title-block.png','block')).trim().split(/\n+/);
    const heading=lines.map(s=>s.trim()).join(' ');
    if(heading&&heading.length<150&&/운송|배송|화물|등급/.test(heading))top=heading+'\n'+top;
   }
   // The title and reward occupy separate columns. With Korean text the
   // full-width pass sometimes returns just the amount from the right column.
   if(!parseMissionText(top).title){
    const title=crop(frozen,x+.32*core,.15*h,.42*core,.105*h,Math.max(1,1500/core));
    const text=await decode(title,'title.png','line');
    if(text.trim())top=text+'\n'+top;
   }
   const description=await decode(crop(frozen,x+.32*core,.255*h,.285*core,.49*h,scale),'details.png');
   const image=await encode(crop(frozen,x+.30*core,.13*h,.69*core,.66*h,1),'image/jpeg');
   const frame=readFrame(top+'\n'+body,image,top+'\n'+description+'\n'+body);
   if(stopped)return {code:'cancel'};
   if(!frame||!frame.goals.length&&!frame.continuations.length)return {code:'unreadable'};
   frame.acceptedTab=active;
   return await onFrame(frame);
  }finally{busy=false;}
 }
 try{
  if(signal.aborted)return;
  signal.addEventListener('abort',stop,{once:true});track.addEventListener('ended',stop,{once:true});
  if(track.getSettings().displaySurface!=='window')throw Error(language==='kor'?'공유 목록에서 Star Citizen 창을 선택하세요.':'Choose the Star Citizen application window.');
  video.muted=true;video.srcObject=stream;await video.play();
  if(!stopped){onVideo?.(video);onReady(read);}
  await ended;
 }finally{stop();}
}
