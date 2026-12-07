// A window picker is shown only in response to a click. A single running OCR
// pass owns each frame; stopping the picker also stops the tracks and reader.
import {createOCRReader} from './contract-intake.mjs';
import koreanManifest from '../../../data/stam-korean.json' with {type:'json'};
import {pickupInstructions,screenObjectives} from '../../../screen-objectives.mjs';
import {parseMissionText} from '../../../ocr.mjs';
import {objectiveScore,readFrame,readOfferFrame,type Frame} from './contract-screen';
import {offerGlyphs,sameOfferGlyphs} from './offer-view';
import {offerHeading,offerObjectives} from './offer-text';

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
// Read individual objective rows when the translucent panel confuses the full-page pass.
// The coloured diamonds supply row geometry, not quantities or place names.
function objectiveRows(goals:HTMLCanvasElement){
 const {width:w,height:h}=goals;
 const data=goals.getContext('2d')!.getImageData(0,0,w,h).data;
 const rows:{top:number;bottom:number;left:number;primary:boolean}[]=[];
 let first=-1,last=-1,left=w;
 function finish(){
  if(first>=0&&last-first>=Math.max(3,h*.008)&&last-first<h*.048){
   rows.push({top:first,bottom:last,left,primary:left<w*.093});
  }
  first=-1;left=w;
 }
 for(let y=0;y<h;y++){
  let count=0,min=w;
  for(let x=Math.floor(w*.045);x<w*.137;x++){
   const i=(y*w+x)*4,r=data[i]!,g=data[i+1]!,b=data[i+2]!;
   if(g>130&&g-b>25&&r-b>25||g>150&&g-r>38&&b>95){count++;min=Math.min(min,x);}
  }
  if(count>=2){if(first<0)first=y;last=y;left=Math.min(left,min);}
  else if(first>=0&&y-last>2)finish();
 }
 finish();return rows.length<=20?rows:[];
}
const knownCargo=new Set(Object.values(koreanManifest.goods));
function verifiedKoreanRows(lines:string[], prior:string){
 const confirmed=screenObjectives(prior);
 return lines.map((line,index)=>{
  const broken=line.match(/^납품:\s*(\d+)\s*\/\s*(\d+)\s+[^\s·ㆍ•]+\s*[·ㆍ•]\s*화물:\s*([^·ㆍ•]+?)\s*[·ㆍ•]\s*목적지:\s*(.+?)(?:[.,。](?:\s.*)?$|$)/);
  if(broken&&confirmed.some((g:{done:number;total:number;item:string;destination:string})=>g.done===Number(broken[1])&&g.total===Number(broken[2])&&g.item===broken[3]!.trim()&&g.destination===broken[4]!.trim())){
   line='납품: '+broken[1]+'/'+broken[2]+' SCU · 화물: '+broken[3]+' · 목적지: '+broken[4];
  }
  const head=line.match(/^납품:\s*(\d[\d,]*\/\d[\d,]*) SCU\s*[-·ㆍ•.]?\s*[^:：;·ㆍ•]{1,6}[:：;]\s*([^·ㆍ•]+?)\s*[·ㆍ•]\s*목적지[:：;]\s*(.+?)(?:[.,。](?:\s.*)?$|$)/);
  if(!head)return line;
  const item=head[2]!.trim();
  let name=item;
  if(!knownCargo.has(item)){
   const following=[];
   for(let i=index+1;i<lines.length&&!/^납품:/.test(lines[i]!);i++)following.push(lines[i]!);
   const near=pickupInstructions(following.join('\n')).map((p:{item:string})=>p.item).filter((s:string)=>{
    const a=s.replace(/\s/g,''),b=item.replace(/\s/g,'');
    return knownCargo.has(s)&&a.length>=3&&a.length===b.length&&[...a].filter((c,i)=>c!==b[i]).length===1;
   });
   const unique=[...new Set<string>(near)];if(unique.length!==1)return line;name=unique[0]!;
  }
  return '납품: '+head[1]+' SCU · 화물: '+name+' · 목적지: '+head[3]!.trim();
 }).join('\n');
}
export type CaptureSample={view:number;at:number;tab:'offer'|'accepted'|'unknown'};
function contractTab(source:CanvasImageSource,left:number,core:number,h:number):CaptureSample['tab']{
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
 if(accepted>.10&&accepted>offers*2)return 'accepted';
 if(offers>.10&&offers>accepted*2)return 'offer';
 return 'unknown';
}
// Compare both manifest columns and the title, leaving the timer, panel
// borders and game chat outside the masks.
function detailPrint(source:CanvasImageSource,x:number,core:number,h:number){
 const mask=(left:number,top:number,width:number,height:number)=>{
  const preview=crop(source,x+core*left,h*top,core*width,h*height,.55);
  const bytes=preview.getContext('2d')!.getImageData(0,0,preview.width,preview.height).data;
  return offerGlyphs(bytes,preview.width,preview.height);
 };
 return [mask(.34,.155,.315,.10),mask(.615,.255,.375,.50),mask(.33,.255,.275,.49)];
}
type Print=ReturnType<typeof detailPrint>;
function samePrint(a:Print|undefined,b:Print){
 return a?.length===b.length&&a.every((row,n)=>sameOfferGlyphs(row,b[n]!));
}
function acceptAction(text:string){
 // ui_AcceptOffer / UI_Accept in the LIVE English and installed Korean locales.
 return text.normalize('NFKC').split('\n').some(s=>/^(?:accept(?:\s+offer)?|제안\s*수락하기|수락)$/i.test(s.trim()));
}
function encode(image:HTMLCanvasElement,type:'image/png'|'image/jpeg'){
 return new Promise<Blob>((resolve,reject)=>image.toBlob(b=>b?resolve(b):reject(Error('capture')),type,.89));
}
export type ReadOutcome={code:'complete'|'partial'|'choose'|'unreadable'|'error'|'cancel';destination?:string;details?:string};
export type ReadOnce=(changedOnly?:boolean)=>Promise<ReadOutcome>;

