import catalog from '../../../data/navigation-names.json' with {type:'json'};
import replies from '../../../data/navigation-route-replies.json' with {type:'json'};
const routeYes=new RegExp(replies.yes),routeNo=new RegExp(replies.no);
export const changesRouteReply=(s:string)=>new RegExp(replies.change,'i').test(s);
const placeKeys=new Map<string,string>();
const compact=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
for(const place of catalog.entries.filter(e=>e.kind==='place')){
 for(const value of [place.en,place.ko,place.ko.replace('정거장','스테이션')])if(value)placeKeys.set(compact(value),value);
}
placeKeys.set('루인','Ruin Station');
const spellings=[...placeKeys.keys()].sort((a,b)=>b.length-a.length);
function namedList(text:string){
 const ending=/(?:에서\s*(?:끝내|마쳐)|(?:을|를)\s*마지막으로)(?:\s*줘)?$/i.test(text)||/\s+ending at\s+/i.test(text);
 let q=text.replace(/(?:에서\s*(?:끝내|마쳐)|(?:을|를)\s*마지막으로)(?:\s*줘)?$/,'').replace(/\s+ending at\s+/i,',').replace(/(?:최단\s*(?:거리|경로)|최적\s*경로)(?:로|를)?\s*(?:짜|계산해|찾아)?\s*(?:줘|주세요)?$/,'').trim();
 if(!q||q.length>600)return null;
 const chunks=q.split(/\s*[,，、→]\s*|\s+and\s+|(?:하고|이랑|랑)\s+/i).map(compact).filter(Boolean);
 const names:string[]=[];
 for(const chunk of chunks){
  const parts=new Map<number,string[]>();parts.set(chunk.length,[]);
  for(let i=chunk.length-1;i>=0;i--){
   const k=spellings.find(key=>chunk.startsWith(key,i)&&parts.has(i+key.length));
   if(k)parts.set(i,[placeKeys.get(k)!,...parts.get(i+k.length)!]);
  }
  const found=parts.get(0);if(!found)return null;names.push(...found);
 }
 const end=ending?names.at(-1):undefined;
 return names.length>=2?{kind:'list' as const,names,end}:null;
}
export function routeReply(text:string):boolean|undefined{
 const reply=text.trim().toLowerCase().replace(/[.!。！]+$/,'').replace(/[\s,，]+/g,'');
 if(routeYes.test(reply))return true;
 if(routeNo.test(reply))return false;
}
export const jokeOfferKo='그건 잘 모르겠네요. 대신 아재개그 하나 해 드릴까요?';
export const jokeOfferEn="That's outside my flight plan. How about a dad joke?";
export const wantsJoke=(q:string)=>/^(?:아재\s*개그|농담|개그|재밌는\s*말)(?:\s*(?:한\s*(?:개|편|번)|하나))?\s*(?:해\s*줘|들려\s*줘|부탁해)?[.!? ]*$|^(?:tell me (?:a |one )?(?:dad )?joke|dad joke)[.!? ]*$/i.test(q);
export const businessWords=/미션|계약|경로|항로|목적지|경유|거래|시세|가격|얼마|적재|화물|수거|픽업|배송|무역|항성계|퀀텀|격납고|착륙|이륙|함선|재고|수요|매입|판매|route|waypoint|mission|contract|cargo|haul|trade|price|stock|demand|buy|sell|destination|hangar|quantum|landing/i;
export function routeRequest(text:string){
 const q=text.trim().replace(/[.!?]+$/,'').trim();
 if(/하지\s*마|말고|don't|do not/i.test(q))return null;
 if(/^(?:(?:남은|현재)\s*)?(?:최적\s*(?:경로|항로)|(?:경로|항로)(?:를)?\s*최적화)(?:\s*(?:로|다시|짜|계산|해|줘|주세요))*$|^optimi[sz]e (?:the |my )?(?:remaining )?route$/i.test(q))return {kind:'optimize' as const};
 let m=/^(?:경로|항로)(?:에|에다가)\s*(.+?)(?:을|를)?\s*(?:추가|넣어)(?:해)?\s*(?:줘|주세요)?$|^(.+?)(?:을|를)?\s*(?:경로|항로)에\s*(?:추가|넣어)(?:해)?\s*(?:줘|주세요)?$|^add (.+?) to (?:the |my )?route$/i.exec(q);
 if(m)return {kind:'add' as const,to:(m[1]||m[2]||m[3])!.trim()};
 m=/^(.+?)(?:을|를)?\s*추가(?:해)?\s*(?:줘|주세요)$/i.exec(q);
 if(m&&!businessWords.test(m[1]!))return {kind:'add' as const,to:m[1]!.trim()};
 m=/^(?:(.+?)(?:에서|부터)\s*)?(.+?)(?:으로|로|까지)\s*(?:가는\s*)?(?:경로|항로)(?:를)?\s*(?:짜|계산해|만들어)\s*(?:줘|주세요)?$|^plan (?:a |the )?route (?:from (.+?) )?to (.+)$/i.exec(q);
 if(m){
  const parts=(m[2]||m[4])!.split(/(?:을|를)?\s*(?:거쳐(?:서)?|찍고)\s*|\s+via\s+/i).map(p=>p.trim()).filter(Boolean);
  const english=Boolean(m[4]),to=english?parts.shift():parts.pop();
  if(to)return {kind:'plan' as const,from:m[1]||m[3],via:parts.flatMap(p=>p.split(/\s*,\s*|(?:하고|이랑|랑)\s+|\s+and\s+/i)),to};
 }
 return namedList(q);
}
export function priceRequest(text:string){
 const q=text.trim();
 if(/(?:샀어|팔았|완료|기록해|넣어|판매처.*항로|bought|sold|add to|record)/i.test(q))return null;
 const buy=/(?:매입가|구매가|구입가|어디서?\s*(?:사|살)|싸게\s*사|사면|사려면|살\s*(?:때|곳)|\bbuy(?:ing)?\b)/i.test(q);
 const sell=/(?:판매가|매각가|어디[서에]?\s*팔|팔면|팔아야|팔\s*(?:때|곳)|\bsell(?:ing)?\b)/i.test(q);
 if(!buy&&!sell&&!/시세|얼마야|가격|단가.*(?:얼마|알려)|\bprice\b|\bquote\b/i.test(q))return null;
 if(!buy&&!sell&&/시간|거리|남았|잔액|이익|수익|연료|계약|미션|비용|budget|profit|balance/i.test(q))return null;
 const m=/([\d,.+-]+)\s*(?:scu|에스씨유)/i.exec(q);
 const amount=m?Number(m[1]!.replaceAll(',','')):undefined;
 return {side:buy&&sell?'both' as const:buy?'buy' as const:sell?'sell' as const:undefined,amount,bad:amount!==undefined&&(!Number.isSafeInteger(amount)||amount<=0||amount>999999)};
}
