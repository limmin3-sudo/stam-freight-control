import {CompanionDock,createCompanionDock} from './CompanionDisplay';
import {CopilotStation} from './CopilotStation';
import desktopRelease from '../../../data/desktop-release.json';
import {useFlightCloud} from './use-flight-cloud';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import {PartnerConversation} from './PartnerConversation';
import {useDialoguePortrait} from './dialogue-poses';
import guidePortrait from './assets/partner-close/director.png';
import {partnerDialogue} from './partner-dialogue';
import type {PartnerId} from './partner-dialogue';
import {MapConsole} from './MapConsole';
import {SpaceNavigation} from './SpaceNavigation';
import {FleetCinema} from './FleetCinema';
import {InterfaceGlyph} from './InterfaceGlyph';
import {PartnerChoice} from './PartnerChoice';
import {needsPartnerChoice} from './partner-policy';
import { bridgePatches, bridgePartners, loungeGuide } from './hologram-layout';
import cleanPlate from './assets/control-room-clean-plate.png';
import { ControlRoom } from './ControlRoom';
import {ServiceCenter} from './ServiceCenter';
import {FlightReceiptReview} from './FlightReceiptReview';
import {useFlight} from './use-flight';
import {ConsoleArrival} from './ConsoleArrival';
import {divisionFacilities} from './division-facilities';
import {isReturnTravel} from './travel-direction';
import {PilotConnections} from './PilotConnections';
import {PilotDesk,type PilotAction} from './PilotDesk';
import { spaceConfig } from './space-config';
import type { SceneTarget } from './space-config';
import { isStation, parentSpace, parseSpaceRoute, spaceHash } from './space-navigation';
import type { SpaceScreen,ArchiveView,DivisionFacility,LobbyRoom,TradeScope } from './space-navigation';
import {ArchiveBoundary} from './ArchiveBoundary';
import archivePlasma from './assets/arrival/ignition-plasma.png';
import type { Locale } from './navigation';
import logo from '../../../assets/stam-logo-transparent.png';
import receptionPlate from '../../../docs/cinematics/desk-cinema-25d-20261113/assets/desk-clean.png';
import standingDirector from './assets/lounge-guide-welcome.webp';
import bridgeOperator from './assets/operator-identity-v2.png';
import bridgeNavigator from './assets/navigator-standing.png';
import './space-experience.css';
import './left-space-navigation.css';
import './lounge-labels.css';
import './content-optics.css';
import './mission-archive.css';
const GuidedVisit=lazy(()=>import('./GuidedVisit'));
const ProfessorLesson=lazy(()=>import('./GuideJourney').then(module=>({default:module.GuideJourney})));
const FacilityLobby=lazy(()=>import('./FacilityLobby').then(module=>({default:module.FacilityLobby})));
const DivisionHub=lazy(()=>import('./DivisionHub').then(module=>({default:module.DivisionHub})));
const FreightArchive=lazy(()=>import('./FreightArchive'));
const MissionArchive=lazy(()=>import('./MissionArchive'));
import './console-arrival.css';
import './space-location-heading.css';
import './black-gold-shell.css';
import {ShellMaterial} from './ShellMaterial';


const names: Record<SpaceScreen, readonly [string, string]> = {
  division: ['운송사업부', 'Freight division'],
  lounge: ['라운지', 'SPACEPORT LOUNGE'], bridge: ['관제센터', 'CONTROL CENTER'],
  guide: ['안내 데스크', 'Welcome desk'], information: ['아카이브', 'Archive'],
  cinema: ['시네마', 'Cinema'], service: ['서비스센터', 'Service centre'], mission: ['미션 콘솔', 'Mission console'],
  map: ['항로 지도', 'Star map'], operations: ['관제 콘솔', 'Control console'],
};
// Read-only public resources. This preview never imports the legacy app's DOM
// bootstrap or moves its contracts into another origin/storage namespace.
const revealMs = 180;
// Keep the previous 850ms approach + 180ms reveal budget, with a brief ignition.
const departureMs = Math.round(spaceConfig.approachMs * .82);
const ignitionMs = spaceConfig.approachMs + revealMs - departureMs;
type ArrivalView = {screen:SpaceScreen;returning:boolean;focus:readonly [number,number];facilityTravel?:boolean;facility?:DivisionFacility};
type Entry = { screen: SpaceScreen; kind: 'short'; target?: SceneTarget; returning?:boolean; facilityTravel?:boolean; focus?:readonly[number,number] };
const appDownload = desktopRelease.installer?.url || desktopRelease.url;
const guidePlacement = {left:`${loungeGuide.x}%`,top:`${loungeGuide.y}%`,height:`${loungeGuide.height}%`};
function ReceptionPortrait({name}:{name:string}){
  const portrait=useDialoguePortrait('director',guidePortrait);
  const [failed,setFailed]=useState(false);
  return <img src={failed?guidePortrait:portrait} alt={name} onError={()=>setFailed(true)}/>;
}

