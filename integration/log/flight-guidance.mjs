import {isStationDestination,validStationFrames} from './atc-stations.mjs';
// Only this HUD frame/atlas correspondence has been measured at a named station.
const gaslight='beaadc7f-9f3c-4a2d-8dd6-f56d57de1c60';
const pyro5l2='4e0a8e98-61b9-4fd3-8552-f43cad1c38c9';
export function gaslightOrigin(atlas){
  const point=id=>atlas.locations.find(p=>p.system==='pyro'&&p.id===id)?.position;
  const station=point(gaslight),parent=point(pyro5l2);
  return atlas.units==='meters'&&station&&parent?station.map((v,i)=>v-parent[i]):null;
}
const triple=a=>Array.isArray(a)&&a.length===3&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<1e15);
// Infer transitions from consecutive samples in one solar frame. A single OCR
// spike typically jumps out and back, so require two aligned fast segments.
export function quantumMotion(){
  let previous, direction, slow=0, armed=false, moving=false, event=null;
  function reset(){previous=direction=event=null;slow=0;armed=moving=false;}
  function observe(fix){
    if(previous&&fix.at<=previous.at)return;
    if(!previous||previous.frame!==fix.frame||fix.at-previous.at>2500){
      reset();previous=fix;return;
    }
    const seconds=(fix.at-previous.at)/1000;
    const delta=fix.xyz.map((v,i)=>v-previous.xyz[i]);
    previous=fix;
    const length=Math.hypot(...delta),speed=length/seconds;
    if(speed>=100000){
      const unit=delta.map(v=>v/length);
      if(!moving&&direction&&unit.reduce((dot,v,i)=>dot+v*direction[i],0)>.9){
        moving=true;
        event={kind:armed?'start':'moving',at:fix.at};
        armed=false;
      }
      direction=unit;slow=0;
    }else{
      direction=null;slow=speed<=5000?slow+1:0;
      if(slow>=3){
        if(moving)event={kind:'end',at:fix.at};
        moving=false;armed=true;
      }
    }
  }
  return {observe,reset,latest:()=>event};
}
export function positionSample(fix,now,previous){
  if(!/^SolarSystem_\d{1,20}$/.test(fix?.frame)||!triple(fix.xyz)||!Number.isSafeInteger(fix.at)||fix.at>now||now-fix.at>10000)return null;
  if(fix.stationFrames!==undefined&&!validStationFrames(fix.stationFrames))return null;
  if(fix.local&&(!/^Zone_\d{1,9}$/.test(fix.local.frame)||!triple(fix.local.xyz))||fix.p5l2&&!triple(fix.p5l2))return null;
  if(previous&&(fix.at<previous.at||fix.at===previous.at&&(previous.frame!==fix.frame||fix.xyz.some((v,i)=>v!==previous.xyz[i]))))return null;
  return {...(previous?.at===fix.at?previous:{}),at:fix.at,frame:fix.frame,xyz:fix.xyz,
    ...(fix.local?{local:{frame:fix.local.frame,xyz:fix.local.xyz}}:{}),...(fix.p5l2?{p5l2:fix.p5l2}:{}),...(fix.stationFrames?{stationFrames:fix.stationFrames}:{}),
    ...(['Gaslight','Lorville'].includes(fix.place)?{place:fix.place}:{})};
}
export function flightGuidance(){
  let context='',armedAt=0,seenArrival=null,notice=null,runKey='',approached=new Set();
  return (display,scope,fix,station,now=Date.now(),atlasRange=null)=>{
    const nav=display?.navigation,arrival=scope?.target?.arrivalAt;
    const active=display?.mode==='flight'&&nav?.startedAt&&!nav.finished&&nav.destinationId&&nav.visitNumber&&scope;
    const run=active?JSON.stringify([scope.generation,scope.sessionAt,nav.startedAt]):'';
    if(run&&run!==runKey){runKey=run;approached.clear();}
    const visit=active?JSON.stringify([run,nav.targetVisit??nav.visitNumber,nav.destinationId]):'';
    if(visit!==context){context=visit;armedAt=now;notice=null;seenArrival=arrival;}
    if(!active)return display;
    const at=Date.parse(arrival),ended=scope.target?.phase==='arrived'&&arrival!==seenArrival&&at>=armedAt&&now>=at&&now-at<=10000;
    if(arrival)seenArrival=arrival;
    const fresh=fix&&fix.at>=armedAt&&now>=fix.at&&now-fix.at<=4000;
    const range=fresh&&station&&scope.build==='13220821'&&nav.destinationId==='pyro:'+gaslight&&fix.frame==='SolarSystem_926508131115'&&fix.p5l2?
      Math.hypot(...station.map((v,i)=>v-fix.p5l2[i]))/1000:fresh&&Number.isFinite(atlasRange)?atlasRange:null;
    const near=range!==null&&range<=20&&!approached.has(visit);
    if(near)approached.add(visit);
    if(ended||near){
      const combine=ended&&near||near&&notice?.kind==='quantum'&&now-notice.at<=4000||ended&&notice?.kind==='approach'&&now-notice.at<=4000;
      notice={kind:combine?'quantum-approach':ended?'quantum':'approach',at:now,id:visit+'|'+now,stationDestination:isStationDestination(nav.destinationId)};
    }
    return notice&&now-notice.at<10000?{...display,flightNotice:notice}:display;
  };
}
