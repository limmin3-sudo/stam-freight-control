import {useEffect, useState} from 'react';
import {translateError} from '../../../i18n.mjs';
import {missingStopPrompt, placeName, routeReady, type Draft, type Job} from './mission-trial';
import type {FlightPlan} from './flight-types';

type Preview = {request:string; plan?:FlightPlan; error?:string};

type Props = {jobs:Job[]; draft:Draft; en:boolean; locked:boolean; open:(jobs:Job[])=>void};
export function ReceivedFreightRoute({jobs, draft, en, locked, open}:Props) {
  const ready = jobs.filter(routeReady);
  const pending = jobs.filter(job => !routeReady(job));
  // A live snapshot also changes for unrelated log lines. Only restart the
  // planner when its inputs change. The preview never edits the flight draft.
  const request = ready.length ? JSON.stringify({
    jobs:ready.map(({id,title,shipments,mission,observedStops,state,pay,reservations,rewardUnknown}) =>
      ({id,title,shipments,mission,observedStops,state,pay,reservations,rewardUnknown})),
    start:draft.start, ship:draft.ship, customShip:draft.customShip,
    locationEdits:draft.locationEdits, partner:'operator'
  }) : '';
  const [result,setResult] = useState<Preview>();
  useEffect(() => {
    if (!request) return;
    let active = true;
    let worker:Worker | undefined;
    function finish(data:{plan?:FlightPlan;error?:string}) {
      if (active) setResult({request,...data});
      worker?.terminate();
    }
    const timer = window.setTimeout(() => {
      try {
        worker = new Worker(new URL('./flight.worker.mjs', import.meta.url), {type:'module'});
        worker.onmessage = ({data}) => finish(data);
        worker.onerror = () => finish({error:'항로를 계산하지 못했습니다.'});
        worker.postMessage({draft:JSON.parse(request), context:{mode:'simple'}});
      } catch { finish({error:'항로를 계산하지 못했습니다.'}); }
    }, 150);
    return () => { active = false; window.clearTimeout(timer); worker?.terminate(); };
  }, [request]);
  const current = request && result?.request === request ? result : undefined;
  const where = (id:string) => placeName(id,en?1:0);
  return <section className="received-freight-route" data-received-route aria-labelledby="received-route-title">
    <h2 id="received-route-title">{en?'Received freight route':'수신 계약 자동 경로'}</h2>
    {ready.length>0 && <p>{en?`Planning from ${where(draft.start)} · ${ready.length} contracts`:`설정 출발지 ${where(draft.start)} · 운송 계약 ${ready.length}건`}</p>}
    {request && !current && <p role="status">{en?'Calculating visit order…':'방문 순서 계산 중…'}</p>}
    {current?.error && <p role="alert">{translateError(current.error,en,'Could not calculate the received freight route.')}</p>}
    {current?.plan && <ol aria-label={en?'Visit order':'방문 순서'}>{current.plan.visits.map((visit,i) => {
      const roles = new Set(visit.events.map(event => event.type));
      const tasks = [roles.has('pickup') && (en?'Pickup':'수거'), roles.has('delivery') && (en?'Delivery':'배송')].filter(Boolean);
      return <li key={i} data-route-stop={visit.locationId}><b>{where(visit.locationId)}</b> · {tasks.join(' / ') || (en?'Departure':'출발')}</li>;
    })}</ol>}
    {current?.plan && draft.jobs.every(selected=>ready.some(job=>job.id===selected.id)) &&
      <button type="button" disabled={locked} onClick={()=>open(ready)}>{en?'Open this route on the map':'이 경로를 지도에서 열기'}</button>}
    {pending.length>0 && <details><summary>{en?`Awaiting stops · ${pending.length} contracts`:`거점 확인 대기 · ${pending.length}건`}</summary><ul>
      {pending.map(job => <li key={job.id}><b>{job.title[en?1:0]}</b> · {missingStopPrompt(job,en)}</li>)}
    </ul></details>}
  </section>;
}
