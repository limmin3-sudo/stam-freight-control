import {atlasMeters} from '../../../integration/log/ship-track.mjs';
import {createStarMap} from '../../../starmap.mjs';
import {chartAppearance} from './chart-appearance';
import {placeName} from './mission-trial';
import atlas from '../../../data/locations.json';
import './free-flight-atlas.css';
import {mountFlightDeck} from './desktop-flight-deck.mjs';

const el=id=>document.getElementById(id);
const displayMode=new URLSearchParams(location.search).get('view');
const desktop=displayMode==='deck'&&!!window.chrome?.webview;
const embedded=displayMode==='cockpit'||desktop;
document.body.classList.toggle('embedded',embedded&&!desktop);
const updateDeck=desktop?mountFlightDeck(atlas,browseSystem,(point,lang)=>placeName(point.id,lang==='ko'?0:1)||point.name):null;
const token=new URLSearchParams(location.hash.slice(1)).get('token');
const initial=new URLSearchParams(location.search).get('lang');
let chart,materials,language,target,last,metric=false,follow=true,inspectPort=false;
function browseSystem(system,id){
  inspectPort=true;follow=false;render(last);
  chart?.setSystem(system);
  if(id)chart?.focus(id);else chart?.home();
  updateDeck?.(last,system);
}
function focusPort(id){
  if(!chart||!id)return;
  chart.focus(id);

}
function drawApproach(state,visible,t){
  const canvas=el('approach'),box=canvas.parentElement;
  box.hidden=!visible||!Array.isArray(state?.offset);
  if(box.hidden)return;
  const [x,y,z]=state.offset;
  el('localLabel').textContent=t('정거장 접근도','Station approach');
  const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  g.clearRect(0,0,w,h);
  const projectedY=-y*.65-z*.76;
  const scale=Math.min(106/Math.max(1,Math.abs(x)),43/Math.max(1,Math.abs(projectedY)));
  const dx=x*scale,dy=projectedY*scale,tx=w/2-dx/2,ty=h/2-dy/2;
  g.lineWidth=1;g.strokeStyle='#30423f';
  for(let i=20;i<w;i+=28){g.beginPath();g.moveTo(i,12);g.lineTo(i,h-12);g.stroke();}
  for(let i=16;i<h;i+=23){g.beginPath();g.moveTo(10,i);g.lineTo(w-10,i);g.stroke();}
  g.strokeStyle='#f2ba71';g.lineWidth=2;g.beginPath();g.moveTo(tx,ty);g.lineTo(tx+dx,ty+dy);g.stroke();
  g.fillStyle='#f2ba71';g.save();g.translate(tx,ty);g.rotate(Math.PI/4);g.fillRect(-4,-4,8,8);g.restore();
  g.fillStyle='#8de1cd';g.beginPath();g.arc(tx+dx,ty+dy,5,0,Math.PI*2);g.fill();
  g.font='12px Segoe UI,Malgun Gothic,sans-serif';g.fillText(t('내 함선','My ship'),Math.min(w-50,tx+dx+8),ty+dy-7);
}
let paintedAt=0,shownAt=0;
function drawShip(observation,w,h,t){
  const canvas=el('shipLayer'),dpr=Math.min(devicePixelRatio||1,2);
  const width=Math.round(w*dpr),height=Math.round(h*dpr);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const g=canvas.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  if(!observation)return;
  const {point,trail,fresh}=observation;
  g.strokeStyle=fresh?'#91e5d1':'#a1adaa';g.lineWidth=2;g.beginPath();let joined=false;
  for(const p of trail){if(!p.front){joined=false;continue;}if(joined)g.lineTo(p.x,p.y);else g.moveTo(p.x,p.y);joined=true;}g.stroke();
  if(!point.front)return;
  g.beginPath();g.arc(point.x,point.y,8,0,Math.PI*2);g.stroke();g.fillStyle=g.strokeStyle;
  if(fresh){g.beginPath();g.arc(point.x,point.y,3,0,Math.PI*2);g.fill();}
  if(fresh&&!document.hidden&&paintedAt!==observation.at){paintedAt=observation.at;shownAt=Date.now();if(embedded)window.chrome?.webview?.postMessage('paint:'+paintedAt);}
  g.font='600 14px Segoe UI, Malgun Gothic,sans-serif';g.fillText(fresh?t('내 함선','My ship'):t('마지막 확인 위치','Last known position'),point.x+13,point.y-9);
}
function render(state){
  const lang=state?.lang??initial??'ko', en=lang==='en', koreanNames=lang==='ko';
  const t=(ko,english)=>en?english:ko;
  const ship=state?.ship,shipFresh=!!ship&&state.tracking&&Date.now()-ship.at>=0&&Date.now()-ship.at<=4000;
  const physical=!!ship&&!inspectPort;
  const mission=state?.mission;
  const port=atlas.locations.find(p=>p.id===(state?.currentId??mission?.destinationId));
  const current=state&&Date.now()-state.received<=4000;
  const fresh=current&&state.fresh&&Date.now()-state.at<=4000;
  drawApproach(state,fresh&&state?.active,t);
  document.documentElement.lang=en?'en':'ko';
  el('capture').textContent=t('수동 화면 연결','Connect screen manually');
  el('capture').hidden=!!shipFresh||!token;
  el('capture').href='./?lang='+lang+location.hash;
  el('destination').textContent=t('목적지','Destination');
  el('port').textContent=port?(koreanNames?placeName(port.id,0)||port.name:port.name):'—';
  el('system').textContent=port?.system??'';
  el('distance').textContent=t('정거장까지','Distance to station');
  el('range').textContent=fresh&&state.active&&Number.isFinite(state.range)?state.range.toFixed(1):'—';
  el('next').textContent=t('다음 행동','Next action');
  el('action').textContent=!current?t('네비게이션 연결 대기','Waiting for navigation'):!state.active?t('목적지를 선택하세요','Select a destination'):state.quantum?t('퀀텀 이동을 마쳤습니다','Quantum travel complete'):fresh&&state.range<=20?t('정거장으로 접근','Approach the station'):t('목적지로 이동','Proceed to destination');
  el('itinerary').hidden=!mission;
  if(mission){
    el('port').textContent=state?.stops?.[state.leg]||mission.destination||'—';
    el('system').textContent=port?.system??'';
    const km=port&&shipFresh&&ship.system===port.system?Math.hypot(...ship.xyz.map((v,i)=>v-port.position[i]))/1000:null;
    el('range').textContent=Number.isFinite(km)?km.toLocaleString(en?'en-US':'ko-KR',{maximumFractionDigits:1}):'—';
    el('localLabel').parentElement.hidden=true;
    el('distance').textContent=t('다음 거점까지','Distance to next stop');
    el('action').textContent=mission.cargo.map(c=>(c.action==='pickup'?t('수거','Pick up'):t('배송','Deliver'))+' · '+c.item+(c.scu==null?'':' '+c.scu+' SCU')).join(' / ')||t('다음 거점으로 이동','Proceed to the next stop');
    el('itineraryTitle').textContent=t('남은 방문 순서','Remaining stops');
    const remaining=state?.stops?.length?state.stops.slice(state.leg):mission.route;
    const signature=JSON.stringify(remaining);
    if(el('stops').dataset.route!==signature){
      el('stops').dataset.route=signature;
      el('stops').replaceChildren(...remaining.map(name=>{const li=document.createElement('li');li.textContent=name;return li;}));
    }
  }
  const when=state?.at?new Date(state.at).toLocaleTimeString(en?'en-GB':'ko-KR',{hour12:false}):'';
  el('status').textContent=[state?.demo?t('모의 비행','Simulated flight'):'',fresh?t('좌표 수신','Position received'):when?t('마지막 확인 위치','Last known position'):t('게임 좌표 자동 수신 대기','Waiting for game coordinates'),when].filter(Boolean).join(' · ');
  el('focus').textContent=t('목적지 보기','Focus destination');el('focus').disabled=!port;
  el('overview').textContent=t('성계 전체','System atlas');
  if(ship){const when=new Date(ship.at).toLocaleTimeString(en?'en-GB':'ko-KR',{hour12:false});
    el('status').textContent=[shipFresh?t('내 위치 수신','Receiving position'):t('마지막 확인 위치','Last known position'),ship.system?(koreanNames?({pyro:'파이로',stanton:'스탠턴',nyx:'닉스'})[ship.system]:ship.system.toUpperCase()):t('성계 확인 대기 · 상대 이동','System unconfirmed · relative motion'),when].join(' · ');
  }
  el('follow').textContent=t('내 함선','My ship');el('follow').disabled=!ship;el('follow').setAttribute('aria-pressed',String(physical&&follow));
  if(language!==lang||metric!==physical){
    metric=physical;drawShip(null,el('map').clientWidth,el('map').clientHeight,t);
    chart?.dispose();materials?.dispose();chart=null;target=null;language=lang;
    try{
      materials=chartAppearance(lang,'physical',()=>chart?.invalidate());
      chart=createStarMap(el('map'),null,atlas,()=>{},{...materials,metricPositions:physical,onShipFrame:physical?(o,w,h)=>drawShip(o,w,h,t):undefined});
      el('mapError').hidden=true;
    }catch{el('mapError').hidden=false;el('mapError').textContent=t('3D 지도를 열 수 없습니다.','3D map unavailable.');}
  }
  if(physical)chart?.setShip(ship,shipFresh,follow);
  else if(port&&target!==port.id)focusPort(port.id);
  target=port?.id;
  updateDeck?.(state,chart?.selectedSystem());
}
el('focus').onclick=()=>{inspectPort=true;render(last);focusPort(target);};
el('follow').onclick=()=>{inspectPort=false;follow=true;render(last);};
el('overview').onclick=()=>{follow=false;chart?.home();};
el('map').addEventListener('pointerdown',()=>{follow=false;});
async function poll(){
  let delay=500;
  try{if(token){
    const after=last?.ship?.at??0;
    const res=await fetch('/api/flight-map?after='+after+'&paint='+paintedAt+'&shown='+shownAt,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(2500)});
    if(res.ok){last=await res.json();delay=last?.demo?400:16;}
  }}
  finally{render(last);if(token)setTimeout(()=>void poll().catch(()=>{}),delay);}
}
if(embedded&&window.chrome?.webview){
  const host=window.chrome.webview;
  let palette;
  function cockpitSearch(term){
    const en=(last?.lang??initial)==='en';
    if(!palette){
      palette=document.createElement('dialog');palette.className='cockpit-search';
      palette.innerHTML='<form method="dialog"><label for="cockpit-query"></label><button value="close">×</button></form><input id="cockpit-query" type="search" autocomplete="off"><div class="cockpit-results"></div><button type="button" class="cockpit-ask"></button>';
      document.body.append(palette);
      const input=palette.querySelector('input'),hits=palette.querySelector('.cockpit-results');
      input.oninput=()=>{
        const normalize=v=>(v??'').toLowerCase().replace(/\s+/g,'');
        const query=normalize(input.value),english=last?.lang==='en';hits.replaceChildren();
        if(!query)return;
        for(const point of atlas.locations.filter(p=>[p.name,placeName(p.id,0)].some(s=>normalize(s).includes(query))).slice(0,24)){
          const item=document.createElement('button');item.type='button';item.textContent=(english?point.name:placeName(point.id,0)||point.name)+' · '+point.system;
          item.onclick=()=>{palette.close();browseSystem(point.system,point.id);};hits.append(item);
        }
        if(!hits.childElementCount)hits.textContent=english?'No matching place':'일치하는 장소가 없습니다.';
      };
      input.onkeydown=e=>{if(e.key==='Enter'&&hits.firstElementChild){e.preventDefault();hits.firstElementChild.click();}else if(e.key==='Enter'&&displayMode==='cockpit'){e.preventDefault();palette.querySelector('.cockpit-ask').click();}};
    }
    palette.querySelector('label').textContent=en?'Find a place':'장소 검색';
    palette.querySelector('button').setAttribute('aria-label',en?'Close':'닫기');
    const input=palette.querySelector('input'),ask=palette.querySelector('.cockpit-ask');
    input.maxLength=160;
    input.placeholder=en?'Place, question or route request':'장소, 질문 또는 경로 변경 요청';
    ask.textContent=en?'Ask Navigation / request a route change':'네비게이션에 질문 · 경로 변경 요청';
    ask.hidden=displayMode!=='cockpit';
    ask.onclick=()=>{const text=input.value.trim();if(text){palette.close();host.postMessage('ask:'+text);}};
    if(!palette.open)palette.showModal();
    if(typeof term==='string'){input.value=term;input.dispatchEvent(new Event('input'));}
    input.focus();input.select();
  }
  host.addEventListener('message',event=>{
    const state=event.data;
    if(state.kind==='search'&&displayMode==='cockpit'){cockpitSearch(state.query);return;}
    if(state.kind==='camera'){el(state.value==='overview'?'overview':'follow').click();return;}
    if(state.kind==='state'){
      if(state.manual&&state.ship?.raw){
        const xyz=atlasMeters(state.ship.system,state.ship.raw);
        state.ship={...state.ship,xyz,trail:[xyz],frame:'manual'};
        if(last?.ship?.at!==state.ship.at){inspectPort=false;follow=true;}
      }
      last=state;render(last);
    }
  });
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){e.preventDefault();host.postMessage('escape');}});
  render(null);
  host.postMessage(chart?'ready':'map-unavailable');
}else{render(null);void poll().catch(()=>{});}
