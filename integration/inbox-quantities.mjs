import {deliveryGroups,quantitiesReady,actualQuantity} from '../delivery-totals.mjs';
// Quantity rules shared by the inbox and the console. Kept free of the
// mission catalogue so the main page does not download the receipt library.
const key=s=>String(s||'').normalize('NFKC').trim().toLowerCase();

// Actual-quantity readiness; upper-bound estimates require a separate opt-in.
export function cardReady(card,places=[]){const ids=new Set(places.map(p=>p.id));return !!card&&!card.ended&&!card.conflict&&card.rows.length>0&&quantitiesReady({cargo:card.rows,_deliveryTotals:card.deliveryTotals})&&card.rows.every(r=>typeof r.commodity==='string'&&r.commodity.trim()&&ids.has(r.pickupId)&&ids.has(r.dropoffId));}

// Receipt selection and reviewed inputs are separate from the saved hauling plan.
export function upperBoundDraft(draft){const next=structuredClone(draft);for(const r of next.cargo){if(Number.isSafeInteger(r.scu)&&r.scu>0&&!r._scuEstimated)continue;const b=r._quantityBounds,max=b?.unit==='SCU'?b.max:(r.commodity==='CryoPod'||r._cargoShape==='cryopod')&&b?.unit==='items'?b.max:null;if(Number.isSafeInteger(max)&&max>0&&max<=10000){r.scu=max;r._scuEstimated=true;r.boxes=[];}}return next;}
export function upperBoundReady(card,places=[]){return cardReady({...card,rows:card.rows.map(r=>{if(!r._scuEstimated)return r;const b=r._quantityBounds,valid=(b?.unit==='SCU'||(r.commodity==='CryoPod'||r._cargoShape==='cryopod')&&b?.unit==='items')&&r.scu===b.max;return valid?{...r,_scuEstimated:false}:r;})},places);}
export function cardCertainty(card){
 const deliveries=deliveryGroups({cargo:card.rows,_deliveryTotals:card.deliveryTotals}),reserved=new Set(deliveries.filter(g=>g.reservation).map(g=>g.dropoffId));
 if(card.rows.some(r=>r._scuEstimated&&!reserved.has(r.dropoffId)))return 'upper-bound';
 if(!card.rows.length||card.rows.some(r=>!actualQuantity(r)&&!reserved.has(r.dropoffId)))return 'unavailable';
 const validBoxes=(boxes,total)=>boxes?.length&&boxes.every(b=>[1,2,4,8,16,24,32].includes(b.size)&&Number.isSafeInteger(b.count)&&b.count>0)&&boxes.reduce((n,b)=>n+b.size*b.count,0)===total;
 const groups=new Map();for(const row of card.rows){const key=(reserved.has(row.dropoffId)?'':row.pickupId)+'|'+row.dropoffId;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
 const confirmed=[...groups.values()].every(rows=>{const pending=reserved.has(rows[0].dropoffId);if(!pending&&rows.every(r=>validBoxes(r.boxes,r.scu)))return true;const configs=(card.destinationBoxes||[]).filter(c=>c.pickupId===(pending?null:rows[0].pickupId)&&c.dropoffId===rows[0].dropoffId),total=pending?deliveries.find(g=>g.dropoffId===rows[0].dropoffId).total:rows.reduce((n,r)=>n+r.scu,0);return configs.length===1&&configs[0].origin!=='template'&&validBoxes(configs[0].boxes,total);});
 return confirmed?'boxes':'quantity';
}

function applyRequiredTotal(rows,scu,{useBounds=true,manual=false}={}){
 if(!rows.length||!Number.isSafeInteger(scu)||scu<1||scu>rows.length*10000)throw Error('invalid-delivery-total');
 // A hand-delivered parcel has an item count and separate fractional contents.
 // It cannot be a variable in a whole-SCU freight reservation.
 if(rows.some(row=>row._parcelContents))throw Error('invalid-delivery-total');
 if(manual&&rows.length===1){
  rows[0].scu=scu;rows[0]._scuEstimated=false;rows[0]._scuAssumed=false;return;
 }
 const remaining=rows.filter(row=>!actualQuantity(row));
 const known=rows.filter(actualQuantity).reduce((sum,row)=>sum+row.scu,0);
 if(!remaining.length&&scu!==known)throw Error('conflicting-delivery-total');
 if(remaining.length===1&&scu-known>10000)throw Error('invalid-delivery-total');
 const ranges=remaining.map(row=>{
  const bounds=row._quantityBounds;
  const valid=useBounds&&bounds?.unit==='SCU'&&Number.isSafeInteger(bounds.max)&&bounds.max>=1&&
   (bounds.min==null||Number.isSafeInteger(bounds.min)&&bounds.min<=bounds.max);
  return valid?[Math.max(1,bounds.min||1),bounds.max]:[1,scu];
 });
 const min=known+ranges.reduce((sum,[low])=>sum+low,0);
 const max=known+ranges.reduce((sum,[,high])=>sum+high,0);
 if(scu<min||scu>max)throw Object.assign(Error('delivery-total-outside-bounds'),{min,max});
 remaining.forEach((row,i)=>{
  // Eliminate the other orders using their full allowed ranges. Only a
  // singleton interval identifies this pickup's share of the delivery.
  const [low,high]=ranges[i];
  const first=Math.max(low,scu-(max-high)),last=Math.min(high,scu-(min-low));
  if(first===last&&first<=10000){row.scu=first;row._scuEstimated=false;row._scuAssumed=false;}
 });
}

export function withDeliveryTotal(draft,dropoffId,scu){
 const next=structuredClone(draft),rows=next.cargo.filter(r=>r.dropoffId===dropoffId);
 applyRequiredTotal(rows,scu,{manual:true});
 next._deliveryTotals=[...(next._deliveryTotals||[]).filter(t=>t.dropoffId!==dropoffId),{dropoffId,scu}];return next;
}

export function withObservedDeliveryTotals(card){
 const draft={cargo:card.rows,_deliveryTotals:[...(card.deliveryTotals||[])]};
 if(!card.quantityHints?.length)return draft;
 draft.cargo=structuredClone(card.rows);
 for(const {dropoffId,rows} of deliveryGroups(draft)){
  const hints=card.quantityHints.filter(h=>h.dropoffId===dropoffId);
  if(!dropoffId||!hints.length||rows.some(r=>!r.commodity))continue;
  let total=0,complete=true;
  for(const [item,members] of Map.groupBy(rows,row=>key(row.commodity))){
   const matching=hints.filter(h=>key(h.commodity)===item);
   if(!matching.length&&members.every(actualQuantity)){total+=members.reduce((n,r)=>n+r.scu,0);continue;}
   if(matching.length!==1||draft.cargo.some(r=>!r.dropoffId&&(!r.commodity||key(r.commodity)===item))){
    complete=false;continue;
   }
   try{
    applyRequiredTotal(members,matching[0].scu,{useBounds:card.quantityBoundsVerified===true});
    total+=matching[0].scu;
   }catch{complete=false;}
  }
  if(complete&&hints.every(h=>rows.some(r=>key(h.commodity)===key(r.commodity)))&&
     !draft._deliveryTotals.some(t=>t.dropoffId===dropoffId))draft._deliveryTotals.push({dropoffId,scu:total});
 }
 return draft;
}