export function SpaceExperience() {
  const [dock]=useState(createCompanionDock);
  const flight = useFlight();
  const cloud=useFlightCloud(flight);
  const [conversation,setConversation]=useState<{partner:PartnerId;variant:number;origin:HTMLElement}|null>(null);
  const greetingVisits=useRef<Record<PartnerId,number>>({director:0,operator:0,navigator:0});
  const [route, setRoute] = useState(() => parseSpaceRoute(location.hash));
  const [archivePulse,setArchivePulse]=useState(0);
  const archivePulseTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [contractsOpen,setContractsOpen]=useState(!!flight.session.plan||flight.session.draft.jobs.length>0||new URLSearchParams(location.hash.split('?')[1]).get('capture')==='1');
  const [pilotAction,setPilotAction]=useState<PilotAction|null>(null);
  function openMissionTool(action:PilotAction){
    setContractsOpen(action==='missions'||action==='log');
    setPilotAction(action);
  }
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<Entry | null>(null);
  const [roomIgniting, setRoomIgniting] = useState(false);
  const [powerOn, setPowerOn] = useState(false);
  const [arrivalView,setArrivalView] = useState<ArrivalView|null>(null);
  const arrivalDestination = useRef<ArrivalView | null>(null);
  const ignitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sound, setSound] = useState(() => {
    try { return localStorage.getItem('stam.effects.enabled') !== 'off'; }
    catch { return true; }
  });
  const [motion, setMotion] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [volume, setVolume] = useState(20);
  const [facilityNavigationKey,setFacilityNavigationKey]=useState(0);
  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredTarget = useRef<string | null>(null);
  const destination = useRef<SpaceScreen | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const unlockAudio = useCallback(() => {
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state !== 'running') void audio.current.resume().catch(() => {});
    } catch { /* The browser may not expose Web Audio. */ }
  }, []);
  const changeSound = (enabled:boolean) => {
    if (enabled) unlockAudio();
    setSound(enabled);
    try { localStorage.setItem('stam.effects.enabled', enabled ? 'on' : 'off'); } catch {}
  };
  useEffect(() => {
    if (!sound) return;
    const activate = () => { if (audio.current?.state !== 'running') unlockAudio(); };
    window.addEventListener('click', activate, true);
    window.addEventListener('keydown', activate, true);
    return () => {
      window.removeEventListener('click', activate, true);
      window.removeEventListener('keydown', activate, true);
    };
  }, [sound, unlockAudio]);
  const lastTone = useRef(0);
  const previousScreen = useRef(route.screen+(route.view??''));
  const returnTarget = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const finishVisit=useCallback(()=>{
    location.hash=spaceHash({screen:'division',locale:route.locale});
  },[route.locale]);
  const en = route.locale === 'en';
  const word = (pair: readonly [string, string]) => pair[en ? 1 : 0];
  const scene = parentSpace(route.screen);
  const isOverview = route.screen === 'lounge' || route.screen === 'bridge' || route.screen === 'map';
  const configuration = spaceConfig.scenes[scene];
  const selectedTarget = configuration.targets.find(target => target.id === active);

  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null; destination.current = null; setPending(null);
    if (ignitionTimer.current !== null) clearTimeout(ignitionTimer.current);
    ignitionTimer.current = null; arrivalDestination.current = null; setPowerOn(false);setArrivalView(null);
    if (!hoveredTarget.current) setActive(null);
  }, []);

  useEffect(() => {
    const sync = () => {
      const next = parseSpaceRoute(location.hash);
      if(next.screen!=='information'){setArchivePulse(0);if(archivePulseTimer.current!==null)clearTimeout(archivePulseTimer.current);}
      const arrival = arrivalDestination.current;
      const ignite = arrival?.screen === next.screen && (!arrival.facilityTravel || arrival.facility === next.facility);
      if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
      hoverTimer.current = null; hoveredTarget.current = null;
      cancel(); setConversation(null); setActive(null);
      setRoute(next);
      if (ignite) {
        setArrivalView(arrival);
        setPowerOn(true);
      }
    };
    window.addEventListener('hashchange', sync);
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const motionChanged = () => { setMotion(!media.matches); cancel(); };
    media.addEventListener('change', motionChanged);
    return () => {
      window.removeEventListener('hashchange', sync);
      media.removeEventListener('change', motionChanged);
      if (timer.current !== null) clearTimeout(timer.current);
      if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
      if (ignitionTimer.current !== null) clearTimeout(ignitionTimer.current);
      if (archivePulseTimer.current !== null) clearTimeout(archivePulseTimer.current);
    };
  }, [cancel]);

  useEffect(() => {
    if (!powerOn) return;
    // Start the short visible hold after the real destination has committed,
    // so a cold console mount cannot consume the entire logo/ignition interval.
    const frame = requestAnimationFrame(() => {
      ignitionTimer.current = setTimeout(() => { ignitionTimer.current = null; setPowerOn(false);setArrivalView(null); }, arrivalView?.returning?departureMs:ignitionMs);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (ignitionTimer.current !== null) clearTimeout(ignitionTimer.current);
      ignitionTimer.current = null;
    };
  }, [powerOn,arrivalView?.returning]);

  useEffect(() => {
    const ctx = audio.current;
    if (!((powerOn&&!arrivalView?.returning)||roomIgniting||archivePulse) || !sound || !ctx || ctx.state !== 'running') return;
    const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .25), ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length);
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = noise; filter.type = 'bandpass'; filter.frequency.value = 2400; filter.Q.value = .7;
    const at = ctx.currentTime + (archivePulse?0:.08);
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(volume / 100 * .25, at + .006);
    gain.gain.exponentialRampToValueAtTime(.0001, at + .25);
    source.connect(filter); filter.connect(gain); gain.connect(ctx.destination); source.start(at);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    return () => { source.stop(); source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }, [powerOn, roomIgniting, archivePulse, arrivalView?.returning, sound, volume]);

  useEffect(() => () => { void audio.current?.close().catch(() => {}); audio.current = null; }, []);
  useEffect(() => { setImageReady(false); setImageError(false); }, [scene]);
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'ko';
    document.title = `${route.facility?(route.facility==='trade'?(en?'Trade centre':'무역센터'):(en?'Academy':'아카데미')):word(names[route.screen])} · STAM FREIGHT DIVISION`;
    const escape = (event: KeyboardEvent) => {
      if(route.screen==='division'){if(event.key==='Escape'&&!event.defaultPrevented&&destination.current&&!document.querySelector('dialog[open]')){event.preventDefault();cancel();}return;}
      if (event.key !== 'Escape' || event.defaultPrevented || isStation(route.screen) && route.screen !== 'map') return;
      if (document.querySelector('dialog[open]:not([data-inline])')) return;
      if (event.target instanceof Element && event.target.closest('select, input, textarea, video, [contenteditable]')) return;
      if (destination.current) { cancel(); return; }
      if(route.screen==='information'&&route.view){event.preventDefault();openArchive();return;}
      if (route.screen === 'map') return; // The chart owns Escape for hierarchical navigation.
      if (!isOverview) beginTravel(scene);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [route, cancel, en, scene, isOverview, motion, sound, volume]);

  useLayoutEffect(() => {
    const key=route.screen+(route.view??'');
    if (previousScreen.current === key) return;
    previousScreen.current = key;
    if(route.screen==='information')document.querySelector('.room-information')?.scrollTo({top:0});
    if(route.screen==='division'){document.getElementById('division-title')?.focus({preventScroll:true});}
    else if (route.screen === 'map') {
      document.getElementById('chart-title')?.focus({ preventScroll: true });
    } else if (isOverview && returnTarget.current && configuration.targets.some(target => target.id === returnTarget.current)) {
      document.getElementById(`space-marker-${returnTarget.current}`)?.focus({ preventScroll: true });
    } else heading.current?.focus({ preventScroll: true });
  }, [route.screen, route.view, isOverview, configuration, scene]);

  useEffect(()=>{
    if(!pilotAction||route.screen!=='mission')return;
    const selectors:Record<PilotAction,string>={ship:'.mission-preflight select[aria-label="함선"],.mission-preflight select[aria-label="Ship"]',partner:'.mission-preflight select[aria-label="운항 파트너"],.mission-preflight select[aria-label="Flight partner"]',missions:'.mission-intake',log:'.receipt-import button'};
    const focus=()=>{const node=document.querySelector<HTMLElement>(selectors[pilotAction]);if(!node)return;const disclosure=node.closest('details');if(disclosure)disclosure.open=true;node.tabIndex=node.tabIndex<0?-1:node.tabIndex;node.scrollIntoView({block:'center'});node.focus({preventScroll:true});setPilotAction(null);};
    focus();const observer=new MutationObserver(focus);observer.observe(document.querySelector('.space-main')!,{childList:true,subtree:true});return()=>observer.disconnect();
  },[pilotAction,route.screen,route.locale]);

  const tone = (confirmed = false) => {
    const ctx = audio.current;
    if (!sound || !ctx || ctx.state !== 'running' || performance.now() - lastTone.current < 140) return;
    lastTone.current = performance.now();
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(confirmed ? 740 : 520, ctx.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(confirmed ? 1080 : 690, ctx.currentTime + .07);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(volume / 100 * .12, ctx.currentTime + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + .11);
    oscillator.connect(gain); gain.connect(ctx.destination);
    oscillator.start(); oscillator.stop(ctx.currentTime + .12);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  };
  function openDivisionFacility(facility?:DivisionFacility,lobbyRoom?:LobbyRoom,tradeScope?:TradeScope){
    cancel();setConversation(null);
    location.hash=spaceHash({screen:'division',locale:route.locale,facility,lobbyRoom,tradeScope});
  }
  // Scene clicks use the same departure/arrival curtain as lounge and bridge.
  // Sidebar callbacks deliberately continue to call openDivisionFacility directly.
  function enterDivisionFacility(id?:DivisionFacility|'lounge'|'bridge'){
    if(destination.current)return;
    const screen=id==='lounge'||id==='bridge'?id:'division';
    const facility=id==='trade'||id==='guide-center'?id:undefined;
    const href=spaceHash({screen,facility,locale:route.locale});
    const returning=!id;
    const place=divisionFacilities.find(p=>p.id===(id??route.facility??route.screen));
    cancel();setConversation(null);
    if(!motion||!place){location.hash=href;return;}
    destination.current=screen;
    setPending({screen,kind:'short',returning,facilityTravel:true,focus:place.marker});
    timer.current=setTimeout(()=>{
      timer.current=null;
      arrivalDestination.current={screen,returning,focus:place.marker,facilityTravel:true,facility};
      location.hash=href;
    },returning?ignitionMs:departureMs);
  }
  function openArchive(view?:ArchiveView){
    if(archivePulseTimer.current!==null)clearTimeout(archivePulseTimer.current);
    if(motion){setArchivePulse(value=>value+1);archivePulseTimer.current=setTimeout(()=>{archivePulseTimer.current=null;setArchivePulse(0);},250);}else setArchivePulse(0);
    location.hash=spaceHash({...route,screen:'information',view});
  }
  const enter = (event: MouseEvent, screen: SpaceScreen, target?: SceneTarget,view?:ArchiveView) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if(screen==='division'&&(route.facility||route.screen==='lounge'||route.screen==='bridge')){enterDivisionFacility();return;}
    if(route.screen==='division'&&(screen==='lounge'||screen==='bridge')){enterDivisionFacility(screen);return;}

    if(screen==='information'&&route.screen==='information'){
      if(route.view===view)return;
      openArchive(view);return;
    }
    beginTravel(screen,target,view);
  };
  const enterShortcut=(event:MouseEvent,screen:SpaceScreen,view?:ArchiveView)=>{
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();cancel();
    setConversation(null);returnTarget.current=null;
    location.hash=spaceHash({screen,locale:route.locale,view});
  };
  function beginTravel(screen:SpaceScreen,target?:SceneTarget,view?:ArchiveView) {
    if (destination.current || route.screen === screen) return;
    cancel();
    returnTarget.current = target?.id ?? null;
    tone(true);
    if(screen==='division'||route.screen==='division'){
      setConversation(null);location.hash=spaceHash({...route,screen,view});return;
    }
    if (!motion || (target && (!imageReady || imageError))) {
      location.hash = spaceHash({ ...route, screen, view }); return;
    }
    destination.current = screen;
    const returning = isReturnTravel(route.screen,screen);
    const returnPlace = returning ? spaceConfig.scenes[screen as 'lounge'|'bridge'].targets.find(place=>place.to===route.screen) : undefined;
    // Normal sidebar, scene and text visits share one camera/ignition sequence.
    setConversation(null);
    setPending({ screen, kind: 'short', target: target ?? configuration.targets.find(place => place.to === screen), returning });
    setActive(target?.id ?? null);
    timer.current = setTimeout(() => {
      timer.current = null;
      if (destination.current) {
        arrivalDestination.current = {screen:destination.current,returning,focus:returnPlace?.focus??[50,50]};
        location.hash = spaceHash({ ...route, screen: destination.current, view });
      }
    }, returning?ignitionMs:departureMs);
  }
  const stopHoverTimer = () => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  const highlight = (id: string) => {
    stopHoverTimer(); hoveredTarget.current = id; setActive(id); tone();
  };
  const releaseHighlight = () => {
    stopHoverTimer();
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null;
      if (destination.current) return;
      const focused = document.activeElement;
      const keyboardTarget = focused instanceof HTMLElement && focused.matches(':focus-visible')
        ? focused.dataset.marker ?? focused.dataset.target ?? null : null;
      setActive(keyboardTarget ?? hoveredTarget.current);
    }, 140);
  };
  const leaveTarget = () => { hoveredTarget.current = null; releaseHighlight(); };
  const focusTarget = (id: string) => { setActive(id); tone(); releaseHighlight(); };
  const href = (screen: SpaceScreen,view?:ArchiveView) => spaceHash({ screen,locale:route.locale,view });
  // Existing console preview stays reachable by deep links and browser history.
  // It owns no production contract state. Room-sized 3D experiments are retired.
  const consoleOpen = isStation(route.screen);
  const detailView=consoleOpen||!!route.lobbyRoom||!!route.lesson||!['division','lounge','bridge'].includes(route.screen);
  const sidebarView=[route.screen,route.facility,route.lobbyRoom,route.lesson].join('/');
  const [sidebarOverride,setSidebarOverride]=useState<boolean|null>(null);
  useLayoutEffect(()=>{setSidebarOverride(null);},[sidebarView]);
  const sidebarCollapsed=sidebarOverride??detailView;
  const choosePartner=route.screen!=='mission'&&!flight.blocked&&(consoleOpen||route.screen==='bridge')&&needsPartnerChoice(flight.session);

  const captureFrame = import.meta.env.DEV && route.screen === scene && new URLSearchParams(location.search).get('capture') === 'frame';
  const approaching = pending?.kind === 'short';
  return <CompanionDock.Provider value={dock}><div data-sidebar-collapsed={sidebarCollapsed} data-console-shell={consoleOpen||undefined} className={`space-experience space-${scene}`} data-screen={route.screen} data-moving={approaching} data-entry={pending?.kind} data-facility-travel={pending?.facilityTravel||arrivalView?.facilityTravel||undefined} data-travel-direction={pending?.returning?'out':'in'} data-returning={powerOn&&arrivalView?.returning||undefined} style={{'--facility-focus-x':`${pending?.focus?.[0]??50}%`,'--facility-focus-y':`${pending?.focus?.[1]??50}%`,'--return-focus-x':`${arrivalView?.focus[0]??50}%`,'--return-focus-y':`${arrivalView?.focus[1]??50}%`} as CSSProperties} data-motion={motion} data-capture-frame={captureFrame || undefined}>
    <a className="skip-link" href="#space-navigation" onClick={event => {
      event.preventDefault(); Array.from(document.querySelectorAll<HTMLElement>('.shell-menu-control,.space-menu-toggle,.space-group-button')).find(element=>element.getClientRects().length)?.focus();
    }}>{en ? 'Skip to navigation' : '주요 메뉴로 건너뛰기'}</a>
    <ShellMaterial/>
    <header className="space-topbar">
      <div className="shell-brand-tools"><button type="button" className="shell-menu-control" aria-controls="facility-navigation" aria-expanded={!sidebarCollapsed}
        aria-label={sidebarCollapsed?(en?'Expand facilities menu':'시설 메뉴 펼치기'):(en?'Collapse facilities menu':'시설 메뉴 접기')}
        title={sidebarCollapsed?(en?'Expand facilities menu':'시설 메뉴 펼치기'):(en?'Collapse facilities menu':'시설 메뉴 접기')}
        onClick={()=>setSidebarOverride(!sidebarCollapsed)}><span aria-hidden="true">☰</span></button>
      <a className="room-brand" href={href('division')} onClick={event=>enter(event,'division')} aria-label={`STAM FREIGHT DIVISION · ${word(names.division)}`} >
        <img className="brand-emblem" src={logo} alt="" width="54" height="54" />
        <span className="brand-wordmark">STAM<small>FREIGHT DIVISION</small></span>
      </a>
      <CopilotStation dock={dock} flight={flight} locale={route.locale}/>
      </div>
      <div className="shell-control-bank">
        <PilotConnections receipts={flight.receipts} en={en} onLog={event=>{openMissionTool('log');enter(event,'mission');}}/>
        <a className="space-download" href={appDownload} target="_blank" rel="noopener noreferrer">{en ? 'Download app' : '앱 다운로드'}</a>
        <label className="space-language"><span className="sr-only">{en ? 'Display language' : '표시 언어'}</span><select aria-label={en ? 'Display language' : '표시 언어'} value={route.locale} onChange={event => {
          cancel();
          const next = { ...route, locale: event.target.value as Locale };
          const query=new URLSearchParams(location.hash.split('?')[1]);query.set('lang',next.locale);
          history.replaceState(null, '', `#/${next.screen}?${query}`);setRoute(next);window.dispatchEvent(new HashChangeEvent('hashchange'));
        }}><option value="ko">{en?'Korean':'한국어'}</option><option value="mix">{en?'Korean / English':'한/영'}</option><option value="en">English</option></select></label>
      </div>
    </header>

    <FlightReceiptReview flight={flight} locale={route.locale}/>
    <main className="space-main">
      {route.guidedVisit?<Suspense fallback={<p className="division-loading" role="status">{en?'Loading tour…':'둘러보기를 여는 중…'}</p>}><GuidedVisit fromDesk={!!route.fromDesk} en={en} motion={motion} sound={sound} volume={volume} onSound={changeSound} onComplete={finishVisit}/></Suspense>:route.screen==='division'?<Suspense fallback={<p className="division-loading" role="status">{en?'Loading freight division…':'운송사업부를 불러오고 있습니다…'}</p>}><>{route.facility?<FacilityLobby guideLesson={route.fromDesk?route.lesson:undefined} onIgnitionChange={setRoomIgniting} sound={sound} volume={volume} key={route.facility} motion={motion} navigationKey={facilityNavigationKey} facility={route.facility} locale={route.locale} room={route.lobbyRoom} tradeScope={route.tradeScope} initialShip={flight.session.draft.ship} onRoom={(room,scope)=>openDivisionFacility(route.facility,room,scope)} onExit={()=>enterDivisionFacility()}/>:<DivisionHub locale={route.locale} onFacility={enterDivisionFacility} onNavigate={(event,screen)=>enter(event,screen)}/>}</></Suspense>:choosePartner?<PartnerChoice locale={route.locale} onChoose={partner=>flight.change({...flight.session.draft,partner,partnerSelected:true,allowUpperBounds:false})}/>:consoleOpen ? <section className="persistent-console-content" aria-label={word(names[route.screen])}>
        {route.screen==='map'?<MapConsole flight={flight} locale={route.locale}/>:<ControlRoom flight={flight} contractsOpen={contractsOpen||flight.active} onContractsOpen={setContractsOpen}/>}
      </section> : isOverview ? <section className="space-overview" aria-labelledby="space-title" inert={!!conversation||undefined}>
        <div className="space-artwork" data-selected={!!active && !pending} onMouseLeave={leaveTarget} style={{ '--approach-ms': `${departureMs}ms`, '--zoom': spaceConfig.approachScale, '--focus-x': `${pending?.target?.focus[0] ?? 50}%`, '--focus-y': `${pending?.target?.focus[1] ?? 50}%` } as CSSProperties}>
          <div className="space-camera">
            <img key={scene} className="space-background" src={configuration.image} width="1672" height="941" alt={en ? (scene === 'lounge' ? 'Sunlit STAM lounge with a receptionist seated behind the welcome desk and the smiling Flight Guide standing in front of its right corner, boarding gate, information room and cinema.' : 'Orbital control centre with the operator on the left, navigator on the right, a central hologram and two empty user seats.') : (scene === 'lounge' ? '별도 접수 직원이 앉은 안내데스크 오른쪽 앞에 미소 지으며 서 있는 플라이트 가이드, 탑승 게이트, 정보실과 영상관의 밝은 STAM 라운지' : '왼쪽 오퍼레이터와 오른쪽 항해사, 중앙 홀로그램과 두 빈 사용자 좌석이 있는 우주 관제센터')} fetchPriority="high" onLoad={() => setImageReady(true)} onError={() => setImageError(true)} />
            {scene === 'bridge' && <svg className="bridge-background-patches" viewBox="0 0 1672 941" aria-hidden="true">
              <defs><filter id="bridge-patch-feather"><feGaussianBlur stdDeviation="5" /></filter><mask id="bridge-patch-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1672" height="941">
                {bridgePatches.map((p,i)=><rect key={i} x={p.x} y={p.y} width={p.width} height={p.height} rx={p.radius} fill="white" filter="url(#bridge-patch-feather)"/>)}
              </mask></defs><image href={cleanPlate} width="1672" height="941" mask="url(#bridge-patch-mask)"/>
            </svg>}
            {scene === 'lounge' && <div className="space-person space-standing-director" style={guidePlacement} aria-hidden="true"><img src={standingDirector} alt="" width="887" height="1774" /></div>}
            <svg className="space-spotlight" viewBox="0 0 1672 941" aria-hidden="true">
              <defs>
                <filter id="space-block-feather" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" /></filter>
                <mask id="space-block-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1672" height="941">
                  <rect width="1672" height="941" fill="white" />
                  {selectedTarget && <path className="space-selected-region" d={selectedTarget.contour} fill="black" fillRule="evenodd" filter="url(#space-block-feather)" />}
                  {selectedTarget?.id === 'desk' && <image href={standingDirector} x={1672*loungeGuide.x/100-941*loungeGuide.height/400} y={941*loungeGuide.y/100} width={941*loungeGuide.height/200} height={941*loungeGuide.height/100} style={{filter:"brightness(0)"}}/>}
                </mask>
              </defs>
              <rect className="space-surround-shade" width="1672" height="941" mask="url(#space-block-mask)" />
            </svg>
            <svg className="space-segments" viewBox="0 0 1672 941" aria-hidden="true">
              {configuration.targets.map(target => <a key={target.id} href={href(target.to)} tabIndex={-1} onClick={event => enter(event, target.to, target)} onMouseEnter={() => highlight(target.id)} onMouseLeave={leaveTarget}>
                <path d={target.contour} fillRule="evenodd" />
              </a>)}

            </svg>
          </div>
          <header className="space-intro space-location-heading">
            <p>{scene==='lounge'?'STAM / ARRIVALS':'STAM / COMMAND'}</p>
            <h1 id="space-title" ref={heading} tabIndex={-1}>{word(names[scene])}</h1>
            <span>{scene==='lounge'?(en?'Welcome · Resources · Boarding':'안내 · 자료 탐색 · 탑승 준비'):(en?'Missions · Routes · Flight operations':'미션 준비 · 항로 탐색 · 운항 관리')}</span>
          </header>
          {scene === 'bridge' && <div className="bridge-partners">
              <div className="space-person space-bridge-operator" style={{left:`${bridgePartners.operator.x}%`,top:`${bridgePartners.operator.y}%`,height:`${bridgePartners.operator.height}%`}} aria-hidden="true"><img src={bridgeOperator} alt="" width="887" height="1774" /></div>
              <div className="space-person space-bridge-navigator" style={{left:`${bridgePartners.navigator.x}%`,top:`${bridgePartners.navigator.y}%`,height:`${bridgePartners.navigator.height}%`}} aria-hidden="true"><img src={bridgeNavigator} alt="" width="887" height="1774" /></div>
              <span className="bridge-partner-name operator-name">{en ? 'Bridge operator' : '브리지 오퍼레이터'}</span>
              <span className="bridge-partner-name navigator-name">{en ? 'Senior navigator' : '수석 항해사'}</span>
          </div>}
          {scene === 'lounge' && <span className="director-partner-name" style={{left:guidePlacement.left,top:`calc(${loungeGuide.y+loungeGuide.height}% + 2px)`}}>{word(partnerDialogue.director.name)}</span>}
          {(scene==='lounge'?['director'] as const:['operator','navigator'] as const).map(id=>{
            const at=id==='director'?loungeGuide:bridgePartners[id];
            return <button key={id} type="button" className="partner-hit" data-partner={id}
              style={{left:`${at.x}%`,top:`${at.y}%`,height:`${at.height}%`}}
              aria-label={en?`Talk to ${partnerDialogue[id].name[1]}`:`${partnerDialogue[id].name[0]}와 대화`}
              aria-haspopup="dialog" disabled={!!pending||route.screen==='map'}
              onClick={event=>{event.currentTarget.focus();cancel();setActive(null);tone(true);setConversation({partner:id,variant:greetingVisits.current[id]++,origin:event.currentTarget});}}/>;
          })}
          <div className="space-markers" inert={!!pending}>
            {configuration.targets.map(target => <a key={target.id} id={`space-marker-${target.id}`} className={`space-marker ${active === target.id ? 'is-lit' : ''}`} data-marker={target.id}
              aria-label={`${word(target.label)} · ${word(target.detail)}`} href={href(target.to)} style={{ left: `${target.marker[0]}%`, top: `${target.marker[1]}%` }}
              onClick={event => enter(event, target.to, target)} onMouseEnter={() => highlight(target.id)} onMouseLeave={leaveTarget} onFocus={() => focusTarget(target.id)} onBlur={releaseHighlight}>
              <svg className="space-marker-glyph" viewBox="0 0 40 40" aria-hidden="true">
                <circle className="marker-disc" cx="20" cy="20" r="15.5" />
                <circle className="marker-inner" cx="20" cy="20" r="10.5" />
                <path className="marker-ticks" d="M20 1v4M39 20h-4M20 39v-4M1 20h4" />
                <circle className="marker-core" cx="20" cy="20" r="3" />
              </svg>
            </a>)}
          </div>
          <div className="space-vignette" />
          <svg className="space-leaders" viewBox="0 0 1672 941" aria-hidden="true">
            <defs><marker id="space-direction" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M 1 1 L 7 4 L 1 7" /></marker></defs>
            {configuration.targets.map(target => {
              const points = `${target.marker[0]*16.72},${target.marker[1]*9.41} ${target.x*16.72},${(target.marker[1]+4)*9.41} ${target.x*16.72},${(target.y-2)*9.41}`;
              return <g key={target.id} data-lit={active === target.id}>
                <polyline className="leader-underlay" points={points} />
                <polyline points={points} />
              </g>;
            })}
          </svg>
          <div className="space-labels" inert={!!pending}>
            {configuration.targets.map(target => <a key={target.id} className={`space-target ${active === target.id ? 'is-lit' : ''}`} data-target={target.id}
              href={href(target.to)} style={{ left: `${target.x}%`, top: `${target.y}%` }}
              onClick={event => enter(event, target.to, target)} onMouseEnter={() => highlight(target.id)} onMouseLeave={leaveTarget} onFocus={() => focusTarget(target.id)} onBlur={releaseHighlight}>
              <span className="space-target-text"><strong>{word(target.label)}</strong><span>{word(target.detail)}</span></span>
            </a>)}
          </div>
          {imageError && <p className="space-image-error" role="alert">{en ? 'The scene could not load. Use the shortcuts.' : '전경을 불러오지 못했습니다. 바로가기를 이용해주세요.'}</p>}
        </div>
        <div className="space-scene-note"><span>{scene === 'lounge' ? 'STAM / WELCOME ABOARD' : 'STAM / ORBITAL FREIGHT DIVISION'}</span><p>{en ? 'Select a location, or use the shortcuts.' : '공간 속 대상을 선택하거나 바로가기를 이용하세요.'}</p></div>
      </section> : <section className={`space-room room-${route.screen}`} aria-labelledby="space-title">
        <div className="space-room-background" style={{ backgroundImage: `url(${route.screen==='guide'?receptionPlate:configuration.image})` }} aria-hidden="true" />
        <header className="space-room-heading"><div><p>STAM LOUNGE / {route.screen.toUpperCase()}</p><h1 id="space-title" ref={heading} tabIndex={-1}>{route.view==='missions'?(en?'Mission catalogue':'미션 자료'):word(names[route.screen])}</h1></div></header>
        {route.screen === 'service' && <ServiceCenter locale={route.locale} view={route.serviceView} flight={flight} cloud={cloud}/>}
        {route.screen === 'information' && !route.view && <div className="space-information room-reference-library">
          <p>{en ? 'Prepare your next run. Browse mission conditions, cargo rules and source data.' : '다음 운송을 준비하세요. 미션 조건과 화물 적재 규칙, 자료 출처를 한곳에서 확인합니다.'}</p>
          {[
            [en?'Mission catalogue':'미션 자료',en?'Compare mission rewards and cargo conditions. SCMDB comes first; Wiki fills missing information.':'SCMDB를 우선하고, 부족한 정보는 위키로 보충한 미션 자료입니다.',href('information','missions'),'mission','MISSION ARCHIVE'],
            [en?'Ships':'함선 자료',en?'Cargo grids, capacity and factory flight performance.':'함선 구성·적재 용량·구역·기본 성능을 확인합니다.',href('information','ships'),'map','SHIP ARCHIVE'],
            [en?'Cargo':'화물 자료',en?'Cargo names, catalogue container limits and related missions.':'화물 품목·목록 상자 규격·관련 미션을 확인합니다.',href('information','cargo'),'mission','CARGO ARCHIVE'],
            [en?'Freight manual':'운송 이용안내',en?'Check ship preparation, contract intake, routes and cargo rules.':'함선 준비부터 계약 입력·항로 계산·화물 적재까지 확인합니다.',`#/service?lang=${route.locale}&section=manual`,'operations','FLIGHT MANUAL'],
            [en?'SCMDB source':'SCMDB 원본 자료',en?'Visit the source database for ships, missions and game data.':'함선·미션·게임 데이터의 원본 출처를 확인합니다.','https://scmdb.dev/','map','SOURCE DATABASE'],
          ].map(([title,description,link,icon,code])=><a key={code} href={link} target={code==='FLIGHT MANUAL'||code?.endsWith('ARCHIVE')?undefined:'_blank'} rel={code==='FLIGHT MANUAL'||code?.endsWith('ARCHIVE')?undefined:'noopener noreferrer'} onClick={code?.endsWith('ARCHIVE')?event=>enter(event,'information',undefined,code==='SHIP ARCHIVE'?'ships':code==='CARGO ARCHIVE'?'cargo':'missions'):undefined}><div className="room-card-symbol"><InterfaceGlyph kind={icon as 'mission'|'map'|'operations'}/><small>{code}</small></div><h2>{title}</h2><p>{description}</p><span>{en?'Open reference':'자료 열기'} {code==='FLIGHT MANUAL'||code?.endsWith('ARCHIVE')?'→':'↗'}</span></a>)}<p className="room-reference-sources">{en?'Sources: ':'자료 출처: '}<a href="https://scmdb.dev/" target="_blank" rel="noopener noreferrer">SCMDB</a> · <a href="https://api.star-citizen.wiki/missions" target="_blank" rel="noopener noreferrer">Star Citizen Wiki ↗</a></p>
        </div>}
        {route.screen==='information'&&route.view==='missions'&&<ArchiveBoundary en={en}><Suspense fallback={<p className="archive-load-state" role="status">{en?'Loading mission reference…':'미션 자료를 불러오고 있습니다.'}</p>}><MissionArchive locale={route.locale}/></Suspense></ArchiveBoundary>}
        {route.screen==='information'&&(route.view==='ships'||route.view==='cargo')&&<ArchiveBoundary en={en}><Suspense fallback={<p role="status">{en?'Loading reference…':'자료를 불러오는 중…'}</p>}><FreightArchive locale={route.locale} view={route.view}/></Suspense></ArchiveBoundary>}
        {route.screen==='guide' && <div className="reception-content">
          <ReceptionPortrait name={word(partnerDialogue.director.name)}/>
          <nav aria-label={word(names.guide)}>
            <a href={spaceHash({...route,guidedVisit:true,fromDesk:true})}>{en?'Tour with the guide':'가이드와 둘러보기'}</a>
            <a href={href('mission')}>{en?'Prepare a haul':'운송 준비'}</a>
            <a href={href('information')}>{word(names.information)}</a>
            <a href={href('lounge')}>{en?'Return to lounge':'라운지로 돌아가기'}</a>
          </nav>
        </div>}
        {route.screen==='cinema' && <FleetCinema english={en}/>}
      </section>}
      <aside id="facility-navigation" className="space-sidebar" aria-label={en?'Space navigation':'공간 메뉴'}>
        <PilotDesk flight={flight} locale={route.locale} onAction={(action,event)=>{openMissionTool(action);enter(event,'mission');}}/>
        <SpaceNavigation facility={route.facility} lobbyRoom={route.lobbyRoom} onFacility={(event,facility,room)=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();setFacilityNavigationKey(key=>key+1);openDivisionFacility(facility,room);}} screen={route.screen} locale={route.locale} view={route.view} pending={!!pending&&!pending.facilityTravel} href={href} onNavigate={enterShortcut}/>
      <details className="space-settings"><summary>{en ? 'Sound & motion' : '소리·연출'}</summary><div>
        <button aria-pressed={sound} onClick={() => changeSound(!sound)}>{en ? `Sound ${sound ? 'on' : 'off'}` : `효과음 ${sound ? '켜짐' : '꺼짐'}`}</button>
        <label>{en ? 'Volume' : '음량'}<input aria-label={en ? 'Effect volume' : '효과음 크기'} type="range" min="0" max="50" value={volume} onChange={event => setVolume(Number(event.target.value))} /></label>
        <button aria-pressed={motion} onClick={() => { setMotion(!motion); cancel(); }}>{en ? `Transitions ${motion ? 'on' : 'off'}` : `이동 연출 ${motion ? '켜짐' : '꺼짐'}`}</button>
      </div></details>
      </aside>
      {cloud.status==='review'&&route.screen!=='service'&&<div className="flight-cloud-notice" role="status"><a href={`#/service?lang=${route.locale}&section=account`}>{en?'Account flight available · Compare and continue':'계정 운항이 있습니다 · 비교하고 이어하기'} →</a></div>}
      {!!archivePulse&&<div key={archivePulse} className="archive-view-pulse" aria-hidden="true"><img src={archivePlasma} alt=""/></div>}
      <ConsoleArrival departing={approaching} powerOn={powerOn} returning={!!(pending?.returning||arrivalView?.returning)} departureMs={departureMs} ignitionMs={ignitionMs}/>
    </main>

    {route.lesson&&!route.fromDesk&&<Suspense fallback={<p role="status">{en?'Opening the professor’s tutorial…':'교수님의 수업을 여는 중…'}</p>}>
      <ProfessorLesson sound={sound} volume={volume} key={route.lesson} topic={route.lesson} locale={route.locale} motion={motion}
        onClose={()=>openDivisionFacility('guide-center')}
        onTour={()=>{location.hash=spaceHash({screen:'guide',guidedVisit:true,locale:route.locale});}}
        onTopic={topic=>{if(topic==='trade'||topic==='practice')location.hash=spaceHash({screen:'division',facility:'guide-center',lesson:topic,locale:route.locale});}}
        onNavigate={(screen,serviceView,view)=>{location.hash=spaceHash({screen,serviceView,view,locale:route.locale});}}/>
    </Suspense>}
    {conversation && <PartnerConversation key={conversation.partner} sound={sound} volume={volume} navigate={destination=>{location.hash=spaceHash({...destination,locale:route.locale});}} partner={conversation.partner} variant={conversation.variant} origin={conversation.origin} motion={motion} en={en} onClose={()=>setConversation(null)}/>}
    <footer className="space-footer" aria-hidden="true" />
  </div>
  </CompanionDock.Provider>;
}
