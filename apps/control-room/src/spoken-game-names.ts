import dictionary from '../../../data/stam-korean.json';
import type {Locale} from './navigation';

function lexicon(englishNames:boolean){
  const words=new Map<string,string>();
  for(const [en,ko] of Object.entries({...dictionary.places,...dictionary.goods})){
    const [from,to]=englishNames?[ko,en]:[en,ko];
    if(from&&to&&from!==to)words.set(from.toLowerCase(),to);
  }
  const escaped=[...words.keys()].sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  const particle='(?:으로|에서|까지|부터|이라고|라고|에는|으로는|입니다|이에요|예요|에|의|은|는|이|가|을|를|와|과|로|도|만)?';
  const pattern=new RegExp('(?<![\\p{L}\\d])(?:'+escaped.join('|')+')(?='+particle+'(?![\\p{L}\\d]))','giu');
  return (text:string)=>text.replace(pattern,name=>words.get(name.toLowerCase())??name);
}
const korean=lexicon(false),english=lexicon(true);
export function spokenGameNames(text:string,locale:Locale){
  return (locale==='ko'?korean:english)(text);
}
