import {useEffect, useRef, useState} from 'react';
import type {Locale} from './navigation';
import orbital from './assets/navigation/orbital-approach.webp';
import marketKo from './assets/navigation/market-example-ko.wav';
import marketEn from './assets/navigation/market-example-en.wav';
import approachKo from './assets/navigation/approach-ruin-ko.wav';
import approachEn from './assets/navigation/approach-ruin-en.wav';
import scripts from '../../../desktop/voices/free-flight/ruin-route.json';
import './navigation-premiere.css';

const scenes = [
  {cue:'terminus-depart',  title:['가스라이트 출발','Depart Gaslight'], detail:['루인으로 가는 첫 퀀텀 구간입니다. 출발하면 이번에 향하는 경유지 이름을 들려줍니다.','Your destination is Ruin. At departure, hear the name of the waypoint you are jumping to first.']},
  {cue:'terminus-arrive',  title:['터미너스 경유','Via Terminus'], detail:['경유지에 도착하면 도착 지명과 다음 목적지를 이어서 안내합니다. 조종석에서 다음 구간을 확인하세요.','Hear where you have arrived and which stop comes next, right from the cockpit.']},
  {cue:'ruin-arrive',  title:['루인 스테이션 도착','Arrive at Ruin Station'], detail:['마지막 퀀텀을 마치면 도착 지명을 안내합니다. 착륙 지원 정거장에 접근하면 거리 안내와 격납고 자동 호출이 이어집니다.','Hear the destination on arrival. At supported stations, approach guidance and a hangar request follow as you close in.']},
  {cue:'approach-fifteen',title:['20km · 정거장 접근','20 km · Station approach'],detail:['정거장 좌표까지 20km 안으로 들어오면 접근 안내를 시작합니다. 비행 중 방송 시점에 맞춰 약 15km를 안내하니 접근 속도를 확인하세요.','The approach cue triggers inside 20 km of the station coordinates. Listen for the approximate 15 km callout as you close in and check your approach speed.']},
  {cue:'landing-call-sent',title:['7km · 격납고 자동 호출','7 km · Automatic hangar request'],detail:['자동 호출을 켜 두면 착륙 지원 정거장의 7km 안에서 격납고를 요청합니다. 배정받은 격납고는 게임의 관제 안내에서 확인하세요.','Enable automatic calling to request a hangar within 7 km of a supported station. In-game traffic control provides your assigned hangar.']},
  {cue:'destination-ruin',title:['“다음 목적지가 어디야?”','“What’s my next destination?”'],detail:['터미너스를 지난 상황을 예로 들어 보세요. 조종 중에 물으면 확인된 다음 목적지의 이름을 읽습니다. 미션 콘솔에서 만든 경로는 앱에서도 확인하고 수정할 수 있습니다.','Try asking after the Terminus stop. Navigation reads the next confirmed destination. You can also review and edit your mission itinerary in the app.']},
  {cue:'market',title:['“티타늄 어디서 얼마에 팔아?”','“Where can I sell titanium, and for how much?”'],detail:['시세 질문에는 거래 장소와 SCU당 가격을 들려줍니다. 아래는 로어빌에서 5,000 aUEC에 판매하는 예시 음성입니다. 실제 플레이에서는 조회된 시세를 사용합니다.','Ask about a commodity to hear the trading location and price per SCU. This demo uses an example sale in Lorville at 5,000 aUEC. In flight the answer uses the retrieved quote.']},
] as const;
const recordings = import.meta.glob<string>('../../../desktop/voices/free-flight/{en,ko}/{terminus-depart,terminus-arrive,ruin-arrive,approach-fifteen,landing-call-sent,destination-ruin}.wav',{eager:true,query:'?url',import:'default'});

