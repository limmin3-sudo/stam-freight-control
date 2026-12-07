import type {Locale} from './navigation';
import farewellKo from '../../../desktop/voices/free-flight/ko/farewell.wav';
import farewellEn from '../../../desktop/voices/free-flight/en/farewell.wav';

const steps = [
  ['게임과 연결','Connect the game','Windows에서 게임과 STAM 네비게이션을 켜고 게임 로그와 내 위치의 수신 상태를 각각 확인하세요.','Start Star Citizen and STAM Navigation on Windows. Check Game log and My position separately.'],
  ['경로 준비','Prepare a route','미션 콘솔에서 수락한 계약을 선택해 경로를 계산하세요. 자유 비행에서는 거점을 말한 뒤 제안된 목록을 확인하고 승인하세요.','Select accepted contracts in the mission console and calculate a route. In free flight, name your stops and confirm the proposed list.'],
  ['조종석에서 질문','Ask from the cockpit','열린 마이크로 “다음 목적지가 어디야?”라고 물어보세요. 한 번 눌러 말하기 모드에서는 마우스 4를 톡 누르면 됩니다.','Ask “What’s my next destination?” on open mic. In tap-to-speak mode, tap Mouse 4 once.'],
] as const;

export function NavigationQuickStart({locale}:{locale:Locale}){
  const en=locale==='en';
  return <><section className="dispatch-workflow cinematic-chapter" aria-labelledby="dispatch-flow-title"><div className="chapter-backdrop" aria-hidden="true"><div className="chapter-photo hangar-photo"/><div className="chapter-shade"/></div><div className="chapter-story">
    <header data-departure-reveal><h2 id="dispatch-flow-title">{en?'From accepted contract to cockpit':'계약 수락부터 조종석까지'}</h2><p>{en?'Plan the haul in operations. Keep the same itinerary in sight as you fly and trade.':'관제콘솔에서 준비한 운송 계획을 조종석으로 가져오세요. 비행 중에도 경로와 거래 정보를 이어서 확인할 수 있습니다.'}</p></header>
    <ol><li data-scene-step data-departure-reveal><h3>{en?'Receive the mission':'미션 수락과 수신'}</h3><p>{en?'With the game log connected, supported contracts you accept appear in the mission inbox. Check pickup, delivery and cargo details together.':'게임 로그를 연결하고 미션을 수락하면 지원하는 계약이 콘솔 수신함에 자동으로 들어옵니다. 픽업지, 배송지, 화물을 확인하세요.'}</p></li>
    <li data-scene-step data-departure-reveal><h3>{en?'Plan the haul':'관제에서 경로 계산'}</h3><p>{en?'Select the contracts to fly together and calculate the route. Start the plan to share its next stop with Navigation.':'함께 운송할 계약을 골라 경로를 계산하세요. 운항을 시작하면 연동된 네비게이션에서 다음 거점과 작업을 확인할 수 있습니다.'}</p></li>
    <li data-scene-step data-departure-reveal><h3>{en?'Trade along the way':'항로 위에서 무역'}</h3><p>{en?'Ask for a buyer and price per SCU. If the stop suits the haul, request a route change and confirm it in the overlay.':'오버레이에서 판매처와 SCU당 시세를 물어보세요. 들를 만한 곳이라면 경유지 추가를 요청하고 변경안을 확인해 적용하세요.'}</p></li></ol>
    <div className="flight-questions-list"><article data-departure-reveal><h3>{en?'Find a place and edit the route':'장소 검색과 경유지 추가'}</h3><blockquote>{en?'“Find Gaslight.” · “Add Gaslight to my route.”':'“가스라이트 검색해 줘.” · “경로에 가스라이트 추가해 줘.”'}</blockquote><p>{en?'Search opens the cockpit map. A route edit shows a proposal and waits for your reply.':'검색하면 게임 오버레이에 지도와 검색 결과가 뜹니다. 경로 변경은 제안을 확인한 뒤 적용합니다.'}</p></article>
    <article data-departure-reveal><h3>{en?'Freight questions':'운송 팁과 노하우'}</h3><blockquote>{en?'“How should I load cargo?”':'“화물 적재 요령 알려줘.”'}</blockquote><p>{en?'Ask about loading order, pickups and deliveries, or choosing a buyer. Read the answer in the overlay while you fly.':'적재 순서, 픽업·배송 확인, 판매처를 고르는 요령을 물어보세요. 비행 중에도 오버레이에서 답을 볼 수 있습니다.'}</p></article></div>
  </div></section><section className="navigation-quickstart" aria-labelledby="quick-flight-title">
    <header data-departure-reveal><h2 id="quick-flight-title">{en?'Your first flight with Navigation':'네비게이션 첫 비행'}</h2>
      <a href={`#/service?lang=${locale}&section=manual&topic=navigation`}>{en?'Read the navigation guide':'자세한 네비게이션 이용안내'} →</a></header>
    <ol>{steps.map(step=><li key={step[0]} data-departure-reveal><h3>{step[en?1:0]}</h3><p>{step[en?3:2]}</p></li>)}</ol>
    <div className="flight-farewell"><div><h3>{en?'Leaving the ship':'함선에서 내릴 때'}</h3><p>{en?'“Take care, Captain. See you on the next flight.”':'“다녀오세요, 함장님. 다음 항해 때 뵙겠습니다.”'}</p></div>
      <audio controls preload="none" data-premiere="" aria-label={en?'Disembarkation greeting':'하선 인사 듣기'} src={en?farewellEn:farewellKo} onPlay={event=>{const player=event.currentTarget;document.querySelectorAll<HTMLMediaElement>('audio[data-premiere],video').forEach(other=>{if(other!==player)other.pause();});}}/></div>
    <footer className="flight-image-credits"><p>{en?'STAM is an unofficial Star Citizen fan site, independent of Cloud Imperium. Third-party works belong to their respective owners.':'STAM은 Cloud Imperium과 독립적으로 운영하는 스타시티즌 비공식 팬 사이트입니다. 외부 저작물의 권리는 각 권리자에게 있습니다.'} <a href="https://robertsspaceindustries.com/">{en?'Official Star Citizen site':'스타시티즌 공식 사이트'}</a></p>
      <p><a href="https://robertsspaceindustries.com/pledge/ships/galaxy/Galaxy">RSI Galaxy</a> © Cloud Imperium. <a href="https://starcitizen.tools/File:Ruin_Station,_Terminus,_Pyro.webp">Ruin Station, Terminus, Pyro</a> © T00dled00. <a href="https://starcitizen.tools/File:IAE2951-day7-ARGO-RAFT-cockpit.jpg">ARGO RAFT</a> © Jonrellim. <a href="https://starcitizen.tools/File:Seraphim_Station.png">Seraphim Station</a> © Hasgaha · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. {en?'Station and cockpit screenshots are displayed with responsive crops and web compression.':'정거장·조종석 스크린샷은 웹용 압축 및 화면 비율에 따른 크롭을 적용합니다.'}</p></footer>
  </section></>;
}
