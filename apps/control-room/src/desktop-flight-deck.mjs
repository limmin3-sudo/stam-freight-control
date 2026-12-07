import './desktop-flight-deck.css';
import {daylight,approachAdvice} from './approach-advice.mjs';

const pairs = {
  flightNotice:['구간 안내','Leg guidance'], title:['네비게이션','Navigation'], overlay:['게임 오버레이','Game overlay'],
  search:['장소 검색','Find a place'],clip:['/showlocation 좌표 사용','Use /showlocation coordinates'],close:['닫기','Close'],plan:['비행 계획','Flight plan'], destination:['목적지','Destination'], choose:['목적지 선택','Choose destination'],
  ruin:['루인 스테이션','Ruin Station'],via:['터미너스 경유','via Terminus'],history:['최근 이동','Recent passages'],gas:['가스라이트','Gaslight'], port:['포트 트레슬러','Port Tressler'], start:['안내 시작','Start guidance'],
  stop:['안내 종료','End guidance'], demo:['모의 비행','Simulate flight'], tools:['운항 설정','Flight controls'],
  autoHud:['게임 좌표 자동 표시','Show game coordinates'], landing:['격납고 자동 호출','Automatic hangar request'],
  voice:['음성 안내','Voice guidance'], together:['게임 음성과 함께','Alongside ship voice'], all:['모든 운항 안내','All flight cues'],
  mute:['음성 끄기','Mute guidance'], jokes:['아재개그','Dad jokes'], read:['계약 읽기','Read contracts'],
  summary:['운항 요약','Flight summary'], atlas:['항성도','Star chart'], follow:['함선 추적','Follow ship'],
  overview:['성계 전체','System view'], telemetry:['위치 수신','Position feed'], standby:['수신 대기','Standby'],
  live:['수신 중','Receiving'], stale:['마지막 수신','Last received'], free:['자유 비행','Free flight'],
  route:['미션 운항','Mission flight'], next:['다음 작업','Next task'], range:['남은 거리','Distance'],
  target:['게임 선택 표적','Game target'], remain:['남은 경유지','Remaining stops'], log:['게임 로그','Game log'], linked:['연결됨','Connected'],
  craft:['탑승 함선','Current ship'], offline:['연결 대기','Waiting for game'], preview:['모의 비행 중','Simulation'],
  explore:['성계 탐색','Explore system'], collapse:['닫기','Close'], inFlight:['안내 중','Guidance active']
};
const id = name => document.getElementById(name);

