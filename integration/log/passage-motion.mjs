// Body-relative samples remove the apparent movement of a parked ship on a rotating body.
export function passageMotion(points,links){
  let priorGate,priorFix,stillAt,mode,event,inventory,lastJump;
  const gates=[];
  for(const {from,to} of links)for(const [entry,exit] of [[from,to],[to,from]]){
    const point=points.get(entry);
    if(point&&points.has(exit))gates.push({entry,exit,point});
  }
  function reset(){priorGate=priorFix=stillAt=mode=event=inventory=lastJump=null;}
  reset();
  function confirmJump(from,to,at,seconds){
    if(lastJump?.from===from&&lastJump.to===to&&Math.abs(at-lastJump.at)<600000)return;
    event=lastJump={kind:'jump',from,to,at,seconds};
    priorFix=mode=stillAt=null;
  }
  // A local inventory change at opposite ends confirms passage even during a HUD capture gap.
  function observeLog(line,channel){
    if(!channel){inventory=null;return;}
    const match=/^<([^>]+)> \[Notice\] <RequestLocationInventory> Player\[([^\]]+)\] requested inventory for Location\[([^\]]+)\]/.exec(line);
    if(!match)return;
    const at=Date.parse(match[1]);
    if(!Number.isFinite(at))return;
    const gate=/^RR_JP_(Pyro|Stanton|Nyx)(Pyro|Stanton|Nyx)$/i.exec(match[3]);
    const previous=inventory;
    inventory=gate?{system:gate[1].toLowerCase(),other:gate[2].toLowerCase(),player:match[2],channel,at}:null;
    if(previous&&inventory&&previous.player===inventory.player&&previous.channel===channel&&
       previous.system===inventory.other&&previous.other===inventory.system&&previous.system!==inventory.system&&
       at>previous.at&&at-previous.at<=600000)
      confirmJump(previous.system,inventory.system,at,0);
  }
  function observe(ship,fix,quantum){
    if(!ship?.system||!fix)return;
    const gate=gates.find(g=>g.point.system===ship.system&&Math.hypot(...g.point.position.map((v,i)=>v-ship.xyz[i]))<=50000);
    if(gate){
      if(priorGate?.exit===gate.entry&&fix.at>priorGate.at&&fix.at-priorGate.at<=600000){
        confirmJump(priorGate.system,ship.system,fix.at,(fix.at-priorGate.at)/1000);
        priorFix=mode=stillAt=null;
      }
      priorGate={...gate,system:ship.system,at:fix.at};
    }else if(priorGate?.system===ship.system||fix.at-priorGate?.at>600000)priorGate=null;
    const frame=fix.stationFrames?.find(s=>/^pyro[1-6]$|^stanton[1-4]$|^p\d_l\d$/.test(s.frame))??fix.local;
    if(quantum?.kind==='start'||quantum?.kind==='moving'){priorFix=mode=stillAt=null;return;}
    if(!frame)return;
    const sample={system:ship.system,at:fix.at,...frame};
    if(priorFix?.at===fix.at)return;
    const prev=priorFix;priorFix=sample;
    const dt=fix.at-prev?.at;
    if(!prev||dt<=0||dt>4000||prev.system!==sample.system||prev.frame!==sample.frame){stillAt=mode=null;return;}
    const speed=Math.hypot(...sample.xyz.map((v,i)=>v-prev.xyz[i]))*1000/dt;
    if(speed>=4&&speed<=3000){
      if(mode!=='flight')event={kind:'flight',from:null,to:ship.system,at:fix.at,seconds:0};
      mode='flight';stillAt=null;
    }else if(speed<1){
      stillAt??=prev.at;
      if(mode!=='stop'&&fix.at-stillAt>=120000){
        event={kind:'stop',from:null,to:ship.system,at:fix.at,seconds:(fix.at-stillAt)/1000};mode='stop';
      }
    }else stillAt=null;
  }
  return {reset,observe,observeLog,jump:()=>lastJump,latest:()=>event};
}
