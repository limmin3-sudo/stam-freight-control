import {contractReadAssist} from './read-assist.mjs';
import {contractScreens} from './contract-screens.mjs';
import {createCompanionState} from './companion-state.mjs';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {LogEvidence} from './state.mjs';
import {ReadOnlyLog} from './reader-node.mjs';
import {locationIndex} from './locations.mjs';
import {webFiles,root,mime} from '../../scripts/web-files.mjs';
import path from 'node:path';
export const logServiceFiles=async()=> (await webFiles()).map(n=>new URL('../../'+n,import.meta.url));
export const PUBLIC_SITE_ORIGIN='https://limmin3-sudo.github.io';
const transient = new Set(['ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'file-changed-during-read']);

// Local test service. It never accepts file paths over HTTP and never writes game files.
export async function startLogService({ file, port = 0, intervalMs = 250, webBundle = null, webUpdateStatus = null, apiOnly = false, screenBundle = null, previewConsole = null, onReadNotice, onSnapshot } = {}) {
  if (typeof file !== 'string' || !file || !/\.log$/i.test(file)) throw new Error('select-log-file');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('invalid-port');
  if (!Number.isInteger(intervalMs) || intervalMs < 20 || intervalMs > 10_000) throw new Error('invalid-interval');
  const token = randomBytes(32).toString('hex');
  const commandWaiters=new Set();
  const companion=createCompanionState({onCommand:()=>{for(const wake of commandWaiters)wake();}}),assist=contractReadAssist(onReadNotice),screens=contractScreens(assist.feedback,onReadNotice);
  const allowed=new Set(apiOnly?[]:await webFiles());
  // Load once locally; failure leaves allocation unresolved without stopping logs.
  let locations = null;
  try { locations = locationIndex(JSON.parse(await readFile(new URL('../../data/log-location-index.json', import.meta.url), 'utf8'))); } catch {}
  const evidence = new LogEvidence({locations});
  let timer, busy = false, stopped = false, paused = false, fatal = false;
  let phase = 'starting', revision = 0, dirty = false, lastReadAt = null, lastChangeAt = null, lastError = null;
  let contractCount=0,lastSnapshotReadAt=null,playerFix=null,lastLogPlace=null,mixedPlayers=false;
  let published = JSON.stringify({ revision, snapshot: evidence.snapshot() });
  const reader = new ReadOnlyLog(file, {
    onLine: (line, n) => {
      const before = evidence.events.size;
      const parsed = evidence.ingest(line, { input: 'live-log', generation: reader.generation, line: n });
      dirty ||= parsed || evidence.events.size !== before;
    },
    onInvalid: code => { evidence.note(code); dirty = true; },
    onReset: () => { playerFix=lastLogPlace=null;evidence.note('log-generation-changed'); dirty = true; },
  });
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
        snapshot.navigation.activeGeneration=reader.generation;
        const scope=snapshot.navigation.scopes.find(s=>s.input==='live-log'&&s.generation===reader.generation);
        mixedPlayers=!!snapshot.identity?.mixedPlayers;
        lastLogPlace=mixedPlayers?null:scope?.lastPlace??null;
        if(mixedPlayers||scope?.sessionAt&&Date.parse(scope.sessionAt)>playerFix?.at)playerFix=null;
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
  function status() {
    return { protocol: 1, capabilities:{display:2,commands:1,flightVoice:1,copilot:1,navigator:1,tradeActions:1,tradeStart:1,inbox:1}, webUpdate:webUpdateStatus?.() || null, phase: paused && !fatal ? 'paused' : phase, revision, lastReadAt, lastChangeAt,
      screenArmed:assist.armed(),contractCount,lastSnapshotReadAt,lastError,playerPosition:playerFix, generation: reader.generation, bytesRead: reader.offset, linesRead: evidence.lines,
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
        if(url.pathname==='/api/player-position'){
          if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'){send(403,'{}');return;}
          const chunks=[];let size=0;
          for await(const chunk of req){size+=chunk.length;if(size>512){send(413,'{}');return;}chunks.push(chunk);}
          let fix;try{fix=JSON.parse(Buffer.concat(chunks).toString());}catch{send(400,'{}');return;}
          const age=Date.now()-fix?.at;
          if(!/^SolarSystem_\d{1,20}$/i.test(fix?.frame)||!Array.isArray(fix.xyz)||fix.xyz.length!==3||
             !fix.xyz.every(v=>Number.isFinite(v)&&Math.abs(v)<1e15)||!Number.isSafeInteger(fix.at)||age<0||age>30000){
            send(400,'{}');return;
          }
          if(mixedPlayers){send(409,'{}');return;}
          const local=fix.local;
          if(local&&(!/^Zone_\d{1,9}$/.test(local.frame)||!Array.isArray(local.xyz)||local.xyz.length!==3||
             !local.xyz.every(v=>Number.isFinite(v)&&Math.abs(v)<1e15))){send(400,'{}');return;}
          const sameSample=playerFix?.at===fix.at&&playerFix.frame===fix.frame&&fix.xyz.every((v,i)=>v===playerFix.xyz[i]);
          if(!playerFix||fix.at>playerFix.at||sameSample){
            const details=sameSample?playerFix:{};
            playerFix={frame:fix.frame,xyz:fix.xyz,at:fix.at,...(local?{local:{frame:local.frame,xyz:local.xyz}}:{}),
              ...(['Gaslight','Lorville'].includes(fix.place)?{place:fix.place}:{}),...details};
          }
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
        if (req.method === 'GET' && url.pathname === '/api/status') { send(200, JSON.stringify(status())); return; }
        if (req.method === 'GET' && url.pathname === '/api/snapshot') { lastSnapshotReadAt=new Date().toISOString();send(200, published); return; }
        if (req.method === 'POST' && ['/api/pause', '/api/resume'].includes(url.pathname)) {
          if (req.headers.origin !== origin) { send(403, '{"error":"origin-required"}'); return; }
          if (fatal) { send(409, '{"error":"restart-required"}'); return; }
          paused = url.pathname === '/api/pause';
          if (paused) clearTimeout(timer); else { phase = 'starting'; schedule(0); }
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
  return {
    origin, url: origin + '/index.html#token=' + token, token, status, companion, assist, screenReply:screens.reply, screenPreview:()=>screens.preview(),
    nativePosition:()=>({fix:playerFix,place:lastLogPlace}),
    async close() {
      stopped = true;
      clearTimeout(timer);
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      // The current read is read-only and bounded; let its descriptor close before returning.
      while (busy) await new Promise(resolve => setTimeout(resolve, 5));
    },
  };
}
