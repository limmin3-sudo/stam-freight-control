import {useEffect, useRef, useState} from 'react';

import type {Locale} from './navigation';
const files=import.meta.glob('../../../desktop/voices/free-flight/{en,ko}/*.wav',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
const lines:Record<string,string>={'퀀텀 이동을 마쳤습니다.':'quantum','Quantum travel complete.':'quantum-arrival'};
export function usePartnerReplyVoice(reply:string,partner:string,locale:Locale,sound:boolean,volume:number) {
  const [unavailable,setUnavailable]=useState(false);
  const player=useRef<HTMLAudioElement|null>(null);
  const level=useRef(0);
  useEffect(()=>{
    level.current=Math.max(0,Math.min(1,volume/50));
    if(player.current)player.current.volume=level.current;
  },[volume]);
  useEffect(()=>{
    setUnavailable(false);
    if(!reply||!sound||document.hidden)return;
    const request=new AbortController();
    let url:string|undefined;
    let audio:HTMLAudioElement|undefined;
    function stop(){
      request.abort();
      if(audio){audio.pause();audio.removeAttribute('src');audio.load();}
      if(url){URL.revokeObjectURL(url);url=undefined;}
      player.current=null;
    }
    const hide=()=>{if(document.hidden)stop();};
    document.addEventListener('visibilitychange',hide);
    async function read(){
      const cue=lines[reply],lang=locale==='en'?'en':'ko';
      const file=cue&&files['../../../desktop/voices/free-flight/'+lang+'/'+cue+'.wav'];
      if(!file)return;
      audio=new Audio(file);
      player.current=audio;
      audio.volume=level.current;
      await audio.play();
    }
    void read().catch(()=>{if(!request.signal.aborted)setUnavailable(true);});
    return ()=>{document.removeEventListener('visibilitychange',hide);stop();};
  },[reply,partner,locale,sound]);
  return unavailable;
}
