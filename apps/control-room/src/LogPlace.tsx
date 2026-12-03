import korean from '../../../data/stam-korean.json';
import type {PlaceObservation} from './use-log-receipts';

export function LogPlace({place,en,gameLanguage=en?'en':'ko'}:{
 place:PlaceObservation|null;
 en:boolean;
 gameLanguage?:'en'|'ko';
}){
 const places:Record<string,string>=korean.places;
 const time=(at:string)=><time dateTime={at}>{new Date(at).toLocaleString(en?'en':'ko-KR')}</time>;
 return <section aria-label={en?'Navigation observations':'위치 기록'}>
  <p>{en?'Live coordinates unavailable':'실시간 좌표 미수신'}</p>
  {place&&<p>{place.kind==='inventory'?(en?'Last inventory request':'마지막 창고 조회'):(en?'Last projected route origin':'마지막 항로 계산 출발지')} · {gameLanguage==='ko'?places[place.name]||place.name:place.name} · {time(place.at)} · Game.log {place.line}
   {place.changedAt&&<> · {en?'Inventory location changed':'이후 창고 위치 변경'} {time(place.changedAt)}</>}</p>}
 </section>;
}
