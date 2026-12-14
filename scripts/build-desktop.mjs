import {readFile,writeFile,mkdir,copyFile,stat,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {root,webFiles} from './web-files.mjs';
import {compactWav} from './compact-wav.mjs';
export async function desktopFiles(){
 const files=new Set(['assets/stam-logo-transparent.png','data/log-location-index.json','data/navigation-names.json','data/navigation-route-replies.json','data/navigation-questions.json','data/companion-help.json','data/stam-korean.json','data/log-vehicle-index.mjs','THIRD-PARTY-NOTICES.md'].map(n=>path.join(root,n)));
 for(const n of ['desktop/voices/navigation-chatter-ko.json','desktop/voices/navigation-chatter-en.json','desktop/voices/navigation-chatter-LICENSE.txt','desktop/voices/free-flight/ruin-route.json','desktop/fonts/README.md','desktop/fonts/Barlow-Medium.ttf','desktop/fonts/SUIT-Medium.ttf','desktop/fonts/Pretendard-Medium.ttf','desktop/fonts/Pretendard-LICENSE.txt','desktop/fonts/BARLOW-LICENSE.txt','desktop/fonts/SUIT-LICENSE.txt','desktop/version.json','desktop/overlay-material.png','desktop/theme/black-gold-d-frame.png','desktop/theme/flight-console-a-frame.png','desktop/theme/navigation-overlay-titanium.png','desktop/theme/web-key-graphite.png','desktop/theme/web-key-selected.png','desktop/theme/web-mast-620.png','desktop/theme/web-mast-960.png','desktop/theme/web-mast-1920.png','desktop/theme/division-overview.png','desktop/bridge.mjs','desktop/hud-ocr.mjs','scripts/log-link-server.mjs','integration/log/live-server.mjs','LICENSE'])files.add(path.join(root,n));
 for(const file of ['glass-edge.png','glass-face.jpg','Michroma-Regular.ttf','Michroma-OFL.txt'])files.add(path.join(root,'desktop/theme/optics',file));
 files.add(path.join(root,'apps/control-room/src/assets/celestial/sky-pyro.png'));
 for(const lang of ['ko','en'])for(const cue of ['start','quantum','quantum-start','hangar-request','approach','start-any','station-near','approach-20','welcome','farewell','welcome-prefix','atc-departure','atc-landing','atc-unknown','liftoff','landed','depart-tressler','depart-gaslight','route-confirm','terminus-depart','terminus-arrive','ruin-depart','ruin-arrive'])files.add(path.join(root,'desktop/voices/free-flight',lang,cue+'.wav'));
 files.add(path.join(root,'desktop/voices/free-flight/ko/welcome-suffix.wav'));
 for(const lang of ['ko','en']){
  const dir=path.join(root,'desktop/voices/free-flight',lang,'names');
  for(const entry of await readdir(dir,{withFileTypes:true})){
   if(entry.isFile()&&/^[a-f0-9]{16}\.wav$/.test(entry.name))files.add(path.join(dir,entry.name));
  }
 }
 files.add(path.join(root,"desktop/voices/free-flight/en/quantum-arrival.wav"));
 const catalog=JSON.parse(await readFile(path.join(root,'apps/control-room/src/ship-image-catalog.json'),'utf8'));
 for(const ship of catalog.ships)if(ship.status==='available')files.add(path.join(root,'apps/control-room/src/assets/ships',ship.file));
 for(const lang of ['ko','en'])for(const cue of ['quantum','approach','quantum-approach']){
  const clip=path.join(root,'desktop/voices/navigation',lang,cue+'.wav');
  try{if((await stat(clip)).isFile())files.add(clip);}catch(error){if(error.code!=='ENOENT')throw error;}
 }
 async function addAudio(dir){for(const item of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,item.name);if(item.isDirectory())await addAudio(file);else if(item.name.endsWith('.wav'))files.add(file);}}
 await addAudio(path.join(root,'desktop/voices/free-flight'));
 const queue=[...files];for(let i=0;i<queue.length;i++){const full=queue[i];if(!full.endsWith('.mjs'))continue;const s=await readFile(full,'utf8');for(const m of s.matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.{1,2}\/[^'"?#]+)['"]/g)){const file=path.resolve(path.dirname(full),m[1]);if(!file.startsWith(root))throw Error('dependency-outside-project');if(!files.has(file)){files.add(file);queue.push(file);}}}
 return [...files].sort();
}
export async function buildDesktop(out){const directory=path.resolve(out);if(directory===path.resolve(root)||root.startsWith(directory+path.sep))throw Error('unsafe-output');try{await stat(directory);throw Error('output-exists');}catch(e){if(e.code!=='ENOENT')throw e;}
 const manifest=[];const version=JSON.parse(await readFile(path.join(root,'desktop/version.json'),'utf8')).version;
 for(const file of await desktopFiles()){const name=path.relative(root,file).split(path.sep).join('/');if(/(^|\/)(\.env|\.git)(\/|$)|\.log$/i.test(name))throw Error('private-data');const to=path.join(directory,'app',name);await mkdir(path.dirname(to),{recursive:true});const source=await readFile(file);const bytes=name.startsWith('desktop/voices/')&&name.endsWith('.wav')?compactWav(source):source;await writeFile(to,bytes);manifest.push({path:'app/'+name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
 const readData=async name=>JSON.parse(await readFile(path.join(root,'data',name),'utf8'));
 const market=await readData('trade-market.json'),official=await readData('stam-korean.json'),supplement=await readData('ai-korean.json');
 const vocabulary=Buffer.from(JSON.stringify(market.commodities.map(c=>({id:c.id,en:c.name,ko:official.goods[c.name]||supplement.goods[c.name]||c.name}))));
 const voiceFile='app/data/voice-goods.json';await writeFile(path.join(directory,voiceFile),vocabulary);
 manifest.push({path:voiceFile,bytes:vocabulary.length,sha256:createHash('sha256').update(vocabulary).digest('hex')});
 await writeFile(path.join(directory,'APP-FILES.json'),JSON.stringify({version,files:manifest},null,2)+'\n');
 const voiceGuide=[
  'STAM 네비게이션 · 계약 화면 읽기',
  'Game.log 연결 후 게임 계약 읽기를 누르고 브라우저에서 Star Citizen 창을 공유하세요. 진행 중인 계약의 상세 목표에서 마우스 4를 짧게 누르면 그 화면만 읽습니다. 목표가 더 있으면 스크롤하고 다시 누르세요. 길게 누르면 말하기입니다.',
  '구분이 어려운 계약 화면은 보관 후 새 로그와 다시 대조합니다. 원본과 인식 문구는 게임 계약 원본에서 다시 볼 수 있습니다.',
  'STAM 네비게이션 · 기본 입력은 열린 마이크입니다. 클릭해 말하기도 선택할 수 있습니다.',
  '로그가 자동 연결되지 않으면 파일 직접 선택에서 Game.log를 지정하세요.',
  '운항 안내는 STAM 네비게이션 녹음으로 재생됩니다.',
  ''
 ].join('\r\n');
 await writeFile(path.join(directory,'START-HERE.txt'),'\ufeff'+voiceGuide+'\r\nSTAM / FREIGHT DIVISION\r\nExtract the whole ZIP and run STAM.exe, or use the installer. The app finds a unique LIVE installation automatically, or reconnects your last selected Game.log. Use Choose Game.log for a custom installation or PTU/EPTU. Closing the window keeps receiving in the system tray; use Quit app to exit. Click Open mission console. Contracts, login and all website updates stay on the original public website. Connecting does not automatically open a browser.\r\n');return {version,files:manifest.length};}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(await buildDesktop(process.argv[2]));
