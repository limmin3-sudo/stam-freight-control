// Only call this on the contract's dedicated title crop after finding its
// accept action. Generic names such as "Supply run" are valid game titles.
export function offerHeading(text:string){
 const lines=text.trim().split(/\n+/).map(line=>line.trim()).filter(Boolean);
 if(!lines.length||lines.length>2)return '';
 const title=lines.join(' ').normalize('NFKC');
 if(title.length<3||title.length>130||!/[\p{L}]/u.test(title)||
  /aUEC|\b(?:availability|reward|contractor|objectives|accept(?:ed)?|SCU)\b|보상|주요\s*목표|수락|의뢰인|유효\s*시간|[:：|]/i.test(title))return '';
 return title;
}

// Parse only the objective column. The narrative often mentions the maximum
// crate size or lists unassigned elevators. Neither supplies a cargo quantity.
export function offerObjectives(text:string){
 const lines=text.normalize('NFKC').replace(/\r/g,'').split('\n');
 const compact=/^([^:：\n]{2,110}?)\s*[:：]\s*([\d,]+)\s*\/\s*([\d,]+)\s*SCU(?:\s*\(운반 화물 물품\))?\s*[.]?$/i;
 for(let i=0;i<lines.length;i++){
  const line=lines[i]!.trim().replace(/^[◆◇♦◊•▶\s]+/u,'');
  // HaulCargo_obj_itemspecifics is a two-line item and destination row
  // in both the English and Korean LIVE localization.
  const row=line.match(compact);
  if(row&&i>0){
   const item=lines[i-1]!.trim().replace(/^[◆◇♦◊•▶\s]+/u,'');
   if(item.length>=2&&item.length<=80&&/^[\p{L}\p{N}][\p{L}\p{N}\s'’()/-]*$/u.test(item)&&
    !/objective|주요\s*목표|Collect|수집|SCU\b/i.test(item)){
    lines[i-1]='';lines[i]=`Deliver ${row[2]}/${row[3]} SCU of ${item} to ${row[1]}.`;
   }
   continue;
  }
  // HaulCargo_obj_itemspecifics_01 in the installed Korean locale.
  const ko=line.match(/^([\d,]+)\s*\/\s*([\d,]+)\s*SCU의\s+(.+?)(?:을|를)\s+(.+?)에\s*전달하세요[.]?$/i);
  if(ko){lines[i]=`Deliver ${ko[1]}/${ko[2]} SCU of ${ko[3]} to ${ko[4]}.`;continue;}
  // An offered manifest can explicitly state a requested quantity with no
  // completed counter. Never reinterpret unitless box counts as SCU.
  lines[i]=line.replace(/^Deliver\s+([\d,]+)\s+SCU\s+of\s+(.+?)\s+to\s+(.+?)\s*\.?$/i,
   'Deliver 0/$1 SCU of $2 to $3.').replace(/^(납품|배송)\s*:\s*([\d,]+)\s+SCU(?=\s*[·•|]\s*화물\s*:)/i,'$1: 0/$2 SCU');
 }
 return lines.join('\n');
}

type OfferRoute={from:string;to:string;item?:string};

// Paired, singular route clauses in the installed Red Wind and Covalex offer
// descriptions. Only an entire recognized location on both sides is evidence.
// A scroll-clipped checklist, a chain leg or a bare list of names is ambiguous.
export function offerRoute(description:string,resolvePlace:(text:string)=>string):OfferRoute|undefined{
 const text=description.normalize('NFKC').trim().replace(/\r/g,'').replace(/\n\s*\n/g,' ␞ ').replace(/\s+/g,' ');
 if(/locations\s*\(any order\)|순서\s*상관없이|어떤\s*(?:주문|순서)|(?:pick\s*up|drop\s*off)\s+locations/i.test(text))return;
 const patterns=[
  // RedWind_HaulCargo_desc_intro provides a visibly labelled pair in two languages.
  /\bPICK UP\s*(?:␞\s*)?Freight elevator at\s+(?<from>[^.!?␞]{2,110}?)\s*\.?\s*(?:␞\s*)?DROP OFF\s*(?:␞\s*)?Freight elevator at\s+(?<to>[^.!?␞]{2,110}?)(?=[.!?␞]|$)/gi,
  /수거하기\s*(?:␞\s*)?화물 엘리베이터 위치\s*:\s*(?<from>[^.!?␞]{2,110}?)\s*\.?\s*(?:␞\s*)?하역 장소\s*(?:␞\s*)?화물 엘리베이터 위치\s*:\s*(?<to>[^.!?␞]{2,110}?)(?=[.!?␞]|$)/g,
  // Direct A-to-B contracts, including the Red Wind waste transfer variant.
  /\b(?:straightforward haul|waste material transfer|simple cargo haul) going from (?:a|the) freight elevator at (?<from>[^.!?␞]{2,110}?) to (?:a freight elevator at )?(?<to>[^.!?␞]{2,110}?)(?=[.!?␞]|$)/gi,
  /(?:^|[.!?,␞])\s*(?<from>[^.!?,␞]{2,110}?)의 화물 엘리베이터에서 (?<to>[^.!?␞]{2,110}?)(?:(?:으)?로 옮기는 일입니다|의 화물 엘리베이터로 간단한 화물 운송)/g,
  // Covalex AToB intro and rehire explicitly name the commodity.
  /\b(?:Pick up|picking up a shipment of) (?<item>[^.!?␞]{2,80}?) from a freight elevator at (?<from>[^.!?␞]{2,110}?) and (?:deliver|successfully delivering) it to a freight elevator at (?<to>[^.!?␞]{2,110}?)(?=[.!?␞]|$)/gi,
  /수거할 화물\s*:\s*(?<item>[^.!?␞]{2,80}?)\.\s*수거 장소\s*:\s*(?<from>[^.!?␞]{2,110}?)의 화물 승강기\.\s*배송 장소\s*:\s*(?<to>[^.!?␞]{2,110}?)의 화물 승강기/g,
  /화물은 (?<item>[^.!?␞]{2,80}?)입니다\.\s*(?<from>[^.!?␞]{2,110}?)의 화물 승강기에서 수거해 (?<to>[^.!?␞]{2,110}?)의 화물 승강기에 내려놓으세요/g,
 ];
 let route:OfferRoute|undefined;
 for(const pattern of patterns)for(const hit of text.matchAll(pattern)){
  const fields=hit.groups!,item=fields.item?.trim();
  // Generic "Pick up cargo ..." is also used in repeating chain and circuit
  // rows. Seeing one of those rows does not establish the whole route.
  if(item&&/^(?:cargo|freight|화물)$/i.test(item))return;
  const from=resolvePlace(fields.from!.trim()),to=resolvePlace(fields.to!.trim());
  if(!from||!to||from===to||route)return;
  route={from,to,...(item?{item}:{})};
 }
 return route;
}
