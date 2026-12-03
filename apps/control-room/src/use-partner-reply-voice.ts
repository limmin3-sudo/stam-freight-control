import {useEffect, useRef, useState} from 'react';

import {dialogueRecording} from './korean-dialogue';
import {spokenGameNames} from './spoken-game-names';
import type {Locale} from './navigation';

const presets: Record<string,string> = {
  director:'F1', operator:'F2', 'academic-advisor':'F3',
  'ling-broker':'F4', navigator:'M1', 'senior-trade-officer':'M2',
};

// The companion uses the same loopback Supertonic server and language codes.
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
      const recorded=dialogueRecording(partner,reply,locale);
      if(recorded){
        audio=new Audio(recorded);player.current=audio;audio.volume=level.current;
        await audio.play();return;
      }
      const result=await fetch('http://127.0.0.1:7788/v1/tts',{
        method:'POST',credentials:'omit',redirect:'error',signal:request.signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({text:spokenGameNames(reply.replace(/\*\*/g,''),locale),lang:locale==='en'?'en':'ko',voice:presets[partner]??'F1',response_format:'wav'}),
      });
      if(!result.ok)throw Error('Supertonic unavailable');
      const wav=await result.blob();
      if(request.signal.aborted)return;
      url=URL.createObjectURL(wav);
      audio=new Audio(url);
      player.current=audio;
      audio.volume=level.current;
      await audio.play();
    }
    void read().catch(()=>{if(!request.signal.aborted)setUnavailable(true);});
    return ()=>{document.removeEventListener('visibilitychange',hide);stop();};
  },[reply,partner,locale,sound]);
  return unavailable;
}
