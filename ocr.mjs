import {screenObjectives,screenLocation} from './screen-objectives.mjs';
import translations from './data/stam-korean.json' with {type:'json'};
import {matchLocation,translateKoTerms,norm,jamo} from './aliases.mjs';
const normalize=s=>String(s||'').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'');
const clean=s=>s.replace(/\bArea\s*[lI]8\b/gi,'Area18').replace(/\b5CU\b/gi,'SCU').replace(/(\d+\s*\/\s*\d+)\s*504\b/g,'$1 SCU').replace(/[“”]/g,'"').replace(/[’]/g,"'");
export const normalizeMissionText=text=>String(text||'').replace(/&#(?:x0*a|0*10);/gi,'\n').replace(/&#(?:x0*d|0*13);/gi,'\r').replace(/&nbsp;/gi,' ').replace(/\\[ \t]*(?=\r?\n|$)/g,'').replace(/^\s*#{1,6}[ \t]+/gm,'');
const missionHeading=line=>!/^\s*\[/.test(line)&&!/SCU|하십시오/i.test(line)&&/(?:미션명|Title|Contract Name)\s*[:：]|(?:운송|배송|수송)\s*[-–]|계약자\s*필요|Cargo\s+(?:Haul|Run)|\b(?:Junior|Rookie|Member|Senior|Master|Experienced|Direct|Planetary|Interstellar|Solar)\b.*\b(?:Haul|Transport|Delivery|Shipment|Run)\b/i.test(line);
// A copied batch can have headings and blank lines instead of the suggested ---.
// Start a new contract only after an existing cargo body, never at a wrapped rank line.
export function splitMissionText(text){
 const chunks=[];let lines=[];
 const flush=()=>{const chunk=lines.join('\n').trim();if(chunk)chunks.push(chunk);lines=[];};
 for(const line of normalizeMissionText(text).split(/\r?\n/)){
  if(/^\s*-{3,}\s*$/.test(line)){flush();continue;}
  if(missionHeading(line)&&lines.some(l=>/SCU/i.test(l)))flush();
  lines.push(line);
 }
 flush();return chunks;
}
// Korean client titles: "링 가문 신입 화물 운송 - 소량 화물 [BP] [100 평판]", "DEAD SAINTS - 신입 Rank - 중형 Cargo Haul" + "[100 평판]" on the next line.
function koTitle(lines){const i=lines.findIndex(l=>/(?:운송|배송|수송)\s*[-–]|\[[\d,\s~-]+평판\s*\]|Cargo\s+(?:Haul|Run)|계약자\s*필요/i.test(l)&&!/SCU|하십시오|^\s*(?:보상|계약)/.test(l));if(i<0)return '';
 if(/^\s*\[/.test(lines[i])&&i>0)return lines[i-1]+' '+lines[i];return /\]\s*$/.test(lines[i])||!/^\s*\[[\d,\s~-]+평판\s*\]/.test(lines[i+1]||'')?lines[i]:lines[i]+' '+lines[i+1];}

// corrected only when one official name is clearly closest; anything else is kept and flagged, never guessed.
let COMMODITIES=[];
export function setCommodityNames(list){COMMODITIES=Array.isArray(list)?list.filter(x=>typeof x==='string'&&x):[];}
function editDistance(a,b){const d=Array.from({length:b.length+1},(_,j)=>j);for(let i=1;i<=a.length;i++){let p=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]===b[j-1]?0:1));p=t;}}return d[b.length];}
// Known misreads confirmed against the game mission data (철소홍 was 질소 / Nitrogen in a Red Wind contract).
export const MISREADS={};
export function officialCommodity(name){if(MISREADS[String(name||'').trim()])return {name:MISREADS[String(name).trim()],status:'fixed'};if(!COMMODITIES.length||!name)return {name,status:'unchecked'};const key=s=>norm(s);const exact=COMMODITIES.find(c=>key(c)===key(name));if(exact)return {name:exact,status:exact===name?'ok':'fixed'};
 const j=jamo(key(name)),scored=COMMODITIES.map(c=>{const k=jamo(key(c));return {c,d:editDistance(j,k),len:Math.max(j.length,k.length)};}).sort((a,b)=>a.d-b.d);
 const [best,second]=scored;if(best&&best.d<=Math.floor(best.len*.3)&&(!second||second.d>best.d))return {name:best.c,status:'fixed'};return {name,status:'unknown'};}

