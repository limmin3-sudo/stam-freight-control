// Child positions are in metres in the named object's coordinate frame in LIVE Data.p4k.
import atlas from '../../data/log-location-index.json' with {type:'json'};
import catalog from '../../data/atc-stations.json' with {type:'json'};
const normalize = name => name.trim().toLowerCase().replace(/[ -]+/g,'_').replace(/_\d{8,}$/,'');
const destinations=new Set(catalog.stations.map(s=>s.system+':'+s.id));
export const isStationDestination=id=>destinations.has(id);
// Extracted from the LIVE system container, including the parent rotation.
export function fixedStationLocator(){
  const points=catalog.stations.filter(s=>s.systemMeters).map(station=>({station,position:station.systemMeters}));
  return (ship,build)=>{
    if(build!==catalog.build||!ship?.system||!Array.isArray(ship.xyz)||ship.xyz.length!==3||!ship.xyz.every(Number.isFinite))return null;
    const matches=[];
    for(const {station,position} of points){
      if(station.system!==ship.system)continue;
      const offset=ship.xyz.map((v,i)=>(v-position[i])/1000),km=Math.hypot(...offset);
      if(km<=25)matches.push({id:station.id,name:station.name,ko:station.ko,at:ship.at,km,offset,frame:ship.frame});
    }
    return matches.length===1?matches[0]:null;
  };
}
const frames = new Map();
for(const station of catalog.stations){
  for(const [names,origin] of [[station.parent,station.meters],[station.self,[0,0,0]]]){
    for(const name of names){
      if(!frames.has(name))frames.set(name,[]);
      frames.get(name).push({station,origin});
    }
  }
}
// Body-fixed orbital marker radii in metres, from starmap.space/api/v4/oc/index.php.
// The axes follow the OM coordinates in Project Jericho's DB_GameData.json.
const orbitalRadii = new Map(Object.entries({
  stanton1:1436800,stanton1a:502850,stanton1b:403150,stanton1c:497600,stanton1d:475280,
  stanton2:10673170,stanton2a:383350,stanton2b:432850,stanton2c:458310,
  stanton3:1151452,stanton3a:331030,stanton3b:415880,
  stanton4:1439593,stanton4a:355070,stanton4b:492490,stanton4c:316880,
  pyro1:603545,pyro2:770140,pyro3:606657,pyro4:475842,pyro5:11161074,
  pyro5a:568855,pyro5b:530162,pyro5c:625184,pyro5d:570368,pyro5e:671385,pyro5f:653227,
  pyro6:424366,delamar:118890,nyx1:1439593,nyx2:400000,nyx3:400000
}));
// Match a body by its real centre before using the independent planet-relative position readout.
const stantonCentres=['Hurston','Crusader','ArcCorp','microTech'].map((name,i)=>({
  frame:'stanton'+(i+1),centre:atlas.locations.find(p=>p.system==='stanton'&&p.name===name&&p.type==='Planet')?.position
})).filter(p=>p.centre);
export function nearStantonBody(xyz){
  for(const {frame,centre} of stantonCentres){
    const local=xyz.map((v,i)=>v-centre[i]);
    const horizontal=Math.hypot(local[0],local[1]);
    const near=(frames.get(frame)??[]).some(({origin})=>Math.hypot(horizontal-Math.hypot(origin[0],origin[1]),local[2]-origin[2])<=25500);
    if(near)return {frame,z:local[2],horizontal};
  }
  return null;
}
export function planetStationRows(text,body){
  if(!body)return [];
  const m=/\bPlanet:\s*(stanton[1-4])\s*\(load complete\)\s*\r?\n[^\n]*?CamPos Planet Zone:\s*(-?\d{1,12}(?:\.\d{1,8})?)\s+(-?\d{1,12}(?:\.\d{1,8})?)\s+(-?\d{1,12}(?:\.\d{1,8})?)\s*(?=\r?\n|$)/i.exec(text);
  if(!m||m[1].toLowerCase()!==body.frame)return [];
  const xyz=m.slice(2).map(Number);
  if(Math.abs(xyz[2]-body.z)>150||Math.abs(Math.hypot(xyz[0],xyz[1])-body.horizontal)>150)return [];
  return [{frame:body.frame,xyz}];
}
const knownFrame = frame => frames.has(frame) || orbitalRadii.has(frame);
export function orbitalMarker(rows){
  if(!validStationFrames(rows))return null;
  const bodies=rows.filter(r=>orbitalRadii.has(r.frame));
  if(bodies.length!==1 || rows.some(r=>!orbitalRadii.has(r.frame)))return null;
  const {frame,xyz}=bodies[0], radius=orbitalRadii.get(frame);
  const markers=[[0,0,radius],[0,0,-radius],[0,radius,0],[0,-radius,0],[radius,0,0],[-radius,0,0]];
  const index=markers.findIndex(origin=>Math.hypot(...xyz.map((v,i)=>v-origin[i]))<=5000);
  return index<0?null:{frame,name:'OM-'+(index+1),xyz};
}
export function orbitalArrivalTrack(){
  let previous=null,confirmed=null,lastBody=null,jumpAt=0;
  return {
    reset(){previous=confirmed=lastBody=null;jumpAt=0;},
    observe(rows,at){
      if(lastBody&&at<=lastBody.at)return;
      const bodies=validStationFrames(rows)?rows.filter(r=>orbitalRadii.has(r.frame)):[];
      const body=bodies.length===1?bodies[0]:null;
      if(body&&lastBody?.frame===body.frame){
        const dt=(at-lastBody.at)/1000;
        const distance=Math.hypot(...body.xyz.map((v,i)=>v-lastBody.xyz[i]));
        if(dt>0&&dt<=4&&distance>80000&&distance/dt>=100000)jumpAt=at;
      }else jumpAt=0;
      lastBody=body?{...body,at}:null;
      const fix=orbitalMarker(rows);
      if(!fix){previous=confirmed=null;return;}
      const dt=previous?(at-previous.at)/1000:0;
      confirmed=dt>=.25 && dt<=5 && previous.fix.name===fix.name && previous.fix.frame===fix.frame &&
        Math.hypot(...fix.xyz.map((v,i)=>v-previous.fix.xyz[i]))<=250*dt ?
        {at,frame:fix.frame,name:fix.name,jumpAt:at-jumpAt<=6000?jumpAt:0}:null;
      previous={at,fix};
    },
    latest(now){return confirmed && now>=confirmed.at && now-confirmed.at<=4000?confirmed:null;}
  };
}
const component='(-?\\d{1,12}(?:\\.\\d{1,6})?)\\s*(km|m)';
const row=new RegExp('\\bZone:\\s*([a-z0-9_ -]{1,80}?)\\s+Pos:\\s*'+[component,component,component].join('\\s+')+'\\s*$','i');
// Only classify the request when two fresh HUD captures describe the same context.
export function hangarPose(text){
  for(const line of text.split(/\r?\n/)){
    const match=row.exec(line.trim());
    const frame=match?.[1].trim().toLowerCase().replace(/[ -]+/g,'_');
    if(frame&&/^hangar_[a-z0-9_]+_\d{8,20}$/.test(frame)){
      return {frame,xyz:[2,4,6].map(i=>Number(match[i])*(match[i+1].toLowerCase()==='km'?1000:1))};
    }
  }
  return null;
}
export function hangarRequestContext(){
  const observations=[];
  return {
    clear(){observations.length=0;},
    observe(at,pose,station,contact){
      const previous=observations.at(-1);
      if(previous&&at===previous.at){
        previous.pose??=pose;previous.station??=station;previous.contact??=contact;return;
      }
      if(previous&&at<previous.at)return;
      observations.push({at,pose,station,contact});
      if(observations.length>8)observations.shift();
    },
    direction(at){
      const prior=observations.filter(sample=>sample.at<=at);
      if(prior.length<2)return 'unknown';
      // A missing OCR row carries no direction. Bridge one missed capture, but
      // never bridge a positive observation of a different frame or an outside approach.
      const relevant=prior.filter(s=>s.pose||s.station?.km>=3);
      if(relevant.length<2)return 'unknown';
      const previous=relevant[relevant.length-2],latest=relevant[relevant.length-1];
      if(at-latest.at>4500)return 'unknown';
      const dt=(latest.at-previous.at)/1000;
      if(dt<.3||dt>5)return 'unknown';
      if(latest.pose||previous.pose){
        if(latest.contact==='air'||previous.contact==='air')return 'unknown';
        if(latest.pose&&previous.pose?.frame===latest.pose.frame&&Math.hypot(...latest.pose.xyz.map((v,i)=>v-previous.pose.xyz[i]))<=1)return 'departure';
        return 'unknown';
      }
      const a=previous.station,b=latest.station;
      if(!a||!b||a.id!==b.id||b.km<3||b.km>10)return 'unknown';
      const speed=(a.km-b.km)/dt;
      return speed>=.012&&speed<2?'landing':'unknown';
    }
  };
}
export function stationRows(text,corroborating=[]){
  const found=[];
  for(const line of text.split(/\r?\n/)){
    const m=row.exec(line.trim().replace(/(\d)\s*\.\s*(\d)/g,'$1.$2'));
    if(!m)continue;
    let frame=normalize(m[1]);
    // The LIVE raster renders the descender in "pyro" as v or Dv on some backdrops.
    frame=frame.replace(/^pd?vro(?=[1-6b](?:_|$))/,'pyro');
    if(frame==='pyrob'&&corroborating.some(r=>r.frame==='pyro6'))frame='pyro6';
    if(knownFrame(frame))found.push({frame,xyz:[2,4,6].map(i=>Number(m[i])*(m[i+1].toLowerCase()==='km'?1000:1))});
  }
  return found;
}
export function matchingFrames(a,b){
  return a.filter(x=>a.filter(y=>y.frame===x.frame).length===1&&b.filter(y=>y.frame===x.frame).length===1&&
    b.some(y=>y.frame===x.frame&&x.xyz.every((v,i)=>Math.abs(v-y.xyz[i])<=1.5))).slice(0,5);
}
export function validStationFrames(rows){
  return Array.isArray(rows)&&rows.length<=5&&rows.every(r=>r&&knownFrame(r.frame)&&Array.isArray(r.xyz)&&
    r.xyz.length===3&&r.xyz.every(v=>Number.isFinite(v)&&Math.abs(v)<1e15))&&new Set(rows.map(r=>r.frame)).size===rows.length;
}
const ruin=catalog.stations.find(s=>s.name==='Ruin Station');
export function terminusPosition(rows,at,build){
  if(build!==catalog.build||!ruin||!validStationFrames(rows))return null;
  const distances=rows.filter(r=>ruin.self.includes(r.frame)||ruin.parent.includes(r.frame)).map(row=>{
    const origin=ruin.self.includes(row.frame)?[0,0,0]:ruin.meters;
    return Math.hypot(...row.xyz.map((v,i)=>v-origin[i]))/1000;
  });
  if(!distances.length||Math.max(...distances)-Math.min(...distances)>.2)return null;
  return {at,stationKm:distances[0]};
}
export function nearbyStation(fix,build){
  if(!fix||build!==catalog.build)return null;
  const rows=fix.stationFrames??(fix.frame==='SolarSystem_926508131115'&&fix.p5l2?[{frame:'p5_l2',xyz:fix.p5l2}]:[]);
  if(!validStationFrames(rows)||!rows.length)return null;
  let ids=null;
  for(const row of rows){
    const candidates=new Map();
    for(const {station,origin} of frames.get(row.frame)??[]){
      const km=Math.hypot(...origin.map((v,i)=>v-row.xyz[i]))/1000;
      if(km<=25)candidates.set(station.id,{id:station.id,name:station.name,ko:station.ko,km,at:fix.at,
        frame:row.frame,offset:row.xyz.map((v,i)=>(v-origin[i])/1000)});
    }
    if(!ids)ids=candidates;
    else for(const [id,prior] of ids){
      const next=candidates.get(id);
      if(!next||Math.abs(next.km-prior.km)>.2)ids.delete(id);
    }
  }
  return ids?.size===1?ids.values().next().value:null;
}

