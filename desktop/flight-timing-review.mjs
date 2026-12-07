import {createWriteStream,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

// A local review run consumes a deliberately placed empty marker. Keep only timing events.
export function startTimingReview(directory){
  const arm=join(directory,'armed');
  if(!existsSync(arm))return null;
  const name=new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)+'.ndjson';
  const file=join(directory,name);
  try{renameSync(arm,file);}catch{return null;}
  const stream=createWriteStream(file,{flags:'a'});
  let closed=false,session,arrival;
  stream.on('error',()=>{closed=true;});
  const write=(event,at=Date.now(),extra={})=>{
    if(closed||stream.destroyed)return;
    stream.write(JSON.stringify({event,at,...extra})+'\n');
  };
  const started=Date.now();write('start',started);
  let lastPulse=0;
  return {
    capture(at){write('capture',at);},
    accepted(at,accepted,moved){write('accepted',at,{shown:accepted,moved});},
    paint(surface,at,shown){if(['atlas','monitor','overlay'].includes(surface))write(surface,at,{shown});},
    poll(state){
      if(session!==state.session){session=state.session;arrival=null;write('session');}
      const when=Date.parse(state.arrival);
      if(Number.isFinite(when)&&when>=started&&when<=Date.now()&&when!==arrival){arrival=when;write('arrival',when);}
      if(Date.now()-lastPulse>=5000){lastPulse=Date.now();write('pulse',lastPulse,{watching:state.watching});}
    },
    close(){if(!closed){write('end');closed=true;stream.end();}return new Promise(resolve=>{
      if(stream.closed||stream.destroyed)resolve();else stream.once('close',resolve);
    });}
  };
}