export function parseMissionText(text,locations=[]){
 text=clean(normalizeMissionText(text));const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),warnings=[];
 const company=(text.match(/Red Wind(?: Linehaul)?|Covalex(?: Shipping)?|Ling Family(?: Hauling)?|Dead Saints|Citizens for Prosperity|Quasi Vex|QV Logistics|레드\s*윈드|코발렉스|링\s*가문|데드\s*세인츠/i)||[])[0]||'';
 const title=(text.match(/(?:Title|Contract Name|미션명)\s*[:：]\s*([^\n]+)/i)||[])[1]||lines.find(l=>/\b(?:Junior|Rookie|Member|Senior|Master|Experienced|Direct|Planetary|Interstellar|Solar)\b.*\b(?:Haul|Transport|Delivery|Shipment|Run)\b/i.test(l))||lines.map(l=>l.split(/\s{3,}|\s+보상\s*[:：]?\s*\d/)[0].trim()).find(l=>/등급.*(?:운송|화물)/.test(l)&&l.length<=100)||koTitle(lines)||'';
 const missionId=(text.match(/(?:Mission|Contract)\s*(?:ID|#)\s*[:：]?\s*([\w-]{3,80})/i)||[])[1]||null;
 const rewardMatch=text.match(/(?:Reward|Payout|Payment|보상)\s*[:：]?\s*[¤$€]?\s*([\d,]+)/i)||text.match(/([\d,]+)\s*aUEC/i)||text.match(/^\s*[¤$€]\s*([\d,]+)\s*$/m),reward=rewardMatch?Number(rewardMatch[1].replaceAll(',','')):0;
 const maxBox=Number((text.match(/(?:max(?:imum)?\s*(?:container|box)(?:\s*size)?|containers?\s*(?:up to|of)|최대\s*(?:상자|컨테이너))\s*[:：]?\s*(1|2|4|8|16|24|32)\s*SCU/i)||[])[1])||null;
 function locationIn(s){
  // "파이로 II의 선셋 메사": the site after "의" beats the planet in front of it.
  const body=l=>['Planet','Moon','Star'].includes(l?.type);let fallback=null;
  // "[Shallow Fields]": the English name the game shows in brackets is the most reliable part.
  const bracket=norm((String(s).match(/\[([A-Za-z][^\]]{3,})\]/)||[])[1]||'');
  if(bracket.length>=6){const hits=locations.filter(l=>!body(l)&&norm(l.name).includes(bracket));if(hits.length===1)return hits[0].id;}
  const site=String(s).replace(/\[[^\]]*\]/g,'').split(/의\s+|에\s*있는\s+/).pop().trim();
  for(const q of [s,translateKoTerms(s),site,translateKoTerms(site)]){const m=matchLocation(q,locations);if(m&&!body(m))return m.id;fallback??=m;}
  for(const q of [translateKoTerms(site),site]){const m=matchLocation(q,locations,{fuzzy:true});if(m&&!body(m))return m.id;}
  // OCR may garble the Korean part; a unique English/number tail ("Mining Area 056") still identifies the site.
  const tail=norm((translateKoTerms(site).match(/[A-Za-z0-9][A-Za-z0-9 '\-]*$/)||[''])[0]);
  if(tail.length>=6){const hits=locations.filter(l=>!body(l)&&norm(l.name).includes(tail));if(hits.length===1)return hits[0].id;}
  // "셀린의 라야리 주식회사 연구 전초기지": search only the sites on the named moon/planet by their translated kind words.
  const host=String(s).includes('의')?matchLocation(String(s).split(/의\s+/)[0],locations):null,words=[['연구','research'],['전초기지','outpost'],['채광','mining'],['정거장','station'],['스테이션','station'],['농장','farm'],['보안','security']].filter(([k])=>site.includes(k)).map(([,w])=>w);
  if(host&&body(host)&&words.length){const hits=locations.filter(l=>l.parentId===host.id&&!body(l)&&words.every(w=>norm(l.name).includes(w)));if(hits.length===1)return hits[0].id;}
  return fallback?.id||'';
 }
 const screen=screenObjectives(text);
 if(screen.length){
  const cargo=[],totals=new Map();
  for(const goal of screen){
   const dropoffId=screenLocation(goal.destination,locations,translations.places);
   if(dropoffId)totals.set(dropoffId,(totals.get(dropoffId)||0)+goal.total);
   for(const place of goal.pickups.length?goal.pickups:['']){
    cargo.push({commodity:goal.item,scu:goal.pickups.length===1?goal.total:null,pickupId:screenLocation(place,locations,translations.places),
     dropoffId,maxBoxSize:maxBox,boxes:[],_pickupText:place,_dropoffText:goal.destination});
   }
  }
  return {missionId,title,company,reward,rewardKnown:!!rewardMatch,cargo,_deliveryTotals:[...totals].map(([dropoffId,scu])=>({dropoffId,scu})),returnId:'',warnings,rawText:text,screen};
 }
 const koreanCargo=[],koreanTotals=new Map(),fixedNames=new Set(),unknownNames=new Set();let returnId='';
 for(let i=0;i<lines.length;i++){const line=lines[i],block=lines.slice(i,i+3).join(' ');if(/복귀|return to/i.test(line)){returnId=locationIn(line)||returnId;continue;}if(!/SCU/i.test(line))continue;const d=block.match(/(.+?)\s*(?:\d+\s*\/\s*)?([\d,]+)\s*SCU\s+(.+?)\s*(?:에|으로)\s*배송/i);if(!d)continue;const rawCommodity=d[1].replace(/^[^\p{L}]+/u,'').replace(/(?:[을를]\s*\([을를]\)|\([을를]\)|[을를])\s*$/u,'').trim();const official=officialCommodity(rawCommodity),commodity=official.name;if(official.status==='fixed')fixedNames.add(`${rawCommodity}→${commodity}`);if(official.status==='unknown')unknownNames.add(rawCommodity);const pj=[i+1,i+2,i+3,i+4].find(j=>/에서/.test(lines[j]||'')&&/접수|수령|수집/.test((lines[j]||'')+' '+(lines[j+1]||''))&&!/SCU/i.test(lines[j]||'')),pickup=pj===undefined?'':lines[pj];const nextDrop=lines.findIndex((l,j)=>j>i&&/SCU/i.test(l)&&/배송/.test(l+' '+(lines[j+1]||''))),extra=lines.slice(i+1,nextDrop<0?lines.length:nextDrop).filter((l,k,a)=>/에서/.test(l)&&/접수|수령|수집/.test(l+' '+(a[k+1]||''))&&!/SCU/i.test(l)).slice(1);
 // The game can list several pickups for one delivered amount without saying how much comes from each:
 // visit every pickup, split the amount evenly as a marked assumption and ask the user to correct it.
 const total=Number(d[2].replaceAll(',','')),pickups=[pickup,...extra].filter(Boolean),n=Math.max(1,pickups.length),dropoffId=locationIn(d[3]);
 if(dropoffId)koreanTotals.set(dropoffId,(koreanTotals.get(dropoffId)||0)+total);
 if(n>1)warnings.push(`${commodity}: 픽업지가 ${n}곳(${pickups.map(l=>l.split('에서')[0].trim()).join(', ')})입니다. 곳별 수량이 화면에 없어 ${total} SCU를 나눠 두었습니다. 실제 수량으로 수정해 주세요.`);
 (pickups.length?pickups:['']).forEach((p,k)=>koreanCargo.push({commodity,scu:Math.floor(total/n)+(k<total%n?1:0),pickupId:p?locationIn(p.split('에서')[0]):'',dropoffId,maxBoxSize:maxBox,boxes:[],_boxesOrigin:'unknown',...(n>1?{_scuAssumed:true,_pickupText:p.split('에서')[0].trim()}:{})}));}
 if(koreanCargo.length){if(fixedNames.size)warnings.push(`품목명을 게임 품목 표기로 고쳤습니다: ${[...fixedNames].join(', ')}.`);if(unknownNames.size)warnings.push(`공식 품목 목록에 없는 이름입니다: ${[...unknownNames].join(', ')}. 게임 화면과 같은지 확인해 주세요.`);if(!title)warnings.push('사진에 미션 이름이 없으면 처음 한 번 입력하세요.');warnings.push('배송 SCU를 읽었습니다. 실제 상자 구성은 따로 확인하세요.');return {missionId,title,company,reward,rewardKnown:!!rewardMatch,cargo:koreanCargo,_deliveryTotals:[...koreanTotals].map(([dropoffId,scu])=>({dropoffId,scu})),returnId,warnings,rawText:text};}
 const action=/^(?:[•*\-\s\d.)]*)(Collect|Pick\s*up|Deliver|수령|수집|배송|배달|납품)\b/i,starts=[];lines.forEach((line,i)=>{const m=line.match(action);if(m)starts.push({index:i,type:/deliver|배송|배달|납품/i.test(m[1])?'delivery':'pickup'});});
 const objectives=starts.map((a,i)=>{const block=lines.slice(a.index,Math.min(starts[i+1]?.index??lines.length,a.index+6)).join(' '),quantity=block.match(/(?:\d+\s*\/\s*)?([\d,]+)\s*SCU\b/i);const scu=quantity?Number(quantity[1].replaceAll(',','')):null;let commodity=(block.match(/SCU\s+(?:of\s+)?(.+?)\s+(?:from|to|at)\s+/i)||[])[1]||'';if(!commodity)commodity=(block.match(/(?:collect|pick\s*up|deliver)\s+(.+?)\s+(?:from|to)\s+/i)||[])[1]||'';commodity=commodity.replace(/^\d+\s*\/\s*\d+\s*/,'').trim();if(commodity.length>100)commodity='';return {type:a.type,scu,commodity,locationId:locationIn(block),block};}).filter(o=>o.scu!==null||o.locationId);
 const pickups=objectives.filter(o=>o.type==='pickup'),deliveries=objectives.filter(o=>o.type==='delivery');let cargo=[];
 const record=(p,d)=>({commodity:d?.commodity||p?.commodity||'',scu:d?.scu??p?.scu??null,pickupId:p?.locationId||'',dropoffId:d?.locationId||'',maxBoxSize:maxBox,boxes:[],_boxesOrigin:'unknown'});
 if(pickups.length===1&&deliveries.length) cargo=deliveries.map(d=>record(pickups[0],d));
 else if(deliveries.length===1&&pickups.length)cargo=pickups.map(p=>({...record(p,deliveries[0]),scu:p.scu}));
 else if(pickups.length&&deliveries.length)cargo=deliveries.map(d=>{const same=pickups.filter(p=>normalize(p.commodity)===normalize(d.commodity)),exact=same.filter(p=>p.scu===d.scu),matches=exact.length?exact:same.filter(p=>p.scu==null);if(matches.length!==1)warnings.push('픽업지와 배송지가 여러 개입니다. 연결을 확인하세요.');return record(matches.length===1?matches[0]:null,d);});
 else cargo=(deliveries.length?deliveries:pickups).map(o=>o.type==='pickup'?record(o,null):record(null,o));
 if(!cargo.length){cargo=[{commodity:'',scu:null,pickupId:'',dropoffId:'',maxBoxSize:maxBox,boxes:[],_boxesOrigin:'unknown'}];warnings.push('운송 목표를 확실히 읽지 못했습니다. 원문을 보며 빈 항목을 채우세요.');}
 if(!title)warnings.push('미션 이름을 확인하세요.');if(cargo.some(c=>!c.pickupId||!c.dropoffId))warnings.push('픽업지·배송지를 확인하세요.');if(cargo.some(c=>!c.scu))warnings.push('읽히지 않은 SCU를 입력하세요.');warnings.push('스샷에 없는 상자 크기·개수는 따로 확인하세요.');
 const totals=new Map();
 for(const d of deliveries){if(!d.locationId)continue;const prior=totals.get(d.locationId)||{scu:0,complete:true};prior.scu+=d.scu||0;prior.complete&&=Number.isSafeInteger(d.scu)&&d.scu>0;totals.set(d.locationId,prior);}
 return {missionId,title,company,reward,rewardKnown:!!rewardMatch,cargo,_deliveryTotals:[...totals].filter(([,value])=>value.complete).map(([dropoffId,{scu}])=>({dropoffId,scu})),returnId,warnings:[...new Set(warnings)],rawText:text};
}
let libraryPromise,sharedReader,activeLanguage;
// Some Korean contract layouts are fragmented by automatic page segmentation.
// Compare parsed contract evidence, rather than accepting a longer noisy transcript.
function contractEvidence(text){
 const parsed=parseMissionText(text||'');
 const goals=screenObjectives(text||'');
 return goals.reduce((score,goal)=>score+12+4*goal.pickups.length,0)+(parsed.title?2:0)+(parsed.missionId?1:0)+(parsed.rewardKnown?1:0)+
  parsed.cargo.reduce((score,row)=>score+(row.commodity?3:0)+(Number.isSafeInteger(row.scu)&&row.scu>0?2:0)+(row._pickupText?1:0),0);
}
const readerAssets=globalThis.location?.hostname==='127.0.0.1'&&globalThis.location?.pathname.startsWith('/contract-reader/')?new URL('/contract-reader/ocr/',globalThis.location.origin).href:null;
function loadLibrary(){if(globalThis.Tesseract)return Promise.resolve(globalThis.Tesseract);if(!libraryPromise)libraryPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=readerAssets?readerAssets+'tesseract.min.js':'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';s.onload=()=>resolve(globalThis.Tesseract);s.onerror=()=>{libraryPromise=null;reject(Error('글자 인식 기능을 불러오지 못했습니다. 인터넷 연결을 확인하거나 직접 입력하세요.'));};document.head.append(s);});return libraryPromise;}
// Each intake owns its worker so cancelling a batch cannot terminate another reader.
export function createOCRReader(language) {
 let workerPromise,closed=false,progress;
 async function start() {
  const T=await loadLibrary();
  if(closed)throw Error('OCR stopped');
  const worker=await T.createWorker(language==='eng'?['eng']:['kor','eng'],1,{
   workerPath:readerAssets?readerAssets+'worker.min.js':'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',
   ...(readerAssets?{langPath:readerAssets}:{}),
   corePath:readerAssets?readerAssets+'tesseract-core-lstm.wasm.js':'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
   logger:event=>progress?.(event),errorHandler:()=>{}
  });
  try {
   await worker.setParameters({tessedit_pageseg_mode:T.PSM.AUTO,preserve_interword_spaces:'1'});
   return worker;
  } catch(error){await worker.terminate();throw error;}
 }
 return {
  async read(image,onProgress,layout){
   if(closed)throw Error('OCR stopped');
   progress=onProgress;
   workerPromise??=start().catch(error=>{workerPromise=null;throw error;});
   const worker=await workerPromise;
   if(closed)throw Error('OCR stopped');
   if(layout==='line'||layout==='block'||layout==='counter'){
    await worker.setParameters({tessedit_pageseg_mode:layout==='block'?globalThis.Tesseract.PSM.SINGLE_BLOCK:globalThis.Tesseract.PSM.SINGLE_LINE,tessedit_char_whitelist:layout==='counter'?'0123456789,/SCU':''});
    try{return (await worker.recognize(image)).data;}
    finally{if(!closed)await worker.setParameters({tessedit_pageseg_mode:globalThis.Tesseract.PSM.AUTO,tessedit_char_whitelist:''});}
   }
   let result=await worker.recognize(image);
   if(language!=='eng'&&!closed){
    try{
     await worker.setParameters({tessedit_pageseg_mode:globalThis.Tesseract.PSM.SINGLE_BLOCK});
     const block=await worker.recognize(image);
     if(contractEvidence(block.data.text)>contractEvidence(result.data.text))result=block;
    }catch(error){if(closed)throw error;/* Keep the successful automatic read if the alternate pass fails. */}
    finally{if(!closed)await worker.setParameters({tessedit_pageseg_mode:globalThis.Tesseract.PSM.AUTO});}
   }
   return result.data;
  },
  async close(){
   if(closed)return;
   closed=true;
   try { const worker=await workerPromise; await worker?.terminate(); } catch { /* Worker initialization failed. */ }
  }
 };
}
export async function recognizeImage(image,{language='eng',onProgress}={}){
 if(sharedReader&&language!==activeLanguage)await stopOCR();
 activeLanguage=language;
 sharedReader??=createOCRReader(language);
 return sharedReader.read(image,onProgress);
}
export async function stopOCR(){
 const reader=sharedReader;
 sharedReader=null;activeLanguage=null;
 await reader?.close();
}
