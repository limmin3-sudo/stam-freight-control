// Minimum open path from a fixed origin, optionally ending at a named stop.
export function orderByDistance(start,visits,end,meters){
  const ids=[...new Set(visits)].filter(id=>id!==start&&id!==end);
  const tail=end&&end!==start?[end]:end===start&&ids.length?[start]:[];
  if(!ids.length)return tail;
  if(ids.length>14){
    const order=tail.slice();
    for(const id of ids){
      let best=0,min=Infinity;
      for(let i=0;i<=order.length-tail.length;i++){
        const a=order[i-1]??start,b=order[i];
        const cost=meters(a,id)+(b?meters(id,b)-meters(a,b):0);
        if(cost<min){min=cost;best=i;}
      }
      order.splice(best,0,id);
    }
    return order;
  }
  const n=ids.length,full=(1<<n)-1,dist=new Float64Array((full+1)*n).fill(Infinity);
  const prev=new Int8Array(dist.length).fill(-1);
  const edges=ids.map(a=>ids.map(b=>a===b?0:meters(a,b)));
  for(let i=0;i<n;i++)dist[(1<<i)*n+i]=meters(start,ids[i]);
  for(let mask=1;mask<full;mask++)for(let last=0;last<n;last++){
    const before=dist[mask*n+last];if(!Number.isFinite(before))continue;
    for(let next=0;next<n;next++)if(!(mask&(1<<next))){
      const cell=(mask|(1<<next))*n+next,cost=before+edges[last][next];
      if(cost<dist[cell]){dist[cell]=cost;prev[cell]=last;}
    }
  }
  let last=-1,best=Infinity,mask=full;
  for(let i=0;i<n;i++){const total=dist[full*n+i]+(end?meters(ids[i],end):0);if(total<best){best=total;last=i;}}
  if(last<0)throw Error('No connected itinerary');
  const order=[];
  while(last>=0){order.push(ids[last]);const p=prev[mask*n+last];mask^=1<<last;last=p;}
  return [...order.reverse(),...tail];
}