export function mountFlightDeck(atlas,browse,bodyName){
  document.body.classList.add('flight-deck');
  const main=document.querySelector('main');
  const article=main.querySelector('article');
  main.insertAdjacentHTML('afterbegin', `

    <dialog id="deck-palette"><form method="dialog"><b data-ui="search"></b><button data-ui="close"></button></form>
      <input type="search" id="deck-query" autocomplete="off"><div id="deck-hits"></div><p id="deck-advice" aria-live="polite"></p>
      <button id="deck-clip" data-ui="clip"></button><p id="deck-clip-result" role="status"></p>
    </dialog>
    <div class="deck-work"><div class="chart-module"><div class="chart-head"><div><span class="crosshair" aria-hidden="true">⌖</span><b data-ui="atlas"></b></div>
      <div class="deck-actions"><button id="deck-search" type="button" data-ui="search"></button><button class="overlay-switch" data-cmd="overlay"><i aria-hidden="true"></i><span data-ui="overlay"></span></button></div><select id="deck-system" aria-label="항성계"></select></div><div class="chart-surface"></div>
      <div class="chart-foot"><span id="deck-feed"></span><div><button id="deck-follow" data-ui="follow"></button><button id="deck-home" data-ui="overview"></button></div></div></div>
      <div class="plan-module"><div class="plan-head"><span class="plan-icon" aria-hidden="true">⌁</span><h2 data-ui="plan"></h2></div>
      <div class="plan-body"><label data-ui="destination" for="deck-port"></label>
      <select id="deck-port"><option value="" data-ui="choose"></option><option value="ruin" data-ui="ruin"></option><option value="gas" data-ui="gas"></option><option value="port" data-ui="port"></option></select>
      <button type="button" id="deck-add-stop"></button><ol id="deck-draft"></ol>
      <strong id="deck-dest" hidden></strong><small id="deck-region"></small>
      <div id="deck-current" hidden><span id="deck-current-label"></span><b id="deck-current-value"></b></div>
      <ol id="deck-route" hidden></ol>
      <button id="deck-start" class="deck-primary"></button><button id="deck-demo" class="deck-link" data-ui="demo"></button></div>
      <div class="deck-links"><button data-cmd="reader" data-ui="read"></button><button data-cmd="summary" data-ui="summary"></button></div>
      <label class="deck-hangar-switch">
        <span data-ui="landing"></span><input id="deck-atc" type="checkbox" role="switch" disabled>
        <span aria-hidden="true" id="deck-atc-state"></span>
      </label>
      <details class="deck-tools"><summary data-ui="tools"></summary><div>
        <label><input type="checkbox" id="deck-hud"><span data-ui="autoHud"></span></label>
        <label><input type="checkbox" id="deck-jokes"><span data-ui="jokes"></span></label>
        <label for="deck-voice" data-ui="voice"></label><select id="deck-voice"><option value="alongside" data-ui="together"></option><option value="all" data-ui="all"></option><option value="off" data-ui="mute"></option></select>
      </div></details><section class="deck-explore"><h2 data-ui="explore"></h2><div id="deck-worlds"></div></section><details class="deck-tools"><summary data-ui="history"></summary><ol id="deck-history"></ol></details></div></div>
    <div class="deck-status"><em id="deck-context"></em><span><i></i><b data-ui="log"></b><em id="deck-log"></em></span><span><b data-ui="craft"></b><em id="deck-craft"></em></span></div>`);
  main.querySelector('.chart-surface').append(article);
  const post = cmd => window.chrome.webview.postMessage('deck:'+cmd);
  main.querySelectorAll('[data-cmd]').forEach(button=>button.onclick=()=>post(button.dataset.cmd));
  id('deck-home').onclick=()=>id('overview').click();
  id('deck-follow').onclick=()=>id('follow').click();
  const port=id('deck-port');
  const systemSelect=id('deck-system');
  systemSelect.onchange=()=>browse(systemSelect.value);
  id('deck-worlds').onclick=e=>{
    const button=e.target.closest('button');
    if(button)browse(systemSelect.value,button.value);
  };
  let snapshot,english=false;
  const tr=key=>pairs[key][english?1:0];
  const palette=id('deck-palette'),query=id('deck-query'),hits=id('deck-hits'),advice=id('deck-advice');
  const formatPoint=p=>bodyName(p,english?'en':'ko')||p.name;
  function search(){
    const q=query.value.trim().toLowerCase().replace(/\s/g,'');
    hits.replaceChildren();advice.textContent='';
    if(!q)return;
    const found=atlas.locations.filter(p=>[p.name,bodyName(p,'ko')].some(n=>n?.toLowerCase().replace(/\s/g,'').includes(q))).slice(0,24);
    if(!found.length)hits.textContent=english?'No matching place':'일치하는 장소가 없습니다.';
    for(const p of found){
      const b=document.createElement('button');b.type='button';b.textContent=formatPoint(p)+' · '+p.system;
      b.onclick=()=>{
        browse(p.system,p.id);
        const light=daylight(p,atlas.locations.find(o=>o.id===p.parentId),Date.now());
        const route=snapshot?.tracking&&Date.now()-snapshot.ship?.at<4000?approachAdvice(atlas,snapshot.ship,p):null;
        const lines=[formatPoint(p)];
        if(light)lines.push((english?'Estimated light · ':'예상 일조 · ')+(english?light:({day:'낮',night:'밤',horizon:'지평선 부근'})[light]));
        if(route)lines.push((english?'Obstruction · ':'직항 차폐 · ')+formatPoint(route.body)+(route.via?(english?' / via ':' / 우회 후보 ')+formatPoint(route.via):(english?' / No clear waypoint':' / 확인된 우회점 없음')));
        advice.textContent=lines.join('　'); 
      };
      hits.append(b);
    }
  }
  function openSearch(){if(!palette.open)palette.showModal();query.focus();query.select();search();}
  id('deck-search').onclick=openSearch;query.oninput=search;
  document.addEventListener('keydown',event=>{if(event.ctrlKey&&event.key.toLowerCase()==='k'){event.preventDefault();openSearch();}});
  window.chrome.webview.addEventListener('message',({data})=>{if(data.kind==='search')openSearch();});
  id('deck-clip').onclick=()=>post('clipboard-'+systemSelect.value);
  const draft=[];
  for(const p of atlas.locations.filter(p=>p.type!=='Star')){
    const option=new Option(p.name+' · '+p.system,p.id);port.add(option);
  }
  const pointId=value=>atlas.locations.find(p=>p.id===value||p.name===({gas:'Gaslight',port:'Port Tressler',ruin:'Ruin Station'})[value])?.id;
  id('deck-add-stop').onclick=()=>{
    const point=pointId(port.value);
    if(!point||draft.at(-1)===point||draft.length>=255)return;
    draft.push(point);port.value='';update(snapshot);
  };
  function sendPlan(demo){
    if(!draft.length&&['ruin','port','gas'].includes(port.value)){post((demo?'demo-':'start-')+port.value);return;}
    const ids=[...draft,pointId(port.value)].filter(Boolean);
    if(ids.length)post((demo?'demo-route:':'start-route:')+JSON.stringify(ids));
  }
  port.onchange=()=>update(snapshot);
  id('deck-start').onclick=()=>snapshot?.active?post('stop'):sendPlan(false);
  id('deck-demo').onclick=()=>sendPlan(true);
  for(const pref of ['hud','atc','jokes'])id('deck-'+pref).onchange=e=>post(pref+'-'+(e.target.checked?'on':'off'));
  id('deck-voice').onchange=e=>post('voice-'+e.target.value);
  function update(s,system){
    snapshot=s;
    if(system)main.dataset.system=system;
    english=s?.lang==='en';
    const mixed=s?.lang==='mix';
    if(main.dataset.lang!==(s?.lang||'ko')){
      main.dataset.lang=s?.lang||'ko';
      main.querySelectorAll('[data-ui]').forEach(el=>{
        const key=el.dataset.ui;
        el.textContent=mixed&&['gas','port','ruin'].includes(key)?pairs[key][1]:tr(key);
      });
    }
    if(port.dataset.language!==main.dataset.lang){
      for(const option of port.options){
        const p=option.value.includes(':')?atlas.locations.find(o=>o.id===option.value):null;
        if(p)option.textContent=(english||mixed?p.name:formatPoint(p))+' · '+p.system;
      }
      port.dataset.language=main.dataset.lang;
    }
    const sys=main.dataset.system||'stanton';
    const systems={stanton:['스탠턴','Stanton'],pyro:['파이로','Pyro'],nyx:['닉스','Nyx']};
    const catalogKey=main.dataset.lang+'-'+sys;
    if(systemSelect.dataset.catalog!==catalogKey){
      systemSelect.replaceChildren(...Object.entries(systems).map(([key,labels])=>new Option(labels[english||mixed?1:0],key)));
      systemSelect.value=sys;systemSelect.setAttribute('aria-label',tr('explore'));
      id('deck-worlds').replaceChildren(...atlas.locations.filter(p=>p.system===sys&&p.type==='Planet').map(point=>{
        const b=document.createElement('button');b.type='button';b.value=point.id;
        b.dataset.world=point.name.toLowerCase();b.textContent=bodyName(point,s?.lang||'ko');return b;
      }));
      systemSelect.dataset.catalog=catalogKey;
    }
    const mission=s?.mission, fixed=Boolean(s?.active||mission);
    const add=id('deck-add-stop'),draftView=id('deck-draft');
    add.textContent=english?'Add as waypoint':'경유지로 추가';add.hidden=fixed;add.disabled=!port.value;
    draftView.hidden=fixed||draft.length===0;
    const draftKey=JSON.stringify([draft,english,mixed]);
    if(draftView.dataset.key!==draftKey){
      draftView.dataset.key=draftKey;
      draftView.replaceChildren(...draft.map((key,i)=>{
        const item=document.createElement('li'),b=document.createElement('button'),point=atlas.locations.find(p=>p.id===key);
        b.type='button';b.textContent=(english||mixed?point.name:formatPoint(point))+' ×';
        b.setAttribute('aria-label',(english?'Remove waypoint ':'경유지 삭제 ')+formatPoint(point));
        b.onclick=()=>{draft.splice(i,1);update(snapshot);};item.append(b);return item;
      }));
    }
    port.hidden=fixed;id('deck-dest').hidden=!fixed;
    id('deck-dest').textContent=mission?.destination||s?.planName||'';
    id('deck-context').textContent=tr(s?.demo?'preview':mission?'route':s?.active?'inFlight':'free')+(s?.craft?'   /   '+s.craft:'');
    const selected=fixed?(s?.ruin?'ruin':s?.port?'port':'gas'):port.value;
    id('deck-region').textContent=mission||s?.active?'':selected==='ruin'?tr('via'):selected==='port'?(english||mixed?'Stanton / microTech':'스탠턴 / 마이크로테크'):selected==='gas'?(english||mixed?'Pyro / P5–L2':'파이로 / P5–L2'):'';
    id('deck-start').textContent=tr(s?.active?'stop':'start');id('deck-start').disabled=!s?.active&&(!port.value||!!mission);
    id('deck-start').hidden=!s?.active&&(!!mission||!port.value);
    id('deck-demo').hidden=fixed||!port.value;id('deck-demo').disabled=!port.value;
    const task=mission&&id('action').textContent;
    const routed=(s?.active||mission)&&s?.stops?.length>0;
    const legs=s?.stops??[];
    const eta=s?.etaSeconds>0?' · '+(english?'~':'약 ')+Math.ceil(s.etaSeconds/60)+(english?' min':'분'):'';
    const current=(s?.notice?s.notice+eta:'')||task||(routed?legs[s.leg]:'')||s?.gameTarget||(s?.active&&Number.isFinite(s.range)?(s.fresh?s.range.toFixed(1)+' km':'—'):'');
    id('deck-current').hidden=!current;id('deck-current-label').textContent=tr(s?.notice&&!task?'flightNotice':task||routed?'next':s?.gameTarget?'target':'range');
    id('deck-current-value').textContent=current||'';
    const stops=routed?legs.slice(s.leg):mission?.route??[];
    const ol=id('deck-route'),sig=JSON.stringify(stops);
    ol.hidden=!stops.length;ol.setAttribute('aria-label',tr('remain'));
    if(ol.dataset.route!==sig){ol.replaceChildren(...stops.map(name=>{const li=document.createElement('li');li.textContent=name;return li;}));ol.dataset.route=sig;}
    const fresh=s?.tracking&&s.ship&&Date.now()-s.ship.at<=4000;
    id('deck-feed').textContent=tr('telemetry')+'  ·  '+tr(fresh?'live':s?.ship?'stale':'standby');
    id('deck-feed').classList.toggle('online',!!fresh);id('deck-follow').disabled=!s?.ship;
    id('deck-log').textContent=tr(s?.connected?'linked':'offline');
    id('deck-craft').textContent=s?.craft||'—';
    id('deck-hud').checked=!!s?.autoHud;id('deck-atc').disabled=typeof s?.atc!=='boolean';
    id('deck-atc').checked=!!s?.atc;
    id('deck-atc-state').textContent=s?.atc?(english?'On':'켜짐'):(english?'Off':'꺼짐');
    query.placeholder=english?'Place name':'한글 또는 영문 지명';
    id('deck-clip').title=english?'Use coordinates in the selected map system':'선택한 지도 성계의 좌표로 사용';
    id('deck-clip-result').textContent=s?.clipboardStatus||'';
    const list=id('deck-history');
    const key=JSON.stringify([english,s?.history]);
    if(list.dataset.key!==key){
      list.dataset.key=key;list.replaceChildren();
      const labels={start:['퀀텀 출발','Quantum departure'],arrive:['퀀텀 도착','Quantum arrival'],interrupted:['도착 미확인','Arrival unconfirmed'],flight:['일반 비행','Flight'],jump:['항성계 점프','System jump'],stop:['정차','Stopped']};
      for(const row of s?.history??[]){
        const li=document.createElement('li');
        li.textContent=new Date(row.at).toLocaleTimeString(english?'en-GB':'ko-KR',{hour:'2-digit',minute:'2-digit'})+' · '+(labels[row.kind]?.[english?1:0]??row.kind)+(row.to?' · '+row.to:'')+(row.seconds>=1?' · '+Math.round(row.seconds)+(english?' s':'초'):'');
        list.append(li);
      }
    }
    id('deck-jokes').checked=!!s?.jokes;id('deck-voice').value=s?.voiceMode||'alongside';
  }
  update(null);
  return update;
}
