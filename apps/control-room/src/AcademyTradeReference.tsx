import {useEffect, useRef} from 'react';
import {getWebTheme,subscribeWebTheme} from '../../../web-theme.mjs';
import './academy-trade-reference.css';

export default function AcademyTradeReference({en}: {en:boolean}) {
  const frame=useRef<HTMLIFrameElement>(null);
  const release=useRef<(()=>void)|undefined>(undefined);
  const source=import.meta.env.BASE_URL+'academy/trade/'+(en?'english.html':'index.html');
  const title=en?'Advanced trade reference':'고급 무역 상세공략';

  useEffect(()=>()=>release.current?.(),[]);

  function synchronize() {
    release.current?.();
    const viewer=frame.current;
    const report=viewer?.contentDocument;
    const main=report?.querySelector('main');
    if(!viewer||!report||!main)return;
    const resize=()=>{
      viewer.style.height=Math.ceil(main.getBoundingClientRect().height+2)+'px';
    };
    const recolor=()=>{report.documentElement.dataset.theme=getWebTheme();};
    const observer=new ResizeObserver(resize);
    recolor();
    resize();
    observer.observe(main);
    const unsubscribe=subscribeWebTheme(recolor);
    release.current=()=>{
      observer.disconnect();
      unsubscribe();
    };
  }

  return <iframe className="academy-trade-reference" ref={frame} src={source} title={title} onLoad={synchronize}/>;
}
