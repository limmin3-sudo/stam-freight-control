import {contractReadAssist} from './read-assist.mjs';
import {contractScreens} from './contract-screens.mjs';
import {createCompanionState} from './companion-state.mjs';
import {fixedStationLocator,orbitalArrivalTrack,hangarRequestContext,nearbyStation,validStationFrames,terminusPosition} from './atc-stations.mjs';
import {passageMotion} from './passage-motion.mjs';
import jumpLinks from '../../data/navigation-jumps.json' with {type:'json'};
import {createShipTrack} from './ship-track.mjs';
import {flightGuidance,gaslightOrigin,positionSample,quantumMotion} from './flight-guidance.mjs';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {LogEvidence} from './state.mjs';
import {ReadOnlyLog} from './reader-node.mjs';
import names from '../../data/navigation-names.json' with {type:'json'};
import {calculatedApproach} from './navigation.mjs';
import {locationIndex} from './locations.mjs';
import {webFiles,root,mime} from '../../scripts/web-files.mjs';
import path from 'node:path';
export const logServiceFiles=async()=> (await webFiles()).map(n=>new URL('../../'+n,import.meta.url));
export const PUBLIC_SITE_ORIGIN='https://limmin3-sudo.github.io';
const transient = new Set(['ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'file-changed-during-read']);
const shipNames=new Map();
const shipById=new Map(names.ships.map(ship=>[ship.id,ship]));
const shipKey=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
for(const ship of names.ships){
  for(const value of [ship.name,ship.model,...ship.aliases]){
    const key=shipKey(value);
    if(!shipNames.has(key))shipNames.set(key,ship);
    else if(shipNames.get(key)?.id!==ship.id)shipNames.set(key,null);
  }
}

for(const ship of names.ships)shipNames.set(shipKey(ship.name),ship);
// A ship's local comms membership is corroborated by the cockpit HUD before speaking.
export function hangarReceiptAt(line){
  const m=/^<([^>]{16,35})>\s+\[Notice\]\s+<SHUDEvent_OnNotification> Added notification "(?:격납고 요청 완료|Hangar Request Complete(?:d)?)\s*(?::|")/i.exec(line);
  return m?Date.parse(m[1])||0:0;
}
export function flightChannel(line, current){
  if(line.includes('[Trace] @session:'))return null;
  const prefix='<SHUDEvent_OnNotification> Added notification "';
  const start=line.indexOf(prefix);
  if(start<0)return current;
  const message=line.slice(start+prefix.length).trim();
  const ko=/^당신(?:은|이) 채널 '([^'\r\n]{1,150})'(?:에 참여했습니다|(을|를) 떠났습니다)(?=[."\s]|$)/.exec(message);
  const en=/^You (?:have )?(joined|left) (?:the )?channel ['"]([^"\r\n]{1,150}?\s+:\s+[^'"\r\n:]{1,60})['"]/i.exec(message);
  if(!ko&&!en)return current;
  const channel=ko?ko[1]:en[2];
  const fields=/^([^:]{1,80})\s+:\s+([^:\r\n]{1,60})$/.exec(channel);
  if(!fields)return current;
  const model=shipNames.get(shipKey(fields[1]));
  if(!model)return current;
  const key=(model.name==='Origin M80'?'origin-m80':model.id)+'/'+createHash('sha256').update(channel).digest('hex').slice(0,16);
  return (ko?ko[2]:en[1].toLowerCase()==='left')?(current===key?null:current):key;
}

