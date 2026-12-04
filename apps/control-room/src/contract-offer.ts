import {instanceScreenEvidence,type Frame} from './contract-screen.ts';
import type {Job} from './mission-trial';

// One continuous exposure of an offer. Undecoded exposures still matter: a
// player can browse to another contract while OCR is reading the previous one.
export type OfferedFrame={view:number;capturedAt:number;lastSeenAt:number;knownIds:readonly string[];frame?:Frame};
type OfferMatch={offer:OfferedFrame;job:Job};
export const offerRetentionMs=120_000;
const acceptGraceMs=2_000;
const titleKey=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[ㆍᆞ•]/gu,'·').replace(/\s+/gu,'');

function forReceipt(offers:readonly OfferedFrame[],job:Job,now:number){
 if(!job.offerAcceptance||!job.signature)return;
 const at=Date.parse(job.offerAcceptance.at),title=titleKey(job.offerAcceptance.title);
 if(!Number.isFinite(at)||at>now||now-at>offerRetentionMs||!title)return;
 const visible=offers.filter(o=>o.capturedAt<=at&&o.capturedAt<=o.lastSeenAt&&at<=o.lastSeenAt+acceptGraceMs);
 const candidates=visible.filter(o=>{
  const f=o.frame;
  if(!f?.offerTab||o.knownIds.includes(job.id)||(!f.goals.length&&!f.continuations.length&&!f.offerRoute))return false;
  if(f.missionId&&f.missionId.toLowerCase()!==job.id.toLowerCase())return false;
  if(instanceScreenEvidence(f,job)==='contradictory')return false;
  return !!f.missionId||titleKey(f.title)===title;
 });
 const byId=candidates.filter(o=>!!o.frame!.missionId);
 if(byId.length===1)return byId[0];
 if(candidates.length!==1)return;
 const candidate=candidates[0]!;
 // At a screen switch an unresolved offer can be the one the pilot accepted.
 if(visible.some(o=>!o.frame?.offerTab))return;
 const competing=visible.filter(o=>o!==candidate&&titleKey(o.frame!.title)===title&&
  (!o.frame!.missionId||o.frame!.missionId.toLowerCase()===job.id.toLowerCase()));
 if(competing.length||visible.some(o=>o.capturedAt>candidate.capturedAt)){
  if(instanceScreenEvidence(candidate.frame!,job)!=='consistent')return;
 }
 return candidate;
}

export function matchOfferedFrame(offers:readonly OfferedFrame[],jobs:readonly Job[],now=Date.now()):OfferMatch[]{
 const byView=new Map<number,OfferMatch[]>();
 for(const job of jobs){
  const offer=forReceipt(offers,job,now);
  if(!offer)continue;
  const matches=byView.get(offer.view)??[];
  matches.push({offer,job});byView.set(offer.view,matches);
 }
 return [...byView.values()].flatMap(matches=>matches.length===1&&
  (matches[0]!.job.state==='ready'||matches[0]!.job.state==='incomplete')?matches:[]);
}
