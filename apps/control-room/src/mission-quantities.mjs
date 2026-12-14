import {upperBoundDraft,upperBoundReady,cardCertainty} from '../../../integration/inbox-quantities.mjs';
import {deliveryGroups,quantitiesReady} from '../../../delivery-totals.mjs';

import {parcelContentScu} from './parcel-contents.ts';

// Reuse the original evidence rules. Never promote a catalogue ceiling to an actual quantity.
export function quantityPlan(mission,allowUpperBounds=true){
 const planned=allowUpperBounds?upperBoundDraft(mission):structuredClone(mission);
 const card={rows:planned.cargo,deliveryTotals:planned._deliveryTotals,destinationBoxes:planned.destinationBoxes};
 const places=planned.cargo.flatMap(row=>[{id:row.pickupId},{id:row.dropoffId}]);
 const hasParcels=planned.cargo.some(row=>row._parcelContents);
 const ready=!hasParcels&&(quantitiesReady(planned)||allowUpperBounds&&upperBoundReady(card,places));
 const deliveries=deliveryGroups(planned).map(group=>{
  const unknown=group.unknown.some(row=>parcelContentScu(row._parcelContents)===null);
  let total=group.scu;
  if(hasParcels&&group.total===null){
   total=group.rows.reduce((sum,row)=>sum+(parcelContentScu(row._parcelContents)??(Number.isSafeInteger(row.scu)&&row.scu>0?row.scu:0)),0);
  }
  return {id:group.dropoffId,total,confirmed:group.total!==null||!unknown,unknown};
 });
 const certainty=hasParcels&&deliveries.every(d=>d.confirmed)?'parcel':ready?cardCertainty(card):'unavailable';
 return {mission:planned,ready,certainty,scu:deliveries.reduce((sum,d)=>sum+d.total,0),deliveries};
}
