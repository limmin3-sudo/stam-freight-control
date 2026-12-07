// Private stdio protocol. No raw logs, authentication tokens in status, or player identifiers.
import {projectReceipts} from '../integration/log/project-receipts.mjs';
import {startLogService} from '../integration/log/live-server.mjs';
import {DEFAULT_LOG_PORT} from '../scripts/log-link-server.mjs';
import {nearStantonBody} from '../integration/log/atc-stations.mjs';
import {readCoordinates,captureHeight,width} from './hud-coordinates.mjs';
import {startTimingReview} from './flight-timing-review.mjs';
import {Worker} from 'node:worker_threads';
import {createInterface} from 'node:readline';
import {discoverLogs,automaticLog} from './discover-log.mjs';
import {readFile,readdir} from 'node:fs/promises';
import {mime} from '../scripts/web-files.mjs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

async function loadPreviewConsole(){
 const root=fileURLToPath(new URL('../../preview-console/',import.meta.url));
 const files=new Map();
 async function index(directory, prefix){
  for(const entry of await readdir(directory,{withFileTypes:true})){
   const file=join(directory,entry.name), name=prefix+entry.name;
   if(entry.isDirectory())await index(file,name+'/');
   else if(entry.isFile())files.set(name,file);
  }
 }
 try{await index(root,'');}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!files.has('index.html'))return null;
 return async encoded=>{
  const name=decodeURIComponent(encoded)||'index.html', file=files.get(name);
  if(!file)return null;
  return {type:mime(name)||({mp3:'audio/mpeg',ttf:'font/ttf'})[name.split('.').pop()]||'application/octet-stream',body:await readFile(file)};
 };
}
const screenRoot=new URL('../../contract-reader/',import.meta.url);
async function screenBundle(name){
 const file=name||'contract-reader.html';
 const ocr=/^ocr\/(?:worker\.min\.js|tesseract\.min\.js|tesseract-core-lstm\.wasm\.js|(?:kor|eng)\.traineddata\.gz)$/.test(file);
 if(!ocr&&file!=='contract-reader.html'&&file!=='flight-map.html'&&!/^assets\/[\w.-]+\.(js|css|png|webp|woff2|ttf|jpg)$/.test(file))return null;
 const type=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':file.endsWith('.gz')?'application/octet-stream':file.endsWith('.ttf')?'font/ttf':mime(file)||'text/html';
 try{return {type,body:await readFile(new URL(file,screenRoot))};}catch{return null;}
}
let timingReview,service,closing=false,timer,flightMap=null;
const send=value=>{if(!closing)process.stdout.write(JSON.stringify(value)+'\n');};
let reader,pending,retryAfter=0;
function finishSample(result){
 const request=pending;pending=null;
 if(!request||request.session!==service?.freeFlightTelemetry().session)return;
 if(result?.basic&&!request.fast&&Date.now()-request.at<4000)send({type:'hud-basic'});
 if(result)result.contact=request.contact;
 if(request.fast)service.ingestHudStation(result,request.session);
 else if(result&&service.ingestHudSample(result,request.session))send({type:'free-flight',...service.freeFlightTelemetry()});
}
let stationReader,stationRequest,stationRetry=0;
function sampleStation(m,fix){
 if(stationRequest||Date.now()<stationRetry)return;
 if(!stationReader){
   const worker=new Worker(new URL('./hud-ocr.mjs',import.meta.url),{workerData:new URL('ocr/',screenRoot).href});
   stationReader=worker;
   worker.on('message',result=>{
     if(worker!==stationReader)return;
     const request=stationRequest;stationRequest=null;
     if(request&&result?.at===request.at&&service.ingestStationRows(result,request.session,request.contact)){
       send({type:'free-flight',...service.freeFlightTelemetry()});
     }
   });
   const failed=()=>{if(worker===stationReader){stationReader=null;stationRequest=null;stationRetry=Date.now()+5000;}};
   worker.on('error',failed);worker.on('exit',failed);
 }
 stationRequest={session:m.session,at:m.at,contact:m.contact};
 const stantonBody=fix&&typeof m.planetRows==='string'&&m.planetRows.length===144000?nearStantonBody(fix.xyz):null;
 stationReader.postMessage({pixels:m.pixels,at:m.at,stationOnly:true,...(stantonBody?{planetRows:m.planetRows,body:stantonBody}: {})});
}
let mapReader,mapPending,mapPrevious,mapRetry=0;
function sampleMapLeg(m){
 const state=service?.freeFlightTelemetry(),now=Date.now();
 if(mapPending||now<mapRetry||!state?.watching||!state.cockpitChannel||m.session!==state.session||
    !Number.isSafeInteger(m.at)||m.at>now||now-m.at>4000||typeof m.pixels!=='string'||m.pixels.length!==26400)return;
 if(!mapReader){
   const worker=new Worker(new URL('./hud-ocr.mjs',import.meta.url),{workerData:new URL('ocr/',screenRoot).href});
   mapReader=worker;
   worker.on('message',result=>{
     if(mapReader!==worker)return;
     const req=mapPending;mapPending=null;
     const current=service?.freeFlightTelemetry();
     if(!req||!result||current?.session!==req.session||current.cockpitChannel!==req.ship||req.selection!==current.selectionAt||
        result.at!==req.at||Date.now()-req.at>4000){mapPrevious=null;return;}
     const prior=mapPrevious;mapPrevious={...req,...result};
     if(prior&&prior.session===req.session&&prior.ship===req.ship&&prior.selection===req.selection&&prior.name===result.name&&
        req.at>prior.at&&req.at-prior.at<=5000&&Math.abs(prior.seconds-result.seconds)<=5){
       send({type:'map-leg',...result,session:req.session,ship:req.ship,selection:req.selection});
     }
   });
   const failed=()=>{if(worker===mapReader){mapPending=mapPrevious=mapReader=null;mapRetry=Date.now()+5000;}};
   worker.on('error',failed);worker.on('exit',failed);
 }
 mapPending={session:m.session,ship:state.cockpitChannel,selection:state.selectionAt,at:m.at};
 mapReader.postMessage({pixels:m.pixels,at:m.at,mapLeg:true});
}
function warmReader(){
 if(reader||Date.now()<retryAfter)return;
 const worker=new Worker(new URL('./hud-ocr.mjs',import.meta.url),{workerData:new URL('ocr/',screenRoot).href});
 reader=worker;
 worker.on('message',result=>{if(reader===worker)finishSample(result);});
 const failed=()=>{if(reader===worker){reader=null;retryAfter=Date.now()+5000;finishSample(null);}};
 worker.on('error',failed);worker.on('exit',failed);
}
function sample(m){
 const telemetry=service?.freeFlightTelemetry(),now=Date.now();
 const top=m.top??0,size=captureHeight(top)*width*4/3;
 if(!size||!telemetry?.watching||!telemetry.session||m.session!==telemetry.session||
    !Number.isSafeInteger(m.at)||m.at>now||now-m.at>4000||typeof m.pixels!=='string'||m.pixels.length!==size){
   send({type:'hud-sampled',at:m.at,accepted:false});return;
 }
 timingReview?.capture(m.at);
 const fix=readCoordinates(Buffer.from(m.pixels,'base64'),top);
 const accepted=!!fix&&service.ingestHudSample({at:m.at,fix:{...fix,at:m.at}},m.session);
 send({type:'hud-sampled',at:m.at,accepted});
 if(accepted)send({type:'free-flight',...service.freeFlightTelemetry()});
 if(top===0&&telemetry.cockpitChannel&&!fix?.stationFrames?.length)sampleStation(m,fix);
 if(top===0&&!pending&&now>=retryAfter){
   warmReader();
   pending={session:m.session,at:m.at,fast:accepted,contact:m.contact};
   reader.postMessage({pixels:m.pixels,at:m.at});
 }
}
async function stop(){if(closing)return;closing=true;clearTimeout(timer);if(service)await service.close();await timingReview?.close();process.exit(0);}
process.stdin.setEncoding('utf8');
createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',line=>{if(line==='stop')void stop();else if(line.length<=240000){try{const m=JSON.parse(line);if(m.type==='map-leg-sample'){sampleMapLeg(m);return;}if(m.type==='hud-sample'){sample(m);return;}if(line.length>1536)return;if(m.type==='hud-paint'&&['overlay','monitor'].includes(m.surface)){service?.notePaint(m.surface,m.at,m.shown);return;}if(m.type==='flight-map'&&['ko','mix','en'].includes(m.lang)&&typeof m.port==='boolean'&&typeof m.active==='boolean'){flightMap={ruin:m.ruin===true,leg:Number.isInteger(m.leg)?m.leg:0,boarded:typeof m.boarded==='string'?m.boarded:null,session:m.session,lang:m.lang,port:m.port,offset:Array.isArray(m.offset)&&m.offset.length===3&&m.offset.every(Number.isFinite)?m.offset:null,active:m.active,demo:m.demo===true,fresh:m.fresh===true,range:Number.isFinite(m.range)?m.range:null,at:m.at,quantum:m.quantum===true,received:Date.now()};}else if(m.type==='command'&&typeof m.command==='string'&&m.command.length<=210){if(m.command==='read-contract')service?.assist.tap();else if(m.command.startsWith('screen-reply:')){
 const match=/^screen-reply:([a-f0-9-]{36}):([^\r\n]{1,160})$/u.exec(m.command);
 if(match)service?.screenReply(match[1],match[2]);
}else service?.companion.enqueue(m.command);}}catch{}}});
process.stdin.on('end',()=>void stop());
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());
const selfTest=process.argv.includes('--self-test');
let file=process.argv[2];if(file==='--auto')file=null;
// Let adjacent log notifications settle and discard an older lookup result.
let reviewTimer,latestRevision=0,previousAccepted;
function onSnapshot(snapshot,revision){
 latestRevision=revision;clearTimeout(reviewTimer);
 const accepted=new Set(snapshot.contracts.filter(c=>c.status==='acceptance-observed'&&c.acceptanceObservations.some(e=>e.actor==='local-hud')).map(c=>c.missionId));
 if(previousAccepted&&!snapshot.identity.mixedPlayers&&[...accepted].some(id=>!previousAccepted.has(id)))send({type:'mission-accepted'});
 previousAccepted=accepted;
 reviewTimer=setTimeout(async()=>{
  try{
   const result=await projectReceipts(snapshot);
   if(!closing&&revision===latestRevision)service?.assist.review(result.cards);
  }catch{/* The log watcher continues if a catalogue lookup fails. */}
 },1200);
}
async function start(){
 try{
  if(!file){
   const candidates=await discoverLogs();if(closing)return;
   file=automaticLog(candidates);
   if(!file){send({type:'discovery',phase:candidates.length?'choose-file':'searching',candidates});timer=setTimeout(start,10000);return;}
  }
  if(!selfTest&&process.env.STAM_FLIGHT_REVIEW==='1'&&/[\\/]LIVE[\\/]Game\.log$/i.test(file))
    timingReview=startTimingReview(fileURLToPath(new URL('../../flight-timing/',import.meta.url)));
  service=await startLogService({file,timingReview,port:selfTest?0:process.env.STAM_FLIGHT_REVIEW==="1"?23459:DEFAULT_LOG_PORT,apiOnly:true,screenBundle,readFlightMap:()=>flightMap,previewConsole:selfTest?null:await loadPreviewConsole(),onSnapshot,onReadNotice:notice=>send({type:'contract-read',...notice})});
  if(closing){await service.close();process.exit(0);}
  warmReader();
  send({type:'ready',url:service.url,file});
  const report=()=>{if(closing)return;send({type:'status',...service.status()});send({type:'display',display:service.nativeDisplay()});const state=service.freeFlightTelemetry();timingReview?.poll(state);send({type:'free-flight',...state});timer=setTimeout(report,1000);};report();
 }catch(e){send({type:'error',code:e.code==='EADDRINUSE'?'port-busy':'startup-failed'});process.exitCode=1;process.stdin.destroy();clearTimeout(timer);}
}
void start();
