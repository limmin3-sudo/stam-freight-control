import {useEffect,useMemo,useRef,useState} from 'react';
import {connectLive,type LiveConnection} from '../../../integration/log/live-client.mjs';
import type {PlayerFix,RouteOrigin,BoardedShip} from '../../../integration/log/live-client.mjs';
import {appendFix} from './position-track';
import type {Job} from './mission-trial';
import {correctReceipt,decodeReceiptCache,effectiveReceipts,receiptCacheKey,receiveReceipts} from './receipt-cache';
import type {ReceiptCache,ReceiptResult} from './receipt-cache';

type Result={phase:ReceiptResult['phase']|'error';cards:Job[];fileUnavailable?:boolean};
function restore(){
 try{return {cache:decodeReceiptCache(sessionStorage.getItem(receiptCacheKey)),failed:false};}
 catch{return {cache:null,failed:true};}
}
export function useLogReceipts(){
 const [initial]=useState(restore);
 const [cache,setCache]=useState(initial.cache),current=useRef(cache);current.current=cache;
 const [storageError,setStorageError]=useState(initial.failed?'restore':'');
 const [phase,setPhase]=useState<Result['phase']|'idle'|'reading'>(cache?.phase||'idle');
 const [fileUnavailable,setFileUnavailable]=useState(false);
 const [cached,setCached]=useState(!!cache);
 const worker=useRef<Worker|null>(null),watch=useRef<ReturnType<typeof setInterval>|undefined>(undefined);
 const generation=useRef(0),readingLive=useRef(false);
 const [watching,setWatching]=useState(false);
 const companion=useRef<LiveConnection|null>(null);
 const [source,setSource]=useState<'companion'|'browser'|'file'|null>(null);
 const [connection,setConnection]=useState('off');
 const [boarded,setBoarded]=useState<BoardedShip|null>(null);
 const [routeOrigin,setRouteOrigin]=useState<RouteOrigin|null>(null);
 const [positionTrack,setPositionTrack]=useState<PlayerFix[]>([]);
 useEffect(()=>{connectCompanion();return()=>{generation.current++;companion.current?.disconnect();companion.current=null;};},[]);
 useEffect(()=>()=>{generation.current++;clearInterval(watch.current);worker.current?.terminate();worker.current=null;},[]);
 function persist(next:ReceiptCache){
  current.current=next;setCache(next);
  try{sessionStorage.setItem(receiptCacheKey,JSON.stringify(next));setStorageError('');}
  catch{setStorageError('save');}
 }
 function saveCorrection(card:Job){
  // Manual/sample/selected-only contracts belong to the existing flight store.
  if(!card.signature||!current.current?.cards.some(c=>c.id===card.id))return;
  persist(correctReceipt(current.current,card));
 }
 function saveReversibleCorrection(card:Job){
  const cache=current.current;
  if(!cache)throw Error('수신함 연결을 확인하세요.');
  const before=cache.corrections[card.id];
  const updated=correctReceipt(cache,card),written=updated.corrections[card.id];
  persist(updated);
  return ()=>{
   const latest=current.current;
   if(!latest||latest.corrections[card.id]!==written)throw Error('수신 카드가 바뀌어 되돌릴 수 없어요.');
   const corrections={...latest.corrections};
   if(before)corrections[card.id]=before;else delete corrections[card.id];
   persist({...latest,corrections});
  };
 }
 function stopWatching(){
  generation.current++;companion.current?.disconnect();companion.current=null;setBoarded(null);setRouteOrigin(null);setConnection('off');setSource(null);clearInterval(watch.current);watch.current=undefined;
  worker.current?.terminate();worker.current=null;readingLive.current=false;setWatching(false);
  setPhase(prior=>prior==='reading'?(current.current?.phase||'idle'):prior);
 }
 function connectCompanion(){
  stopWatching();const serial=generation.current;
  const active=()=>serial===generation.current;
  let queued:{snapshot:unknown;revision:number}|null=null;
  let busy=false,hasReceived=false,servicePhase='offline',revision=0;
  const flush=()=>{if(!active()||!queued||busy||servicePhase!=='watching'||queued.revision===0||queued.revision<revision)return;busy=true;const {snapshot}=queued;queued=null;worker.current?.postMessage({snapshot});};
  companion.current=connectLive({
   onSnapshot(snapshot,snapshotRevision){
    if(!active())return;
    try{
     if(!worker.current){
      const next=new Worker(new URL('./receipt-log.worker.mjs',import.meta.url),{type:'module'});worker.current=next;
      next.onmessage=({data}:MessageEvent<Result>)=>{if(!active())return;busy=false;hasReceived=accept(data);if(servicePhase==='offline'||servicePhase==='waiting-file')setCached(!!current.current);flush();};
      next.onerror=()=>{if(!active())return;next.terminate();worker.current=null;busy=false;failed();};
     }
     queued={snapshot,revision:snapshotRevision};flush();
    }catch{busy=false;failed();}
   },
   onStatus(status){if(!active())return;
    setBoarded(status.phase==='watching'?status.boarded??null:null);
    setRouteOrigin(status.phase==='watching'?status.routeOrigin??null:null);
    if(status.phase==='watching')setPositionTrack(track=>appendFix(track,status.playerPosition??null));
    servicePhase=status.phase;revision=status.revision||0;flush();setConnection(status.phase);setWatching(status.phase==='watching'||status.phase==='catching-up');if(status.phase==='offline'||status.phase==='waiting-file')setCached(!!current.current);else if(status.phase==='watching'&&revision>0&&hasReceived)setCached(false);},
   onError(){if(active()){setBoarded(null);setRouteOrigin(null);setConnection('error');setWatching(false);setCached(!!current.current);}},
   onDisconnect(){},
  });
  if(companion.current){setSource('companion');setConnection('offline');}
 }
 function failed(unavailable=false){setFileUnavailable(unavailable);setPhase('error');setCached(!!current.current);}
 function accept(value:Result){
  if(value.phase==='error'){failed(value.fileUnavailable);return false;}
  try{const next=receiveReceipts({phase:value.phase,cards:value.cards},current.current);persist(next);setPhase(value.phase);setCached(false);return true;}
  catch{failed();return false;}
 }
 function read(file:File){
  stopWatching();setSource('file');setPhase('reading');setCached(!!current.current);
  try{
   const next=new Worker(new URL('./receipt-log.worker.mjs',import.meta.url),{type:'module'});worker.current=next;
   next.onmessage=({data}:MessageEvent<Result>)=>{
    if(worker.current!==next)return;next.terminate();worker.current=null;accept(data);
   };
   next.onerror=()=>{if(worker.current!==next)return;next.terminate();worker.current=null;failed();};
   next.postMessage(file);
  }catch{worker.current?.terminate();worker.current=null;failed();}
 }
 const picker=(window as Window & {showOpenFilePicker?:(options:unknown)=>Promise<FileSystemFileHandle[]>}).showOpenFilePicker;
 async function follow(){
  if(!picker)return;
  stopWatching();const serial=generation.current;
  try{
   const [handle]=await picker.call(window,{multiple:false,types:[{description:'Game.log',accept:{'text/plain':['.log']}}]});
   if(!handle||serial!==generation.current)return;
   let stamp='',polling=false;
   const poll=async()=>{
    if(polling||readingLive.current||serial!==generation.current)return;
    polling=true;
    try{
     const file=await handle.getFile(),next=file.size+':'+file.lastModified;
     if(serial===generation.current&&next!==stamp){stamp=next;readingLive.current=true;worker.current?.postMessage({file,live:true});}
    }catch{if(serial===generation.current){stopWatching();failed();}}
    finally{polling=false;}
   };
   const next=new Worker(new URL('./receipt-log.worker.mjs',import.meta.url),{type:'module'});worker.current=next;
   next.onmessage=({data}:{data:Result})=>{if(serial!==generation.current)return;readingLive.current=false;if(!accept(data))stopWatching();};
   next.onerror=()=>{if(serial===generation.current){stopWatching();failed();}};
   setSource('browser');setPhase('reading');setCached(!!current.current);setWatching(true);watch.current=setInterval(()=>void poll(),2000);await poll();
  }catch(error){if(serial===generation.current&&(error as Error).name!=='AbortError'){stopWatching();failed();}}
 }
 const cards=useMemo(()=>effectiveReceipts(cache),[cache]);
 const liveCards=phase==='loaded'&&!cached&&watching&&(source==='browser'||source==='companion'&&connection==='watching')?cache?.cards:undefined;
 return {phase,fileUnavailable,rawCards:cache?.cards||[],liveCards,cards,cached,storageError,saveCorrection,saveReversibleCorrection,read,follow,watching,stopWatching,canWatch:!!picker,source,connection,connectCompanion,positionTrack,routeOrigin,boarded};
}