// Local test service. It never accepts file paths over HTTP and never writes game files.
export async function startLogService({ file, port = 0, intervalMs = 250, webBundle = null, webUpdateStatus = null, apiOnly = false, screenBundle = null, readFlightMap = null, previewConsole = null, onReadNotice, onSnapshot, timingReview } = {}) {
  if (typeof file !== 'string' || !file || !/\.log$/i.test(file)) throw new Error('select-log-file');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('invalid-port');
  if (!Number.isInteger(intervalMs) || intervalMs < 20 || intervalMs > 10_000) throw new Error('invalid-interval');
  const token = randomBytes(32).toString('hex');
  const commandWaiters=new Set();
  const companion=createCompanionState({onCommand:()=>{for(const wake of commandWaiters)wake();}}),assist=contractReadAssist(onReadNotice),screens=contractScreens(assist.feedback,onReadNotice);
  const allowed=new Set(apiOnly?[]:await webFiles());
  // Load once locally; failure leaves allocation unresolved without stopping logs.
  const chartPoints=new Map();
  const locateStation=fixedStationLocator();
  let ports=[], locations = null, station = null, shipTrack=createShipTrack(null);
  try {
    const atlas=JSON.parse(await readFile(new URL('../../data/log-location-index.json',import.meta.url),'utf8'));
    for(const point of atlas.locations){if(point.id){const key=point.system+':'+point.id;chartPoints.set(key,chartPoints.has(key)?null:point);}}
    ports=atlas.locations.filter(p=>p.name==='Gaslight'||p.name==='Port Tressler'||p.name==='Ruin Station');
    shipTrack=createShipTrack(atlas);locations=locationIndex(atlas);station=gaslightOrigin(atlas);
  } catch {}
  const evidence = new LogEvidence({locations});
  let timer, busy = false, stopped = false, paused = false, fatal = false;
  let phase = 'starting', revision = 0, dirty = false, lastReadAt = null, lastChangeAt = null, lastError = null;
  let contractCount=0,lastSnapshotReadAt=null;
  const orbit=orbitalArrivalTrack();
  let terminusFix=null;
  let scope=null,playerPosition=null,stationFix=null,stationAt=0,mixed=false;
  const guidance=flightGuidance();
  const motion=quantumMotion(),passages=passageMotion(chartPoints,jumpLinks);
  let published = JSON.stringify({ revision, snapshot: evidence.snapshot() });
  const atcContext=hangarRequestContext(),plannedApproach=calculatedApproach(chartPoints);
  let atcReceipt=null,hangarSample=null;
  const monitoringSince=Date.now();
  const reader = new ReadOnlyLog(file, {
    onLine: (line, n) => {
      const resetChannel=line.includes('[Trace] @session:');
      if(resetChannel){cockpitLeave=null;atcReceipt=null;atcContext.clear();hangarSample=null;}
      if(resetChannel)plannedApproach.reset();
      if(resetChannel||line.includes('[CIG] build_version[')||line.includes('<AccountLoginCharacterStatus_Character>'))passages.reset();
      plannedApproach.observe(line);
      const receipt=hangarReceiptAt(line);
      if(receipt>=monitoringSince&&(!atcReceipt||receipt>atcReceipt.at))atcReceipt={at:receipt,direction:atcContext.direction(receipt)};
      const nextChannel=flightChannel(line,cockpitChannel);
      if(nextChannel!==cockpitChannel){
        const stamp=/^<([^>]{16,35})>/.exec(line);
        const at=stamp?Date.parse(stamp[1])||0:0;
        if(!resetChannel&&cockpitChannel&&!nextChannel&&at)cockpitLeave={channel:cockpitChannel,at};
        cockpitJoinedAt=nextChannel&&at>=monitoringSince?at:0;
        atcReceipt=null;
        atcContext.clear();orbit.reset();passages.reset();hangarSample=null;
        cockpitChannel=nextChannel;
      }
      if(nextChannel && !resetChannel)passages.observeLog(line,nextChannel);
      const before = evidence.events.size;
      const parsed = evidence.ingest(line, { input: 'live-log', generation: reader.generation, line: n });
      dirty ||= parsed || evidence.events.size !== before;
    },
    onInvalid: code => { evidence.note(code); dirty = true; },
    onReset: () => { plannedApproach.reset();atcReceipt=null;atcContext.clear();hangarSample=null;cockpitLeave=null;cockpitChannel=null;cockpitJoinedAt=0;timings.clear();shipTrack.reset();motion.reset();orbit.reset();passages.reset();scope=playerPosition=stationFix=terminusFix=null;stationAt=0;evidence.note('log-generation-changed'); dirty = true; },
  });
  let cockpitChannel=null,cockpitJoinedAt=0,cockpitLeave=null;
  // Include unsupported-format diagnostics even when a line emits no event.
  const originalNote = evidence.note.bind(evidence);
  evidence.note = code => { originalNote(code); dirty = true; };
  function schedule(ms) {
    clearTimeout(timer);
    if (!stopped && !paused && !fatal) timer = setTimeout(tick, ms);
  }
  async function tick() {
    if (busy || stopped || paused || fatal) return;
    busy = true;
    let next = intervalMs;
    try {
      const progress = await reader.poll();
      lastReadAt = new Date().toISOString();
      lastError = null;
      phase = paused ? 'paused' : progress.backlog ? 'catching-up' : 'watching';
      if (progress.backlog) next = 0; // Yield between bounded chunks, not one blocking full-file read.
      if (!progress.backlog && dirty) {
        const snapshot=evidence.snapshot();
        const nextScope=snapshot.navigation.scopes.find(s=>s.input==='live-log'&&s.generation===reader.generation);
        mixed=snapshot.identity.mixedPlayers;
        // Passage endpoints have already been applied in file order, including the initial backlog.
        if(mixed)passages.reset();
        if(mixed||scope?.sessionAt!==nextScope?.sessionAt){timings.clear();shipTrack.reset();motion.reset();orbit.reset();playerPosition=stationFix=terminusFix=null;stationAt=0;}
        scope=mixed?null:nextScope;
        const candidate = JSON.stringify({ revision: revision + 1, snapshot });
        if (Buffer.byteLength(candidate) > 8 * 1024 * 1024) throw new Error('snapshot-limit');
        published = candidate;contractCount=snapshot.contracts.length;
        revision++;
        onSnapshot?.(snapshot,revision);
        dirty = false;
        lastChangeAt = new Date().toISOString();
      }
    } catch (error) {
      const code = error.code || error.message;
      lastError = /^[A-Za-z_-]+$/.test(code) ? code : 'read-error';
      if (transient.has(code)) { phase = 'waiting-file'; next = 1000; }
      else { fatal = true; phase = 'error'; }
      // Keep only the last successfully published snapshot; no partial/error state promotion.
    } finally {
      busy = false;
      schedule(next);
    }
  }
  const mapWaiters=new Set(),timings=new Map();
  function notePaint(surface,at,shown){
    const sample=timings.get(at);
    if(sample&&sample[surface]===undefined&&Number.isSafeInteger(shown)&&shown>=sample.accepted&&shown<=Date.now()+2){
      sample[surface]=shown;timingReview?.paint(surface,at,shown);
    }
  }
  function acceptPosition(fix){
    if(!fix||!scope||mixed||paused||phase!=='watching'||fix.at<Date.parse(scope.sessionAt))return false;
    if(fix.at>=stationAt&&(fix.stationFrames?.length||fix.p5l2)){
      terminusFix=terminusPosition(fix.stationFrames,fix.at,scope.build);
      stationAt=fix.at;stationFix=nearbyStation(fix,scope.build);
    }
    const previous=playerPosition;
    motion.observe(fix);
    shipTrack.observe(fix,scope.build,motion.latest());playerPosition=fix;
    if(cockpitChannel&&scope.build==='13220821')passages.observe(shipTrack.snapshot(),fix,motion.latest());
    if(!timings.has(fix.at)){
      const accepted=Date.now();timings.set(fix.at,{at:fix.at,accepted});
      timingReview?.accepted(fix.at,accepted,previous?.frame===fix.frame?previous.xyz.some((v,i)=>v!==fix.xyz[i]):null);
      if(timings.size>1200)timings.delete(timings.keys().next().value);
    }
    for(const wake of mapWaiters)wake();
    return true;
  }
  function status() {
    const ship=!mixed&&scope&&!paused&&phase==='watching'?shipTrack.snapshot():null;
    const routeOrigin=ship?.system&&Date.now()-ship.at<=4000?{at:ship.at,system:ship.system,xyz:ship.xyz,session:[scope.generation,scope.sessionAt].join('/')}:null;
    const map=readFlightMap?.();
    const session=scope?[scope.generation,scope.sessionAt].join('/'):null;
    const id=cockpitChannel?.split('/')[0];
    const model=id==='origin-m80'?shipNames.get('origin m80'):shipById.get(id);
    const localPilot=!!model&&scope?.ship?.name&&[model.name,model.model,...model.aliases].some(alias=>shipKey(alias)===shipKey(scope.ship.name));
    const boarded=!!model&&!mixed&&!paused&&phase==='watching'&&session&&(localPilot||(map?.session===session&&!map.demo&&map.boarded===cockpitChannel&&Date.now()-map.received<5000))
      ?{name:model.name,ko:model.ko,key:session+'/'+cockpitChannel}:null;
    return { boarded,protocol: 1, capabilities:{display:2,commands:1,flightVoice:1,copilot:1,navigator:1,tradeActions:1,tradeStart:1,inbox:1}, webUpdate:webUpdateStatus?.() || null, phase: paused && !fatal ? 'paused' : phase, revision, lastReadAt, lastChangeAt,
      screenArmed:assist.armed(),contractCount,lastSnapshotReadAt,lastError,playerPosition,routeOrigin, generation: reader.generation, bytesRead: reader.offset, linesRead: evidence.lines,
      gameIntegrationVerified: false, planningAllowed: false };
  }
  let origin;
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json') => {
      // Release stamping changes the import map. Hash the served map, not an old bundled page.
      const map=type.startsWith('text/html')?String(body).match(/<script\s+type="importmap"[^>]*>([\s\S]*?)<\/script>/):null;
      const embeddedDocument=/^\/(?:guide|patch-notes|download)\.html(?:\?|$)/.test(req.url||'');
      const importPolicy=map?"'sha256-"+createHash('sha256').update(map[1]).digest('base64')+"'":'';
      res.writeHead(code, { ...(req.headers.origin===PUBLIC_SITE_ORIGIN&&/^\/api\/(?:status|snapshot|pair|display|screens|commands)(?:\?|$)/.test(req.url||'')?{'Access-Control-Allow-Origin':PUBLIC_SITE_ORIGIN,'Vary':'Origin','Access-Control-Allow-Methods':/^\/api\/screens(?:\?|$)/.test(req.url||'')?'GET, POST':/^\/api\/display(?:\?|$)/.test(req.url||'')?'POST':'GET','Access-Control-Allow-Headers':/^\/api\/pair(?:\?|$)/.test(req.url||'')?'X-STAM-Client':/^\/api\/(?:display|screens)(?:\?|$)/.test(req.url||'')?'Authorization, Content-Type':'Authorization','Access-Control-Allow-Private-Network':'true','Access-Control-Max-Age':'600'}:{}), 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Frame-Options': embeddedDocument?'SAMEORIGIN':'DENY',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net "+importPolicy+" https://www.gstatic.com https://apis.google.com; worker-src 'self' blob: https://cdn.jsdelivr.net; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self' "+(previewConsole&&req.url?.startsWith('/console/')?'https://api.uexcorp.uk ':'')+"https://cdn.jsdelivr.net https://tessdata.projectnaptha.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.googleapis.com https://stam-freight-control.firebaseapp.com https://raw.githubusercontent.com; frame-src 'self' https://stam-freight-control.firebaseapp.com https://accounts.google.com; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors "+(embeddedDocument?"'self'":"'none'") });
      res.end(body);
    };
    try {
      const url = new URL(req.url, origin), publicRead=req.headers.origin===PUBLIC_SITE_ORIGIN&&(['/api/status','/api/snapshot','/api/pair','/api/commands'].includes(url.pathname)&&['GET','OPTIONS'].includes(req.method)||url.pathname==='/api/display'&&['POST','OPTIONS'].includes(req.method)||url.pathname==='/api/screens'&&['GET','POST','OPTIONS'].includes(req.method));
      if(req.headers.host!==new URL(origin).host||(!publicRead&&((req.headers.origin&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))))){send(403,'{"error":"origin-denied"}');return;}
      if(req.method==='OPTIONS'){
        const requestedHeaders=String(req.headers['access-control-request-headers']||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
        if(!publicRead||!(url.pathname==='/api/screens'?['GET','POST']:[url.pathname==='/api/display'?'POST':'GET']).includes(req.headers['access-control-request-method'])||requestedHeaders.some(h=>!(url.pathname==='/api/pair'?['x-stam-client']:['/api/display','/api/screens'].includes(url.pathname)?['authorization','content-type']:['authorization']).includes(h))){send(403,'{"error":"preflight-denied"}');return;}
        send(204,'');return;
      }
      if(url.pathname==='/api/pair'){
        const localPreview = previewConsole && req.headers['sec-fetch-site']==='same-origin';
        if(!(publicRead||localPreview)||req.method!=='GET'||req.headers['x-stam-client']!=='flight-deck'||req.headers['transfer-encoding']||Number(req.headers['content-length']||0)!==0){send(403,'{"error":"pairing-denied"}');return;}
        send(200,JSON.stringify({protocol:1,token}));return;
      }
      if (url.pathname.startsWith('/api/')) {
        const credential = req.headers.authorization;
        const expected = Buffer.from('Bearer ' + token);
        const received = Buffer.from(typeof credential === 'string' ? credential : '');
        if (received.length !== expected.length || !timingSafeEqual(received, expected)) { send(401, '{"error":"pairing-required"}'); return; }
        if(url.pathname==='/api/player-position'||url.pathname==='/api/station-fix'){
          if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'){send(403,'{}');return;}
          const chunks=[];let size=0;
          for await(const chunk of req){size+=chunk.length;if(size>1536){send(413,'{}');return;}chunks.push(chunk);}
          if(mixed||!scope||paused||phase!=='watching'){send(409,'{}');return;}
          if(url.pathname==='/api/station-fix'){
            let sample;try{sample=JSON.parse(Buffer.concat(chunks).toString())}catch{}
            const now=Date.now();
            if(!sample||!Number.isSafeInteger(sample.at)||sample.at>now||now-sample.at>4000||sample.at<Date.parse(scope.sessionAt)||
                !validStationFrames(sample.stationFrames)){send(400,'{}');return;}
            if(sample.at>=stationAt){terminusFix=terminusPosition(sample.stationFrames,sample.at,scope.build);stationAt=sample.at;stationFix=nearbyStation(sample,scope.build);}
            send(200,'{}');return;
          }
          let fix;
          try{fix=positionSample(JSON.parse(Buffer.concat(chunks).toString()),Date.now(),playerPosition);}catch{}
          if(!acceptPosition(fix)){send(400,'{}');return;}
          send(200,'{}');return;
        }
        if(url.pathname==='/api/screens'){
          if(req.method==='GET'&&url.searchParams.get('wait')==='read'){
            const remove=assist.wait(read=>{clearTimeout(timeout);send(200,JSON.stringify({read}));});
            const timeout=setTimeout(()=>{remove();send(200,'{"read":0}');},12000);
            res.once('close',()=>{remove();clearTimeout(timeout);});return;
          }
          if(req.method==='GET'){send(200,JSON.stringify(screens.since(Math.max(0,Number(url.searchParams.get('after'))||0))));return;}
          if(req.method!=='POST'||![origin,PUBLIC_SITE_ORIGIN].includes(req.headers.origin)||!String(req.headers['content-type']).startsWith('application/json')){send(403,'{}');return;}
          try{const result=await screens.receive(req);send(200,JSON.stringify(result||{}));}catch(e){send(e.message==='limit'?413:400,'{}');}return;
        }
        if(req.method==='POST'&&url.pathname==='/api/display'){
          if(![origin,PUBLIC_SITE_ORIGIN].includes(req.headers.origin)){send(403,'{"error":"origin-required"}');return;}
          if(!String(req.headers['content-type']||'').startsWith('application/json')){send(415,'{"error":"json-required"}');return;}
          const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>98304){send(413,'{"error":"display-too-large"}');return;}chunks.push(chunk);}
          try{
            const packet=JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if(size>4096&&!packet.display?.navigation&&!packet.display?.tradeAction&&!packet.display?.inbox){send(413,'{"error":"display-too-large"}');return;}
            send(200,JSON.stringify(companion.publish(packet)));
          }catch(e){send(409,JSON.stringify({error:e.message==='display-in-use'?'display-in-use':'invalid-display'}));}return;
        }
        if(req.method==='GET'&&url.pathname==='/api/commands'){
          if(req.headers['transfer-encoding']||Number(req.headers['content-length']||0)){send(413,'{"error":"body-not-allowed"}');return;}
          try{
            const cursor={session:url.searchParams.get('session'),after:url.searchParams.get('after')};
            let result=companion.poll(cursor);
            // Pace linked flights on the companion so a background browser timer cannot drop the lease.
            if(url.searchParams.get('wait')==='1'&&!result.commands.length){
              await new Promise(resolve=>{
                function wake(){clearTimeout(timer);commandWaiters.delete(wake);res.off('close',wake);resolve();}
                const timer=setTimeout(wake,1500);
                commandWaiters.add(wake);res.once('close',wake);
              });
              if(res.destroyed)return;
              result=companion.poll(cursor);
            }
            send(200,JSON.stringify(result));
          }catch{send(409,'{"error":"display-session"}');}return;
        }
        if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) { req.resume(); send(413, '{"error":"body-not-allowed"}'); return; }
        if(req.method==='GET'&&url.pathname==='/api/flight-map'&&readFlightMap){
          notePaint('atlas',Number(url.searchParams.get('paint')),Number(url.searchParams.get('shown')));
          const after=url.searchParams.get('after');
          if(after!==null&&Number(after)===(playerPosition?.at??0)&&mapWaiters.size<32){
            await new Promise(resolve=>{
              const wake=()=>{clearTimeout(timer);mapWaiters.delete(wake);res.off('close',wake);resolve();};
              const timer=setTimeout(wake,500);mapWaiters.add(wake);res.once('close',wake);
            });
          }
          if(res.destroyed)return;
          const state=readFlightMap();
          const display=companion.snapshot();
          const mission=!state?.demo&&display?.mode==='flight'&&display.navigation&&!display.navigation.finished?display.navigation:null;
          send(200,JSON.stringify({...state,mission,ship:state?.demo||mixed||!scope?null:shipTrack.snapshot(),tracking:!paused&&phase==='watching'}));return;
        }
        if(req.method==='GET'&&url.pathname==='/api/flight-timing'){
          send(200,JSON.stringify({samples:[...timings.values()]}));return;
        }
        if (req.method === 'GET' && url.pathname === '/api/status') { send(200, JSON.stringify(status())); return; }
        if (req.method === 'GET' && url.pathname === '/api/snapshot') { lastSnapshotReadAt=new Date().toISOString();send(200, published); return; }
        if (req.method === 'POST' && ['/api/pause', '/api/resume'].includes(url.pathname)) {
          if (req.headers.origin !== origin) { send(403, '{"error":"origin-required"}'); return; }
          if (fatal) { send(409, '{"error":"restart-required"}'); return; }
          paused = url.pathname === '/api/pause';
          if (paused) { clearTimeout(timer); motion.reset(); } else { phase = 'starting'; schedule(0); }
          send(200, JSON.stringify(status())); return;
        }
        send(405, '{"error":"unsupported-operation"}'); return;
      }
      if(screenBundle&&req.method==='GET'&&url.pathname.startsWith('/contract-reader/')){
        const resource=await screenBundle(url.pathname.slice('/contract-reader/'.length));
        if(resource){send(200,resource.body,resource.type);return;}
      }
      if(previewConsole && req.method==='GET' && url.pathname.startsWith('/console/')){
        const resource=await previewConsole(url.pathname.slice('/console/'.length));
        if(resource){send(200,resource.body,resource.type);return;}
      }
      if(apiOnly){send(404,'Not found','text/plain');return;}
      if (req.method !== 'GET') { send(405, 'Method not allowed', 'text/plain'); return; }
      if (webBundle) {
        const resource=await webBundle.read(url.pathname);
        if(!resource){send(404,'Not found','text/plain');return;}
        send(200,resource.body,resource.type);return;
      }
      if(url.pathname==='/version.json'){send(200,JSON.stringify({version:'0'.repeat(40),releases:JSON.parse(await readFile(path.join(root,'data/releases.json'),'utf8'))}));return;}
      const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
      if(!allowed.has(name)){send(404,'Not found','text/plain');return;}
      send(200,await readFile(path.join(root,name)),mime(name));
    } catch { if (!res.headersSent) send(500, '{"error":"local-service-error"}'); else res.end(); }
  });
  server.maxConnections = 16;
  server.headersTimeout = 5000;
  server.requestTimeout = 5000;
  server.keepAliveTimeout = 1000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  schedule(0);
  function freshStation(ship,build){
    const now=Date.now();
    const local=stationFix&&now>=stationFix.at&&now-stationFix.at<=4000?stationFix:null;
    const global=ship&&now>=ship.at&&now-ship.at<=4000?locateStation(ship,build):null;
    if(local&&global&&local.id!==global.id)return null;
    return local&&(!global||local.at>=global.at)?local:global;
  }
  function observeAtcContext(result,session){
    if(!cockpitChannel||!result||!scope||mixed||paused||phase!=='watching'||
       session!==[scope.generation,scope.sessionAt].join('/')||!Number.isSafeInteger(result.at)||
       Date.now()<result.at||Date.now()-result.at>4000||!validStationFrames(result.frames))return;
    if(result.hangar&&result.seat&&(!hangarSample||result.at>hangarSample.at))
      hangarSample={at:result.at,frame:result.hangar.frame,z:result.hangar.xyz[2],seat:result.seat};
    atcContext.observe(result.at,result.hangar,nearbyStation({stationFrames:result.frames,at:result.at},scope.build),result.contact);
    if(atcReceipt?.direction==='unknown'&&result.at<=atcReceipt.at&&Date.now()-atcReceipt.at<=3000)
      atcReceipt.direction=atcContext.direction(atcReceipt.at);
  }
  return {
    notePaint,
    ingestStationRows(result,session,contact){
      if(!cockpitChannel||!scope||paused||mixed||phase!=='watching'||session!==[scope.generation,scope.sessionAt].join('/')||
         !Number.isSafeInteger(result.at)||result.at<Date.parse(scope.sessionAt)||result.at<stationAt||
         Date.now()-result.at<0||Date.now()-result.at>4000||!validStationFrames(result.frames)||!result.frames.length)return false;
      stationAt=result.at;
      stationFix=nearbyStation({at:result.at,stationFrames:result.frames},scope.build);
      atcContext.observe(result.at,null,stationFix,contact);
      orbit.observe(result.frames,result.at);
      terminusFix=terminusPosition(result.frames,result.at,scope.build);
      return !!stationFix||!!terminusFix||!!orbit.latest(result.at);
    },
    ingestHudStation(result,session){
      observeAtcContext(result,session);
      if(!result?.fix||!scope||paused||mixed||phase!=='watching'||session!==[scope.generation,scope.sessionAt].join('/')||
         result.fix.frame!==playerPosition?.frame||!validStationFrames(result.frames)||!result.frames.length||
         result.at<stationAt||Date.now()-result.at>4000)return;
      orbit.observe(result.frames,result.at);
      terminusFix=terminusPosition(result.frames,result.at,scope.build);
      stationAt=result.at;stationFix=nearbyStation({at:result.at,stationFrames:result.frames},scope.build);
    },
    ingestHudSample(result,session){
      if(result?.frames)observeAtcContext(result,session);
      if(!result?.fix||!scope||session!==[scope.generation,scope.sessionAt].join('/')||Date.now()-result.at>4000)return false;
      const accepted=acceptPosition(positionSample(result.fix,Date.now(),playerPosition));
      return accepted;
    },
    freeFlightTelemetry() {
      const watching = !paused && phase === 'watching' && !mixed && !!scope;
      const fix = watching ? playerPosition : null;
      const offset = fix?.frame === 'SolarSystem_926508131115' && scope?.build === '13220821' && fix.p5l2 && station
        ? fix.p5l2.map((v, i) => (v - station[i]) / 1000) : null;
      const ship=scope&&!mixed?shipTrack.snapshot():null;
      const offsets={};
      if(watching&&ship?.system)for(const port of ports.filter(p=>p.system===ship.system))
        offsets[port.name]=ship.xyz.map((v,i)=>(v-port.position[i])/1000);
      const target=watching&&scope.target?.phase==='selected'?scope.target.location:null;
      const modelId=cockpitChannel?.split('/')[0];
      const model=modelId==='origin-m80'?shipNames.get('origin m80'):shipById.get(modelId);
      return {course:watching&&cockpitChannel?ship?.course??null:null,selectionAt:watching&&scope.target?.phase==='selected'?scope.target.at:null,orbitalMarker:watching&&cockpitChannel?orbit.latest(Date.now()):null,calculatedApproach:watching?plannedApproach.forTarget(scope.target):null,jump:watching&&cockpitChannel?passages.jump():null,passage:watching?passages.latest():null,terminusFix:watching&&terminusFix&&Date.now()-terminusFix.at<=4000?terminusFix:null,cockpitName:watching?model?.name??null:null,cockpitKo:watching?model?.ko??null:null,watching, ship, offsets, quantumMotion:watching?motion.latest():null, cockpitChannel:watching?cockpitChannel:null,cockpitJoinedAt:watching?cockpitJoinedAt:0,cockpitLeave:watching?cockpitLeave:null,hangarSample:watching&&hangarSample&&Date.now()-hangarSample.at<=4500?hangarSample:null,atcReceipt:watching&&atcReceipt&&(atcReceipt.direction!=='unknown'||Date.now()-atcReceipt.at>=3000)?atcReceipt:null, arrivalTarget:watching&&scope.target?.phase==='arrived'?scope.target.location?.name??null:null,selectedTarget:target?.name??null,selectedTargetKo:target?.ko??null,session:scope ? [scope.generation,scope.sessionAt].join('/') : null,
        station:watching&&cockpitChannel?freshStation(ship,scope.build):null,
        at:fix?.at ?? null, offset, otherFrame:!!fix && fix.frame !== 'SolarSystem_926508131115', arrival:watching ? scope.target?.arrivalAt ?? null : null};
    },
    nativeDisplay:()=>{
      const watching=!paused&&phase==='watching',now=Date.now();
      const screen=companion.snapshot()||screens.preview(),point=chartPoints.get(screen?.navigation?.destinationId);
      const ship=watching&&scope&&!mixed?shipTrack.snapshot():null;
      const km=ship?.system&&ship.system===point?.system&&now-ship.at<=4000?Math.hypot(...ship.xyz.map((v,i)=>v-point.position[i]))/1000:null;
      let display=guidance(screen,watching?scope:null,playerPosition,station,now,km);
      const departure=chartPoints.get(screen?.navigation?.departureId);
      if(display&&display.step==='departure'&&ship&&departure?.system===ship.system&&now-ship.at>=0&&now-ship.at<4000&&
         Math.hypot(...ship.xyz.map((v,i)=>v-departure.position[i]))<=3000)display={...display,departureFixAt:ship.at};
      if(!display||display.mode!=='flight'||!playerPosition)return display;
      return {...display,positionObservation:{at:playerPosition.at,place:playerPosition.place??null,
        recent:watching&&now-playerPosition.at<4000}};
    },
    origin, url: origin + '/index.html#token=' + token, token, status, companion, assist, screenReply:screens.reply, screenPreview:()=>screens.preview(),
    async close() {
      stopped = true;
      for(const wake of mapWaiters)wake();
      clearTimeout(timer);
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      // The current read is read-only and bounded; let its descriptor close before returning.
      while (busy) await new Promise(resolve => setTimeout(resolve, 5));
    },
  };
}
