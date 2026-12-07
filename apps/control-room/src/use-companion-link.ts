import {useEffect,useRef,useState} from 'react';
import type {MarketReply,SpokenQuote} from './companion-guidance';
import type {CompanionSummary} from './CompanionDisplay';
type Feed={language:'ko'|'en'|'mix';routeReadback:boolean;receiptReadback:boolean;rideChat:boolean;receiptView:string;receiptHints:string[];placePrompt:()=>{id:string;names:string[]}|undefined;quantityPrompt:()=>string|undefined;receiptFollowup:()=>boolean;awaitingDetails:()=>boolean;display:()=>CompanionSummary;proposal?:string;proposalText?:string;execute:(s:string)=>Promise<string|MarketReply|void>;clear:()=>void};
export function useCompanionLink(enabled:boolean,feed:Feed){
 const ref=useRef(feed);ref.current=feed;
 const [status,setStatus]=useState('connecting');
 useEffect(()=>{
  if(!enabled)return;
  let stopped=false,token='',last=0,sequence=0,timer:ReturnType<typeof setTimeout>,active:AbortController|undefined;
  let answer:{id:number;text:string;quotes?:SpokenQuote[];language:'ko'|'en'|'mix'}|undefined,newest=0,paired=false,navSupported=false,tradeSupported=false,startSupported=false,inboxSupported=false,catchUp=false;
  let session=crypto.randomUUID();const preview=location.protocol==='http:'&&location.hostname==='127.0.0.1'&&location.pathname.startsWith('/console/');
  const base=preview?location.origin:'http://127.0.0.1:23458';
  async function request(path:string,body?:unknown){
   active=new AbortController();const timeout=setTimeout(()=>active?.abort(),4500);
   try{const r=await fetch(base+path,{method:body?'POST':'GET',headers:path==='/api/pair'?{'X-STAM-Client':'flight-deck'}:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:active.signal,credentials:'omit',redirect:'error'});
    const value=await r.json();if(!r.ok)throw Error(value.error||'offline');return value;
   }finally{clearTimeout(timeout);}
  }
  async function poll(){
   let delay=1000;
   try{
    if(!token){const p=await request('/api/pair');if(stopped)return;if(!/^[a-f0-9]{64}$/.test(p.token))throw Error('offline');token=p.token;
     const v=await request('/api/status');if(v.capabilities?.display!==2)throw Error('upgrade');paired=v.capabilities?.copilot===1;navSupported=v.capabilities?.navigator===1;tradeSupported=v.capabilities?.tradeActions===1;startSupported=v.capabilities?.tradeStart===1;inboxSupported=v.capabilities?.inbox===1;
    }
    if(stopped)return;const {proposal,language}=ref.current;const display=ref.current.display();
    const packet={session,sequence:++sequence,display:{...display,language,inbox:inboxSupported?display.inbox:undefined,tradeAction:tradeSupported&&(startSupported||display.tradeAction?.action!=='start')?display.tradeAction:undefined,switchable:tradeSupported&&display.switchable,navigation:navSupported?display.navigation:undefined,lines:display.lines.slice(0,6).map(l=>l.slice(0,180)),title:display.title.slice(0,100),guidance:{...display.guidance},copilot:paired,routeReadback:!!proposal&&ref.current.routeReadback,receiptReadback:!!proposal&&ref.current.receiptReadback,rideChat:paired&&ref.current.rideChat,receiptReview:paired,placePrompt:paired?ref.current.placePrompt():undefined,quantityPrompt:paired?ref.current.quantityPrompt():undefined,receiptHints:paired?[...ref.current.receiptHints]:undefined,receiptView:paired?ref.current.receiptView:undefined,receiptFollowup:paired&&ref.current.receiptFollowup(),awaitingDetails:paired&&ref.current.awaitingDetails(),proposal,proposalText:ref.current.proposalText?.slice(0,210),answer:answer?.language===language?answer:undefined}};
    const bytes=()=>new TextEncoder().encode(JSON.stringify(packet)).length;
    const limit=(packet.display.inbox||packet.display.navigation||packet.display.tradeAction)?98304:4096;
    if(bytes()>limit)packet.display.receiptHints=undefined;
    while(packet.display.lines.length>1&&bytes()>limit)packet.display.lines.pop();
    for(const key of ['profit','cash','afterLoad','load','destination'] as const){if(bytes()<=limit)break;delete packet.display.guidance[key];}
    if(bytes()>limit)packet.display.placePrompt=undefined;
    await request('/api/display',packet);
    if(stopped)return;const result=await request('/api/commands?session='+session+'&after='+last+(catchUp?'':'&wait=1'));if(stopped)return;
    catchUp=false;
    for(const row of result.commands??[]){
     if(!Number.isSafeInteger(row.id)||row.id<=last)continue;last=row.id;
     if(typeof row.command!=='string'||Date.now()-row.at>10000||row.at>Date.now())continue;
     // Allow the React update from this command to reach the overlay before the next idle wait.
     catchUp=true;newest=row.id;
     const replyLanguage=ref.current.language;
     const reply=(result:string|MarketReply|void)=>{
      if(stopped||!result||newest!==row.id||ref.current.language!==replyLanguage)return;
      const text=typeof result==='string'?result:result.text;
      answer={id:row.id,text:text.slice(0,240),quotes:typeof result==='object'?result.quotes:undefined,language:replyLanguage};
     };
     void ref.current.execute(row.command).then(reply,()=>reply(replyLanguage==='en'?'Could not process the request. Please try again.':'요청을 처리하지 못했습니다. 다시 확인해 주세요.'));
    }
    setStatus(paired?'connected':'older');delay=100;
   }catch(e){if(stopped)return;const code=e instanceof Error?e.message:'offline';setStatus(code==='display-in-use'?'busy':code==='upgrade'?'upgrade':'offline');
    if(token){ref.current.clear();newest=0;answer=undefined;session=crypto.randomUUID();last=0;sequence=0;}token='';delay=2000;
   }finally{if(!stopped){if(delay===100)void poll();else timer=setTimeout(poll,delay);}}
  }
  setStatus('connecting');void poll();
  return ()=>{stopped=true;clearTimeout(timer);active?.abort();if(token)void fetch(base+'/api/display',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({session,sequence:++sequence,clear:true}),credentials:'omit',keepalive:true}).catch(()=>{});};
 },[enabled]);
 return status;
}
