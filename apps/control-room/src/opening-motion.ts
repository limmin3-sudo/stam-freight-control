import {useLayoutEffect, type RefObject} from 'react';

function clampProgress(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function useOpeningMotion(root: RefObject<HTMLElement | null>, visible: boolean, locale: string) {
  useLayoutEffect(() => {
    if (!visible || !root.current) return;

    const opening = root.current;
    const reveals = Array.from(opening.querySelectorAll<HTMLElement>('[data-departure-reveal]'));
    const crewRows = Array.from(opening.querySelectorAll<HTMLElement>('[data-crew-row]'));
    const crewFigures = Array.from(opening.querySelectorAll<HTMLElement>('[data-crew-figure]'));
    const premiere=opening.querySelector<HTMLElement>('#navigation-premiere');
    const approach=opening.querySelector<HTMLElement>('.premiere-approach');
    const chapters=Array.from(opening.querySelectorAll<HTMLElement>('.cinematic-chapter')).map(element=>({
      element, steps:Array.from(element.querySelectorAll<HTMLElement>('[data-scene-step]'))
    }));
    const flightScroll=premiere?.parentElement;
    const legCount=premiere?.querySelectorAll('.nav-premiere-route button').length ?? 0;
    let scrollLeg=-1;
    let currentCrew = 0;
    const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
    let frame: number | null = null;

    function update() {
      frame = null;
      if (motionPreference.matches) {
        opening.style.removeProperty('--hero-travel');
        opening.style.removeProperty('--page-progress');
        reveals.forEach(section => section.style.removeProperty('--reveal-progress'));
        approach?.style.removeProperty('--approach-progress');
        premiere?.style.removeProperty('--flight-travel');
        return;
      }

      const height = window.innerHeight;
      // The last row can reach the end of its reveal even on short pages.
      const remainingScroll = document.documentElement.scrollHeight - window.scrollY - height;
      const endProgress = clampProgress(1 - remainingScroll / (height * .16));
      const revealProgress = reveals.map(section => ({
        section,
        progress: Math.max(endProgress, clampProgress(
          (height * .94 - section.getBoundingClientRect().top) / (height * .44),
        )),
      }));

      for(const {element,steps} of chapters){
        const bounds=element.getBoundingClientRect();
        if(bounds.bottom<0||bounds.top>height)continue;
        const progress=clampProgress((height*.3-bounds.top)/Math.max(height,bounds.height-height*.55));
        element.style.setProperty('--chapter-progress',progress.toFixed(4));
        for(const step of steps){
          const b=step.getBoundingClientRect();
          step.style.setProperty('--step-entry',clampProgress((height*.95-b.top)/(height*.55)).toFixed(4));
        }
      }
      if(premiere && flightScroll && legCount){
        const box=flightScroll.getBoundingClientRect();
        const pinned=getComputedStyle(premiere).position==='sticky';
        const traveled=clampProgress(pinned
          ? (parseFloat(getComputedStyle(premiere).top)-box.top)/Math.max(1,box.height-premiere.offsetHeight)
          : (height*.45-box.top)/Math.max(1,box.height));
        const x=10+80*traveled;
        const y=traveled<.5?74-94*traveled:27+56*(traveled-.5);
        premiere.style.setProperty('--vessel-x',x+'%');
        premiere.style.setProperty('--vessel-y',y+'%');
        premiere.style.setProperty('--flight-travel',traveled.toFixed(4));
        const leg=Math.min(legCount-1,Math.floor(traveled*legCount));
        if(leg!==scrollLeg){
          scrollLeg=leg;
          if(box.top<height*.55&&box.bottom>height*.35)premiere.dispatchEvent(new CustomEvent('stam-flight-leg',{detail:leg}));
        }
      }
      if(approach){
        const box=approach.getBoundingClientRect();
        const progress=clampProgress((height*.62-box.top)/Math.max(1,box.height*.85));
        approach.style.setProperty('--approach-progress',progress.toFixed(4));
        approach.dataset.range=progress>=.72?'hangar':progress>=.28?'approach':'inbound';
      }
      const nextCrew = crewRows.reduce((current, row, index) =>
        row.getBoundingClientRect().top <= height * .58 ? index : current, 0);
      opening.style.setProperty('--hero-travel', String(clampProgress(window.scrollY / height)));
      const totalScroll = Math.max(1, document.documentElement.scrollHeight - height);
      opening.style.setProperty('--page-progress', String(clampProgress(window.scrollY / totalScroll)));
      if (currentCrew !== nextCrew) {
        crewFigures[currentCrew]?.setAttribute('data-active', 'false');
        crewFigures[nextCrew]?.setAttribute('data-active', 'true');
        currentCrew = nextCrew;
      }
      revealProgress.forEach(({section, progress}) => {
        section.style.setProperty('--reveal-progress', progress.toFixed(4));
      });
    }

    function schedule() {
      if (frame === null) frame = requestAnimationFrame(update);
    }

    update();
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', schedule);
    motionPreference.addEventListener('change', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      motionPreference.removeEventListener('change', schedule);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [root, visible, locale]);
}