export async function captureContracts(language:'eng'|'kor',signal:AbortSignal,
 onFrame:(frame:Frame,sample:CaptureSample)=>Promise<ReadOutcome>,onReady:(read:ReadOnce)=>void,
 onSample?:(sample:CaptureSample)=>void,autoOffers=true,onVideo?:(video:HTMLVideoElement|null)=>void){
 const stream=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'window'},audio:false});
 const video=document.createElement('video'),track=stream.getVideoTracks()[0]!;
 const reader=createOCRReader(language);
 let busy=false,stopped=false;
 let watcher:ReturnType<typeof setInterval>|undefined;
 type Frozen={image:HTMLCanvasElement;sample:CaptureSample;x:number;core:number};
 const pending:Frozen[]=[];
 let finish:()=>void=()=>{};
 const ended=new Promise<void>(resolve=>{finish=resolve;});
 function stop(){
  if(stopped)return;
  stopped=true;signal.removeEventListener('abort',stop);track.removeEventListener('ended',stop);
  clearInterval(watcher);pending.length=0;onVideo?.(null);
  stream.getTracks().forEach(t=>t.stop());video.pause();video.srcObject=null;void reader.close();finish();
 }
 let view=0,lastTab:CaptureSample['tab']|undefined,lastOfferPrint:Print|undefined;
 let retryView:number|undefined,retriedView:number|undefined;
 let lastAcceptedPrint:Uint8Array|undefined;
 function sample(source:CanvasImageSource=video){
   const w=video.videoWidth,h=video.videoHeight;
   if(!w||!h)return;
   const core=Math.min(w,h*16/9),x=(w-core)/2;
   const tab=contractTab(source,x,core,h);
   const print=tab==='offer'?detailPrint(source,x,core,h):undefined;
   const changed=lastTab!==tab||!!print&&!samePrint(lastOfferPrint,print);
   if(changed)view++;
   lastTab=tab;lastOfferPrint=print;
   if(tab!=='accepted')lastAcceptedPrint=undefined;
   const observed:CaptureSample={view,tab,at:Date.now()};
   onSample?.(observed);
   return {observed,changed,x,core,h};
 }
 function freezeOffer(s:NonNullable<ReturnType<typeof sample>>,source:CanvasImageSource=video):Frozen{
   // Multiple offers can be waiting for OCR. Retain only their centred UI
   // and observation times. Other screens use the original native pixels.
   const image=crop(source,s.x,0,s.core,s.h,Math.min(1,2560/s.core));
   return {image,sample:s.observed,x:0,core:image.width};
 }
 async function decodeFrame({image:frozen,sample:observed,x,core}:Frozen):Promise<ReadOutcome>{
  busy=true;
  const unreadable=():ReadOutcome=>{
   if(autoOffers&&observed.tab==='offer'&&lastTab==='offer'&&view===observed.view&&retriedView!==view)retryView=view;
   return {code:'unreadable'};
  };
  try{
   const h=frozen.height;
   const scale=Math.min(3,Math.max(1.4,2200/core));
   const header=crop(frozen,x+.32*core,.145*h,.67*core,.11*h,scale);
   const goals=crop(frozen,x+.615*core,.255*h,.375*core,.50*h,language==='eng'?1:scale);
   async function decode(surface:HTMLCanvasElement,name:string,layout?:'line'|'block'){
    if(stopped)throw Error('cancelled');
    return (await reader.read(new File([await encode(surface,'image/png')],name),undefined,layout)).text;
   }
   if(observed.tab==='offer'){
    const action=crop(frozen,.78*core,.72*h,.21*core,.15*h,scale);
    const label=await decode(brightText(action),'offer-action.png','block');
    if(!acceptAction(label)&&!acceptAction(await decode(action,'offer-action.png','block')))return unreadable();
   }
   const parseBody=(text:string)=>observed.tab==='offer'?offerObjectives(text):text;
   const score=(text:string)=>objectiveScore(parseBody(text));
   let body=await decode(goals,'goals.png');
   if(language==='kor'){
    const alt=await decode(brightText(goals),'light-text.png','block');
    if(score(alt)>score(body))body=alt;
   }
   if(language==='kor'){
    const rows=objectiveRows(goals);
    const expected=rows.filter(row=>row.primary).length;
    if(expected>0 && screenObjectives(parseBody(body)).length<expected){
     const lines:string[]=[];
     for(const row of rows){
      const pad=Math.max(5,Math.round(goals.height*.012));
      const left=Math.round(row.left+goals.width*.029);
      const top=Math.max(0,row.top-pad),height=Math.min(goals.height-top,row.bottom-row.top+2*pad);
      const line=crop(goals,left,top,goals.width*.76-left,height,1.45);
      let words=(await decode(brightText(line),'objective-row.png','line')).trim();
      if(row.primary){
       const counter=crop(line,0,0,line.width*.27,line.height,1);
       const reading=await reader.read(new File([await encode(counter,'image/png')],'counter.png'),undefined,'counter');
       const count=reading.text.match(/(\d[\d,]*)\s*\/\s*(\d[\d,]*)\s*(?:SCU|5CU|S0U)(?!\w)/i);
       const full=words.match(/(?:납품|배송)\s*[:：;]\s*(\d[\d,]*)\s*\/\s*(\d[\d,]*)\s+[^\s·ㆍ•-]+\s*[-·ㆍ•.]/);
       if(count&&full&&count[1]===full[1]&&count[2]===full[2]){
        words='납품: '+count[1]+'/'+count[2]+' SCU · '+words.slice(full.index!+full[0].length).trim();
       }
       words=words.replace(/[화회]물\s*[:;：]/,'화물:').replace(/목적지\s*[:;：]/,'목적지:');
      }
      lines.push(words);
     }
     const alternate=verifiedKoreanRows(lines,parseBody(body));
     const candidates=screenObjectives(parseBody(alternate));
     const preserves=screenObjectives(parseBody(body)).every((old:{item:string;total:number;done:number;destination:string})=>
      candidates.some((g:typeof old)=>g.item===old.item&&g.total===old.total&&g.done===old.done&&g.destination===old.destination));
     if(preserves&&score(alternate)>score(body))body=alternate;
    }
   }
   const retryContrast=language==='eng'?/objective|deliver|collect|SCU/i.test(body):score(body)===0;
   if(retryContrast){
    const alt=await decode(contrasted(goals),'contrast.png');
    if(score(alt)>score(body))body=alt;
   }
   if(observed.tab!=='offer'&&!/SCU|주요\s*목표|primary\s*objectives|에서\s*(?:수집|수령)|\bcollect\b/i.test(body))return {code:'unreadable'};
   let top=await decode(header,'contract.png'),offerTitle='';
   if(language==='kor'&&(observed.tab!=='offer'||!/[가-힣]/.test(parseMissionText(top).title))){
    const title=crop(frozen,x+.342*core,.161*h,.315*core,.105*h,1.6);
    const lines=(await decode(brightText(title),'title-block.png','block')).trim().split(/\n+/);
    const heading=lines.map(s=>s.trim()).join(' ');
    if(heading&&heading.length<150&&/운송|배송|화물|등급/.test(heading))top=heading+'\n'+top;
   }
   // The title and reward occupy separate columns. With Korean text the
   // full-width pass sometimes returns just the amount from the right column.
   if(!parseMissionText(top).title&&observed.tab==='offer'){
    const title=crop(frozen,.342*core,.161*h,.30*core,.085*h,scale);
    offerTitle=offerHeading(await decode(title,'offer-title.png','block'));
   }else if(!parseMissionText(top).title){
    const title=crop(frozen,x+.32*core,.15*h,.42*core,.105*h,Math.max(1,1500/core));
    const text=await decode(title,'title.png','line');
    if(text.trim())top=text+'\n'+top;
   }
   const description=await decode(crop(frozen,x+.32*core,.255*h,.285*core,.49*h,scale),'details.png');
   const image=await encode(crop(frozen,x+.30*core,.13*h,.69*core,.66*h,1),'image/jpeg');
   const original=top+'\n'+description+'\n'+body;
   const frame=observed.tab==='offer'?readOfferFrame(top+'\n'+parseBody(body),image,description,original):readFrame(top+'\n'+body,image,original);
   if(stopped)return {code:'cancel'};
   if(!frame||!frame.goals.length&&!frame.continuations.length&&!frame.offerRoute)return unreadable();
   frame.acceptedTab=observed.tab==='accepted';
   if(observed.tab==='offer'){
    frame.offerTab=true;
    if(!frame.title)frame.title=offerTitle;
   }
   return await onFrame(frame,observed);
  }finally{busy=false;drain();}
 }
 function drain(){
  if(stopped||busy)return;
  const next=pending.shift();
  if(next)void decodeFrame(next).catch(()=>{/* A newer captured offer may still be readable. */});
 }
 function observe(){
  if(stopped)return;
  const s=sample();
  if(!s||s.observed.tab!=='offer'||!autoOffers)return;
  if(!s.changed){
   if(retryView!==s.observed.view)return;
   retriedView=retryView;retryView=undefined;
  }
  // Keep distinct brief views while one OCR pass is running, even if another
  // offer is opened and accepted before that pass completes.
  if(pending.length>=3)pending.shift();
  pending.push(freezeOffer(s));drain();
 }
 async function read(changedOnly=false):Promise<ReadOutcome>{
  if(stopped||busy)return {code:'cancel'};
  // The manual/accepted reader tests its tab, changes and OCR against the
  // very same native frame, including on 32:9 screens and 4K captures.
  const w=video.videoWidth,h=video.videoHeight;
  if(!w||!h)return {code:'unreadable'};
  const native=canvas(w,h);native.getContext('2d')!.drawImage(video,0,0);
  const s=sample(native);
  if(!s)return {code:'unreadable'};
  if(changedOnly){
   if(s.observed.tab==='offer'){
    // This poll can see a newly selected offer before the fast watcher.
    if(s.changed&&autoOffers)return decodeFrame(freezeOffer(s,native));
    return {code:'cancel'};
   }
   if(s.observed.tab!=='accepted')return {code:'cancel'};
   // Preserve the accepted-tab reader's exact comparison across both columns.
   const preview=crop(native,s.x+.32*s.core,.145*s.h,.67*s.core,.61*s.h,.55);
   const bytes=preview.getContext('2d')!.getImageData(0,0,preview.width,preview.height).data;
   const print=new Uint8Array(bytes.length/4);
   for(let i=0;i<print.length;i++)print[i]=Math.min(bytes[4*i]!,bytes[4*i+1]!,bytes[4*i+2]!)>140?1:0;
   if(lastAcceptedPrint?.length===print.length&&print.every((pixel,i)=>pixel===lastAcceptedPrint![i]))return {code:'cancel'};
   lastAcceptedPrint=print;
  }
  return decodeFrame(s.observed.tab==='offer'?freezeOffer(s,native):{image:native,sample:s.observed,x:s.x,core:s.core});
 }
 try{
  if(signal.aborted)return;
  signal.addEventListener('abort',stop,{once:true});track.addEventListener('ended',stop,{once:true});
  if(track.getSettings().displaySurface!=='window')throw Error(language==='kor'?'공유 목록에서 Star Citizen 창을 선택하세요.':'Choose the Star Citizen application window.');
  video.muted=true;video.srcObject=stream;await video.play();
  if(!stopped){
   onReady(read);onVideo?.(video);
   if(autoOffers){observe();watcher=setInterval(observe,200);}
  }
  await ended;
 }finally{stop();}
}
