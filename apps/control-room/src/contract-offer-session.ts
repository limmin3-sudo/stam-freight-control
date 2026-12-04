import type {Frame} from './contract-screen';
import type {Job} from './mission-trial';
import type {CaptureSample} from './game-capture';
import {matchOfferedFrame,offerRetentionMs,type OfferedFrame} from './contract-offer.ts';

// Unaccepted screens stay in memory in the window-sharing session. Persist
// and relay the original only after the live receipt supplies its owning ID.
export function offerSession(liveJobs:()=>readonly Job[]|undefined, attach:(job:Job,frame:Frame)=>Promise<void>,
  buffered:(hasFrame:boolean)=>void, failed:()=>void) {
  const views = new Map<number,OfferedFrame>();
  const assigned = new Map<number,string>();
  let closed=false, busy=false, dirty=false, holding=false;
  let retryAfter=0;
  function updateHolding(){
    const next=[...views.values()].some(offer=>offer.frame&&!assigned.has(offer.view));
    if(next!==holding){holding=next;buffered(next);}
  }
  function clear(){
    views.clear();assigned.clear();updateHolding();
  }
  async function reconcile(){
    if(closed)return;
    const jobs=liveJobs();
    if(!jobs){clear();return;}
    if(busy){dirty=true;return;}
    if(!holding||Date.now()<retryAfter)return;
    busy=true;
    try{
      // Keep successful views in the matching cohort until they expire.
      // Otherwise consuming one could make a second ambiguous pairing unique.
      const pairs=matchOfferedFrame([...views.values()],jobs);
      for(const {offer,job} of pairs){
        if(closed)break;
        if(liveJobs()!==jobs){dirty=true;break;}
        if(!offer.frame||assigned.has(offer.view)||[...assigned.values()].includes(job.id))continue;
        if(views.get(offer.view)!==offer)continue;
        await attach(job,offer.frame);
        if(closed)break;
        if(views.get(offer.view)===offer)assigned.set(offer.view,job.id);
      }
    }catch{retryAfter=Date.now()+3000;if(!closed)failed();}
    finally{
      busy=false;updateHolding();
      if(dirty&&!closed){dirty=false;void reconcile();}
    }
  }
  function sample(observation:CaptureSample){
    if(closed)return;
    const jobs=liveJobs();
    if(!jobs){clear();return;}
    for(const [key,offer] of views){
      if(observation.at-offer.lastSeenAt>offerRetentionMs){views.delete(key);assigned.delete(key);}
    }
    if(observation.tab==='offer'){
      const seen=views.get(observation.view);
      if(seen)seen.lastSeenAt=observation.at;
      else views.set(observation.view,{view:observation.view,capturedAt:observation.at,lastSeenAt:observation.at,
        knownIds:jobs.map(j=>j.id)});
    }
    // Retain short observations without a decoded image too. A subsequent
    // offer is evidence of browsing away, even if it closed before OCR ended.
    while(views.size>24){
      const first=views.keys().next().value!;
      views.delete(first);assigned.delete(first);
    }
    updateHolding();
    if(holding)void reconcile();
  }
  function decoded(frame:Frame,at:CaptureSample){
    if(closed||!liveJobs()||at.tab!=='offer')return;
    const seen=views.get(at.view);
    if(!seen||at.at<seen.capturedAt||assigned.has(at.view))return;
    seen.frame=frame;
    updateHolding();void reconcile();
  }
  return {sample,decoded,reconcile,stop(){closed=true;clear();}};
}
