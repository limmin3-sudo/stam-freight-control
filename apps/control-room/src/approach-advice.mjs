import almanac from '../../../data/navigation-bodies.json' with {type:'json'};

const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const delta=(a,b)=>a.map((v,i)=>v-b[i]);
const length=a=>Math.hypot(...a);
const rad=Math.PI/180;
const epoch=Date.parse(almanac.epoch);

// Target positions are in atlas metres. Only ground sites close to the measured radius qualify.
export function daylight(site,parent,now){
  const body=almanac.bodies[parent?.name];
  if(!body?.hours||!parent?.position||!site?.position||site.parentId!==parent.id||site.type==='Planet'||site.type==='Moon')return null;
  const p=delta(site.position,parent.position),r=length(p),radius=body.radiusKm*1000;
  if(!r||Math.abs(r-radius)>Math.max(10000,.03*radius))return null;
  const angle=(body.sunLongitude-360*((now-epoch)/(3600000*body.hours)%1))*rad;
  const lat=body.sunLatitude*rad;
  const cosine=dot(p,[Math.cos(lat)*Math.cos(angle),Math.cos(lat)*Math.sin(angle),Math.sin(lat)])/r;
  const elevation=Math.asin(Math.max(-1,Math.min(1,cosine)))/rad;
  return elevation>1?'day':elevation< -1?'night':'horizon';
}

export function approachAdvice(atlas,ship,site){
  if(!ship?.xyz||!site||ship.system!==site.system)return null;
  const points=atlas.locations.filter(p=>p.system===site.system);
  const bodies=points.filter(p=>['Planet','Moon'].includes(p.type)&&almanac.bodies[p.name]);
  function obstacle(a,b){
    const ab=delta(b,a),square=dot(ab,ab);
    if(!square)return null;
    let hit=null,first=Infinity;
    for(const body of bodies){
      const t=dot(delta(body.position,a),ab)/square;
      if(t<=0||t>=1||t>=first)continue;
      const miss=length(ab.map((v,i)=>a[i]+v*t-body.position[i]));
      if(miss<almanac.bodies[body.name].radiusKm*1000){first=t;hit=body;}
    }
    return hit;
  }
  const blocked=obstacle(ship.xyz,site.position);
  if(!blocked)return null;
  let via=null,best=Infinity;
  for(const p of points){
    if(!p.qt||p.id===site.id||['Planet','Moon','Star'].includes(p.type))continue;
    const cost=length(delta(ship.xyz,p.position))+length(delta(site.position,p.position));
    if(cost<best&&!obstacle(ship.xyz,p.position)&&!obstacle(p.position,site.position)){via=p;best=cost;}
  }
  return {body:blocked,via};
}
