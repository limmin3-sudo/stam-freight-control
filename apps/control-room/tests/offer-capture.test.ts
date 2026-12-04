import test from 'node:test';
import assert from 'node:assert/strict';
import {offerHeading,offerObjectives,offerRoute} from '../src/offer-text.ts';
import {offerGlyphs,sameOfferGlyphs} from '../src/offer-view.ts';
import {screenObjectives} from '../../../screen-objectives.mjs';

test('reads LIVE item/destination rows and Korean delivery wording, keeping each quota on its own stop',()=>{
 const manifest='Hydrogen\nOrison: 0/15 SCU\nCollect Hydrogen from Lorville.\nHydrogen\nGaslight: 0/25 SCU\nCollect Hydrogen from Lorville.';
 assert.deepEqual(screenObjectives(offerObjectives(manifest)).map(g=>[g.item,g.destination,g.pickups,g.total]),
  [['Hydrogen','Orison',['Lorville'],15],['Hydrogen','Gaslight',['Lorville'],25]]);
 for(const objective of ['수소\n가스라이트: 0/13 SCU (운반 화물 물품)','0/13 SCU의 수소를 가스라이트에 전달하세요.']){
  assert.deepEqual(screenObjectives(offerObjectives(objective)).map(g=>[g.item,g.destination,g.total]),[['수소','가스라이트',13]]);
 }
});
test('only an explicit requested SCU quantity is accepted without a progress counter',()=>{
 for(const objective of ['Deliver 17 SCU of Hydrogen to Gaslight.','납품: 17 SCU · 화물: Hydrogen · 목적지: Gaslight.'])
  assert.deepEqual(screenObjectives(offerObjectives(objective)),[{item:'Hydrogen',destination:'Gaslight',total:17,done:0,pickups:[]}]);
 for(const objective of ['There is a load of cargo (32 SCU or smaller) that needs to be delivered to Gaslight.',
  'Deliver 0/17 Hydrogen to Gaslight.', 'PICK UP LOCATIONS (ANY ORDER)\n- Freight elevator at Orison',
  'PRIMARY OBJECTIVES\nGaslight: 0/17 SCU'])
  assert.deepEqual(screenObjectives(offerObjectives(objective)),[]);
});
test('a generic offer title is allowed only in a clean dedicated title region',()=>{
 assert.equal(offerHeading('Supply run'),'Supply run');
 assert.equal(offerHeading('직송 · 수습생 등급\n소량 운송 화물'),'직송 · 수습생 등급 소량 운송 화물');
 for(const mixed of ['Reward 1000 aUEC','Supply run\nContract Availability','주요 목표','보상: 1000',''])
  assert.equal(offerHeading(mixed),'');
});
test('both instantiated direct-route endpoints must match, even when the narrative contains an SCU crate limit',()=>{
 const ids:Record<string,string>={Lorville:'P',Gaslight:'D',로어빌:'P',가스라이트:'D'};
 const resolve=(place:string)=>ids[place]||'';
 const route={from:'P',to:'D'};
 for(const description of [
  'Need a pilot for a straightforward haul going from the freight elevator at Lorville to Gaslight. Containers up to 32 SCU in size.',
  '간단한 운송을 맡을 조종사를 구합니다. 로어빌의 화물 엘리베이터에서 가스라이트로 옮기는 일입니다. 최대 32 SCU 크기의 컨테이너입니다.',
  'Your ship needs to fit 32 SCU cargo containers.\n\nPICK UP\nFreight elevator at Lorville.\n\nDROP OFF\nFreight elevator at Gaslight.',
  '수거하기\n화물 엘리베이터 위치: 로어빌.\n\n하역 장소\n화물 엘리베이터 위치: 가스라이트.',
  'Need a contractor for a simple cargo haul going from a freight elevator at Lorville to a freight elevator at Gaslight.',
  '안녕하세요,\n\n로어빌의 화물 엘리베이터에서 가스라이트의 화물 엘리베이터로 간단한 화물 운송을 위한 계약자가 필요합니다.'
 ])assert.deepEqual(offerRoute(description,resolve),route,description);
 const en='Pick up Hydrogen from a freight elevator at Lorville and deliver it to a freight elevator at Gaslight.';
 assert.deepEqual(offerRoute(en.replace(' at Lorville',' at\nLorville'),resolve),{...route,item:'Hydrogen'});
 assert.deepEqual(offerRoute('수거할 화물: 수소. 수거 장소: 로어빌의 화물 승강기. 배송 장소: 가스라이트의 화물 승강기.',resolve),{...route,item:'수소'});
 for(const unproven of [en.replace('Lorville','Unknown'),en+' '+en,
  'PICK UP LOCATIONS (ANY ORDER)\n- Freight elevator at Lorville\n- Freight elevator at Gaslight',
  'PICK UP\nFreight elevator at Lorville.',
  '- Pick up cargo from a freight elevator at Lorville and deliver it to a freight elevator at Gaslight.'])
  assert.equal(offerRoute(unproven,resolve),undefined);
});
test('moving scenery behind translucent text leaves its glyphs stable while a changed digit is detected',()=>{
 const patterns=['###/#.#/#.#/#.#/###','.#./##./.#./.#./###','###/..#/###/#../###'];
 function sample(digit:number,phase:number){
  const width=90,height=40,pixels=new Uint8ClampedArray(4*width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const idx=(y*width+x)*4;
   // A colored band moves behind every line of the panel.
   const bg=(x+y+phase)%19>8?70:32;
   pixels[idx]=bg+12;pixels[idx+1]=bg+24;pixels[idx+2]=bg;
   const col=Math.floor((x-15)/2),row=Math.floor((y-12)/2);
   if(patterns[digit]!.split('/')[row]?.[col]==='#')
    pixels[idx]=pixels[idx+1]=pixels[idx+2]=220;
  }
  return offerGlyphs(pixels,width,height);
 }
 for(let digit=0;digit<patterns.length;digit++){
  assert.equal(sameOfferGlyphs(sample(digit,0),sample(digit,9)),true);
  for(let changed=0;changed<patterns.length;changed++)if(changed!==digit)
   assert.equal(sameOfferGlyphs(sample(digit,0),sample(changed,9)),false);
 }
});