function recording(cue:string,en:boolean){
  if(cue==='approach-fifteen')return en?approachEn:approachKo;
  return cue==='market'?(en?marketEn:marketKo):recordings['../../../desktop/voices/free-flight/'+(en?'en':'ko')+'/'+cue+'.wav'];
}
function FlightSample({index,en}:{index:number;en:boolean}){
  const scene=scenes[index]!, player=useRef<HTMLAudioElement>(null);
  const [playing,setPlaying]=useState(false),[error,setError]=useState(false);
  async function toggle(){
    if(!player.current)return;
    if(!player.current.paused){player.current.pause();return;}
    setError(false);
    document.querySelectorAll<HTMLMediaElement>('audio[data-premiere],video').forEach(media=>{if(media!==player.current)media.pause();});
    try{await player.current.play();}catch{setError(true);}
  }
  return <div className="flight-sample"><button type="button" onClick={toggle} aria-label={(en?'Listen · ':'미리듣기 · ')+scene.title[en?1:0]} aria-pressed={playing}><span aria-hidden="true">{playing?'Ⅱ':'▷'}</span> {playing?(en?'Pause':'일시정지'):(en?'Hear the reply':'음성 듣기')}</button>
    <audio ref={player} data-premiere="" preload="none" src={recording(scene.cue,en)} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)}/>
    {error&&<small role="status">{en?'Playback failed. Try again.':'재생하지 못했습니다. 다시 눌러 주세요.'}</small>}</div>;
}
export function NavigationPremiere({locale}: {locale:Locale}) {
  const en=locale==='en', lang=en?1:0;
  const [index,setIndex]=useState(0);
  const [rolling,setRolling]=useState(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [visible,setVisible]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [failed,setFailed]=useState(false);
  const root=useRef<HTMLElement>(null);
  const audio=useRef<HTMLAudioElement>(null);
  const scene=scenes[index]!;
  const names=en?['Gaslight','Terminus','Ruin Station','20 km','7 km','Next destination','Market price']:['가스라이트','터미너스','루인 스테이션','20km 접근','7km 자동 호출','다음 경로','무역 시세'];
  const caption=scripts[scene.cue as keyof typeof scripts][lang];
  const source=recording(scene.cue,en);
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>setVisible(!!entry?.isIntersecting),{threshold:0});
    observer.observe(root.current!);
    const player=audio.current;
    function stopOnOther(event:Event){if(event.target!==player)player?.pause();}
    document.addEventListener('play',stopOnOther,true);
    return ()=>{observer.disconnect();document.removeEventListener('play',stopOnOther,true);player?.pause();};
  },[]);
  useEffect(()=>{
    if(!visible){audio.current?.pause();return;}
    if(!rolling||playing)return;
    const timer=window.setTimeout(()=>setIndex(i=>(i+1)%3),6500);
    return ()=>clearTimeout(timer);
  },[visible,rolling,playing,index]);
  function select(i:number){audio.current?.pause();setFailed(false);setPlaying(false);setIndex(i);}
  async function listen(){
    const player=audio.current;
    if(!player)return;
    if(!player.paused){player.pause();return;}
    document.querySelectorAll<HTMLMediaElement>('audio[data-premiere],video').forEach(media=>{if(media!==player)media.pause();});
    setFailed(false);
    try{await player.play();}catch{setFailed(true);}
  }
  return <><section className="nav-premiere" id="navigation-premiere" ref={root} tabIndex={-1} aria-labelledby="nav-premiere-title">
    <div className="nav-premiere-art" style={{backgroundImage:'url('+orbital+')'}}/>
    <div className="nav-premiere-scrim"/>
    <div className="nav-premiere-inner">
      <p className="nav-premiere-edition"><i/>{en?'Windows · Early access':'Windows · 앞서 해보기'}</p>
      <h2 id="nav-premiere-title">STAM <span>{en?'Navigation':'네비게이션'}</span></h2>
      <p className="nav-premiere-lead">{en?'Stay in the cockpit. Follow each leg by voice.':'조종석에서 듣는 나의 항로.'}</p>
      <div className="nav-premiere-route" aria-label={en?'Flight itinerary':'비행 경로'}>{names.slice(0,3).map((name,i)=><button type="button" key={name} aria-pressed={i===index} onClick={()=>select(i)}><i/>{name}</button>)}</div>

      <div className="nav-premiere-scene" key={index}><h3>{scene.title[lang]}</h3><p>{scene.detail[lang]}</p>
        <blockquote>{caption}</blockquote></div>
      <div className="nav-premiere-controls">
        <button type="button" onClick={listen}><span aria-hidden="true">{playing?'Ⅱ':'▷'}</span> {playing?(en?'Pause voice':'음성 일시정지'):(en?'Hear the flight voice':'실제 안내음성 듣기')}</button>
        <button type="button" aria-pressed={rolling} onClick={()=>{if(!rolling&&!playing)setIndex(i=>(i+1)%3);setRolling(!rolling);}}>{rolling?(en?'Pause slides':'장면 멈추기'):(en?'Play slides':'장면 자동 넘김')}</button>
      </div>
      {failed&&<p role="status">{en?'Audio could not play. Try again.':'음성을 재생하지 못했습니다. 다시 눌러 주세요.'}</p>}
      <audio ref={audio} data-premiere="" preload="none" src={source} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>{setPlaying(false);setIndex(i=>(i+1)%3);}}/>
    </div>
  </section>
  <section className="premiere-approach" aria-labelledby="approach-title">
    <header data-departure-reveal><p>{en?'Station approach':'정거장 접근'}</p><h2 id="approach-title">{en?'From final approach to the hangar':'정거장이 가까워지면'}</h2></header>
    <div className="approach-descent">{[3,4].map((i,k)=><article key={i} data-departure-reveal>
      <div className="approach-distance">{k===0?'20':'7'} <small>km</small></div>
      <div><h3>{k===0?(en?'Check approach speed':'접근 속도 확인'):(en?'Request a hangar':'격납고 자동 호출')}</h3><p>{scenes[i]!.detail[lang]}</p>
        <blockquote>{k===0?(en?'“Approaching Ruin Station. About fifteen kilometers out. Check your approach speed.”':'“루인 정거장에 접근 중입니다. 남은 거리 약 15킬로미터. 접근 속도를 확인하세요.”'):(en?'“Hangar requested. Have a safe landing, Captain.”':'“격납고를 호출했습니다. 함장님, 안전하게 착륙하세요.”')}</blockquote><FlightSample index={i} en={en}/></div>
    </article>)}</div>
  </section>
  <section className="premiere-questions" aria-labelledby="flight-questions-title">
    <header data-departure-reveal><p>{en?'Voice commands':'음성 명령'}</p><h2 id="flight-questions-title">{en?'Ask from the cockpit':'조종석에서 바로 물어보세요'}</h2>
    <p>{en?'Use an open mic or tap the mouse side button. Your words appear in the game overlay.':'열린 마이크로 물어보거나 마우스 측면 버튼을 한 번 누르고 말하세요. 인식한 문장은 게임 오버레이에서 확인할 수 있습니다.'}</p></header>
    <div className="flight-questions-list">{[5,6].map((i,k)=><article key={i} data-departure-reveal><h3>{scenes[i]!.title[lang]}</h3><p>{scenes[i]!.detail[lang]}</p>
      <blockquote>{k===0?(en?'Your next destination is Ruin Station.':'다음 목적지는 루인 정거장입니다.'):(en?'Lorville · 5,000 aUEC / SCU':'로어빌 · SCU당 5,000 aUEC')}</blockquote><FlightSample index={i} en={en}/></article>)}</div>
  </section></>;
}
