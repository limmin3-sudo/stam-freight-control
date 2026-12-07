import {useEffect, useRef, useState} from 'react';
import type {Locale} from './navigation';
import sky from './assets/celestial/sky-pyro.png';
import bridge from './assets/first-departure/crew-bridge.webp';
import terminal from './assets/first-departure/terminal-exterior.webp';
import scripts from '../../../desktop/voices/free-flight/ruin-route.json';
import './navigation-premiere.css';

const scenes = [
  {cue:'terminus-depart', art:sky, title:['가스라이트 출발','Depart Gaslight'], detail:['루인으로 가는 첫 퀀텀 구간입니다. 출발하면 이번에 향하는 경유지 이름을 들려줍니다.','Your destination is Ruin. At departure, hear the name of the waypoint you are jumping to first.']},
  {cue:'terminus-arrive', art:bridge, title:['터미너스 경유','Via Terminus'], detail:['경유지에 도착하면 도착 지명과 다음 목적지를 이어서 안내합니다. 조종석에서 다음 구간을 확인하세요.','Hear where you have arrived and which stop comes next, right from the cockpit.']},
  {cue:'ruin-arrive', art:terminal, title:['루인 스테이션 도착','Arrive at Ruin Station'], detail:['마지막 퀀텀을 마치면 도착 지명을 안내합니다. 착륙 지원 정거장에 접근하면 거리 안내와 격납고 자동 호출이 이어집니다.','Hear the destination on arrival. At supported stations, approach guidance and a hangar request follow as you close in.']},
] as const;
const recordings = import.meta.glob<string>('../../../desktop/voices/free-flight/{en,ko}/{terminus-depart,terminus-arrive,ruin-arrive}.wav',{eager:true,query:'?url',import:'default'});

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
  const names=en?['Gaslight','Terminus','Ruin Station']:['가스라이트','터미너스','루인 스테이션'];
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>setVisible(!!entry?.isIntersecting),{threshold:.22});
    observer.observe(root.current!);
    const player=audio.current;
    function stopOnOther(event:Event){if(event.target!==player)player?.pause();}
    document.addEventListener('play',stopOnOther,true);
    return ()=>{observer.disconnect();document.removeEventListener('play',stopOnOther,true);player?.pause();};
  },[]);
  useEffect(()=>{
    if(!visible){audio.current?.pause();return;}
    if(!rolling||playing)return;
    const timer=window.setTimeout(()=>setIndex(i=>(i+1)%scenes.length),8000);
    return ()=>clearTimeout(timer);
  },[visible,rolling,playing,index]);
  function select(i:number){audio.current?.pause();setFailed(false);setPlaying(false);setRolling(false);setIndex(i);}
  async function listen(){
    const player=audio.current;
    if(!player)return;
    if(!player.paused){player.pause();return;}
    document.querySelectorAll('video').forEach(video=>video.pause());
    setRolling(false);setFailed(false);
    try{await player.play();}catch{setFailed(true);}
  }
  return <section className="nav-premiere" id="navigation-premiere" ref={root} tabIndex={-1} aria-labelledby="nav-premiere-title">
    <div key={scene.cue} className="nav-premiere-art" style={{backgroundImage:'url('+scene.art+')'}}/>
    <div className="nav-premiere-scrim"/>
    <div className="nav-premiere-inner">
      <p className="nav-premiere-edition"><i/>{en?'Windows · Early access':'Windows · 앞서 해보기'}</p>
      <h2 id="nav-premiere-title">STAM <span>{en?'Navigation':'네비게이션'}</span></h2>
      <p className="nav-premiere-lead">{en?'Stay in the cockpit. Follow each leg by voice.':'조종석에서 듣는 나의 항로.'}</p>
      <div className="nav-premiere-route" aria-label={en?'Flight itinerary':'비행 경로'}>{names.map((name,i)=><button type="button" key={name} aria-pressed={i===index} onClick={()=>select(i)}><i/>{name}</button>)}</div>
      <div className="nav-premiere-scene" key={index}><h3>{scene.title[lang]}</h3><p>{scene.detail[lang]}</p>
        <blockquote>“{scripts[scene.cue][lang]}”</blockquote></div>
      <div className="nav-premiere-controls">
        <button type="button" onClick={listen}><span aria-hidden="true">{playing?'Ⅱ':'▷'}</span> {playing?(en?'Pause voice':'음성 일시정지'):(en?'Hear the flight voice':'실제 안내음성 듣기')}</button>
        <button type="button" aria-pressed={rolling} onClick={()=>{audio.current?.pause();setRolling(!rolling);}}>{rolling?(en?'Pause slides':'장면 멈추기'):(en?'Play slides':'장면 자동 넘김')}</button>
      </div>
      {failed&&<p role="status">{en?'Audio could not play. Try again.':'음성을 재생하지 못했습니다. 다시 눌러 주세요.'}</p>}
      <audio ref={audio} preload="none" src={recordings['../../../desktop/voices/free-flight/'+(en?'en':'ko')+'/'+scene.cue+'.wav']} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)}/>
    </div>
  </section>;
}
