import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, appendFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {startLogService} from '../integration/log/live-server.mjs';

test('startup retains the boarded pilot’s gateway for a subsequent live arrival',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'stam-jump-'));
  const file=join(dir,'Game.log');
  const row=(time,body)=>`<2026-12-07T${time}Z> ${body}\n`;
  const joinShip='[Notice] <SHUDEvent_OnNotification> Added notification "You joined channel \'RSI Galaxy : pilot\'"';
  const inventory=name=>`[Notice] <RequestLocationInventory> Player[pilot] requested inventory for Location[${name}]`;
  let service;
  async function waitFor(predicate){
    for(let i=0;i<100;i++){
      const t=service.freeFlightTelemetry();
      if(predicate(t))return t;
      await delay(20);
    }
    assert.fail('expected flight telemetry did not arrive');
  }
  try{
    await writeFile(file,row('16:00:00.000','[CIG] build_version[13220821]')+
      row('16:00:01.000',"[Trace] @session: 'test'")+row('16:00:02.000',joinShip)+
      row('16:02:15.000',inventory('RR_JP_StantonPyro')));
    service=await startLogService({file,intervalMs:25,apiOnly:true});
    const baseline=await waitFor(t=>t.watching&&t.cockpitChannel);
    assert.equal(baseline.jump,null);
    await appendFile(file,row('16:06:28.258',inventory('RR_JP_PyroStanton')));
    const {jump}=await waitFor(t=>t.jump);
    assert.equal(jump.from,'stanton');
    assert.equal(jump.to,'pyro');
    assert.equal(jump.at,Date.parse('2026-12-07T16:06:28.258Z'));
  }finally{
    await service?.close();
    await rm(dir,{recursive:true,force:true});
  }
});

