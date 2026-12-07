import assert from 'node:assert/strict';
import test from 'node:test';
import {readCoordinates,stripHeight,stripTop,width} from '../desktop/hud-coordinates.mjs';
import {glyphMasks} from '../desktop/hud-font.mjs';

function hud(solar,root,offset=0,body=''){
  const image=Buffer.alloc(stripHeight*width);
  for(const [text,y] of [['SolarSystem 123456789 Pos: '+solar,1],['Root Pos: '+root,14],...(body?[[body,-12]]:[])]){
    for(let i=0;i<text.length;i++){
      const left=Math.floor(714-7.5*(text.length-i));
      const mask=Buffer.from(glyphMasks[text[i]][0],'base64');
      mask.forEach((row,j)=>{for(let k=0;k<7;k++)if(row&(1<<k))image[(offset+y+j)*width+left+k]=255;});
    }
  }
  return image;
}
test('both printed rows must agree on signed coordinates and distance units',()=>{
  const s='-42.8750km 0.00m 14879.1250km';
  assert.deepEqual(readCoordinates(hud(s,s),stripTop),{frame:'SolarSystem_123456789',xyz:[-42875,0,14879125]});
  assert.deepEqual(readCoordinates(hud(s,s,13),stripTop),readCoordinates(hud(s,s),stripTop));
  assert.deepEqual(readCoordinates(hud(s,s,26),stripTop),readCoordinates(hud(s,s),stripTop));
  assert.deepEqual(readCoordinates(hud(s,s,26).subarray(26*width),44),readCoordinates(hud(s,s),stripTop));
  for(const other of [s.replace('-',''),s.replace('14879','14897'),s.replace('0.00m','1.00m')])
    assert.equal(readCoordinates(hud(s,other),stripTop),null);
});
test('Crusader coordinates near Seraphim reach the station locator with frequent solar samples',async()=>{
  const {nearbyStation}=await import('../integration/log/atc-stations.mjs');
  const solar='-18952123.0000km -2665456.0000km 5565.8832km';
  for(const km of [23,19.9,7.1,6.9]){
    const local=(5876.098202+km).toFixed(4)+'km -1384.2067km 5565.8832km';
    const fix=readCoordinates(hud(solar,solar,13,'Zone: stanton2 Pos: '+local),stripTop);
    const station=nearbyStation(fix,'13220821');
    assert.equal(station?.name,'Seraphim Station');
    assert.ok(Math.abs(station.km-km)<.001);
  }
});
test('blank, truncated and damaged rows do not produce a fix',()=>{
  const s='0.0000km 8.00m -3.00m',frame=hud(s,s);
  assert.equal(readCoordinates(frame.subarray(0,-1),stripTop),null);
  frame.fill(0,14*width);
  assert.equal(readCoordinates(frame,stripTop),null);
  assert.equal(readCoordinates(Buffer.alloc(96*width)),null);
});
