import {chartTerm} from './chart-terms';
import {createCelestialMaterials} from './celestial-materials';
import {placeName} from './mission-trial';
import type {Locale} from './navigation';
import type {Point} from './flight-types';

// A presentation layer for the original star map. Coordinates and camera stay in starmap.mjs.
export function chartAppearance(locale:Locale,look:'physical'|'hologram'='physical',onTextureLoad?:()=>void){
 const celestial=createCelestialMaterials({hologram:look==='hologram',onTextureLoad});
 const en=locale==='en';
 return {
  compact:true,fontWeight:500,fontFamily:'BarlowAirReview, SUIT, sans-serif',gameEn:locale!=='ko',
  text:(ko:string,english:string)=>en?english:ko,
  translate:(value:string)=>chartTerm(value,en),
  name:(p:Point)=>placeName(p.id,locale==='ko'?0:1),
  systemName:(id:string)=>locale==='ko'?({stanton:'스탠턴',pyro:'파이로',nyx:'닉스'}[id]||id):id.toUpperCase(),
  ...celestial,
 };
}
