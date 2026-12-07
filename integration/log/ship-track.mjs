// LIVE 13220821, {pyro,stanton,nyx}system.socpak, star child "rot" (w,x,y,z).
// Convert HUD axes back to the axes used by the static location atlas.
const spin={pyro:[.73592025,-.67706823],stanton:[1,0],nyx:[1,0]};
export function atlasMeters(system,[x,y,z]){
  const [w,k]=spin[system],n=w*w+k*k,c=(w*w-k*k)/n,s=2*w*k/n;
  return [c*x+s*y,-s*x+c*y,z];
}

// A line of travel can identify a direction, not a locked HUD target. Only a single
// catalogued point inside the measured corridor may be named as a candidate.
export function courseDestination(points,system,from,to){
  const d=to.map((v,i)=>v-from[i]),length=Math.hypot(...d);
  if(length<100000)return null;
  const unit=d.map(v=>v/length);
  const found=[];
  for(const p of points){
    if(p.system!==system||!Array.isArray(p.position)||p.position.length!==3)continue;
    const delta=p.position.map((v,i)=>v-to[i]);
    const ahead=delta.reduce((sum,v,i)=>sum+v*unit[i],0);
    if(ahead<=0||Math.hypot(...delta.map((v,i)=>v-ahead*unit[i]))>Math.max(6000,ahead*.00015))continue;
    found.push(p);
  }
  if(found.length===1)return found[0].name;
  // A clinic inside a station shares its direction at interplanetary range.
  const station=found.find(p=>p.type?.startsWith('Manmade')&&found.every(other=>other===p||other.parentId===p.id));
  return station?.name??null;
}
export function createShipTrack(atlas){
  const waypoints=(atlas?.locations??[]).filter(p=>p.id&&p.position&&p.type!=='Outpost_InvalidQT');
  let course=null;
  const anchors=(atlas?.locations??[]).filter(p=>spin[p.system]&&p.id&&p.position&&
    (p.type==='Planet'||p.type==='Moon'||p.type==='JumpPoint'||p.name?.endsWith('Jump Point')||p.name?.endsWith(' Gateway')||p.name==='Gaslight'||p.name==='Port Tressler'));
  let fix=null,frame=null,system=null,trail=[];
  function reset(){fix=frame=system=course=null;trail=[];}
  function observe(sample,build,motion){
    if(!sample||!Array.isArray(sample.xyz)||sample.xyz.length!==3||!sample.xyz.every(Number.isFinite)||!Number.isSafeInteger(sample.at))return;
    if(fix&&sample.at<=fix.at)return;
    if(sample.frame!==frame){reset();frame=sample.frame;}
    const mapped=build==='13220821'?Object.fromEntries(Object.keys(spin).map(s=>[s,atlasMeters(s,sample.xyz)])):{};
    // A unique match to a physical neighbourhood registers this runtime frame.
    // Never seed registration from the route, tracked contract, or quantum target.
    const candidates=new Set();
    for(const p of anchors){
      const xyz=mapped[p.system];
      if(xyz&&Math.hypot(...xyz.map((v,i)=>v-p.position[i]))<=2000000)candidates.add(p.system);
    }
    const next=candidates.size===1?[...candidates][0]:candidates.size>1||!mapped[system]?null:system;
    if(next!==system||fix&&sample.at-fix.at>4000)trail=[];
    const prior=fix;
    system=next;
    fix={at:sample.at,frame,system,xyz:system?mapped[system]:sample.xyz.slice()};
    if((motion?.kind==='start'||motion?.kind==='moving')&&motion.at===fix.at&&system&&prior?.system===system){
      const name=courseDestination(waypoints,system,prior.xyz,fix.xyz);
      course=name?{name,at:fix.at}:null;
    }else if(!['start','moving'].includes(motion?.kind)||!system||system!==prior?.system)course=null;
    trail.push(fix.xyz);if(trail.length>120)trail.shift();
  }
  return {reset,observe,snapshot(){return fix?{...fix,course,trail:trail.slice()}:null;}};
}
