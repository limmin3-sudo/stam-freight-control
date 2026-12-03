import {useEffect, useRef} from 'react';
import type {Locale} from './navigation';
import localized from './voiceover-localized.json';
import catalogue from './voiceover-ko.json';

const assets = import.meta.glob<string>('./assets/voiceover-ko/*.mp3', {
  eager: true, query: '?url&no-inline', import: 'default',
});
const recordings = new Map(catalogue.map(({id,speaker,text}) => [
  speaker+'\n'+text, assets['./assets/voiceover-ko/'+id+'.mp3'],
]));

const extraAssets = import.meta.glob<string>('./assets/voiceover-localized/*.mp3', {
  eager:true, query:'?url&no-inline', import:'default',
});
const extra = new Map(localized.map(line => [
  [line.locale,line.speaker,line.text].join('\n'), extraAssets['./assets/voiceover-localized/'+line.file],
]));
const aliases:Record<string,string> = {
  director:'guide','academic-advisor':'professor','ling-broker':'broker','senior-trade-officer':'senior',
};
export function dialogueRecording(speaker:string, text:string, locale:Locale) {
  const role=aliases[speaker]??speaker;
  const key=role+'\n'+text;
  return extra.get(locale+'\n'+key) ?? (locale==='en'?undefined:extra.get('ko\n'+key)??recordings.get(key));
}

export function stopRecording(audio:HTMLAudioElement) {
  audio.onended=null;
  audio.onplaying=null;
  audio.onerror=null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

// Manual dialogue advances only on the player's next action.
export function useDialogue(speaker:string,text:string,enabled:boolean,volume:number,locale:Locale) {
  const url = enabled ? dialogueRecording(speaker,text,locale) : undefined;
  const current = useRef<HTMLAudioElement|null>(null);
  const level = useRef(volume);
  useEffect(()=>{
    level.current=volume;
    if(current.current)current.current.volume=volume/50;
  },[volume]);
  useEffect(()=>{
    if(!url)return;
    const audio = new Audio(url);
    current.current=audio;
    audio.volume=level.current/50;
    let finished=false;
    audio.onended=()=>{finished=true;};
    const sync=()=>{
      if(document.hidden)audio.pause();
      else if(!finished)void audio.play().catch(()=>{});
    };
    document.addEventListener('visibilitychange',sync);
    sync();
    return ()=>{
      document.removeEventListener('visibilitychange',sync);
      current.current=null;
      stopRecording(audio);
    };
  },[url]);
}
