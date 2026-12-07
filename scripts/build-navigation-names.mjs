import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {SHIP_REFERENCES} from '../data/log-vehicle-index.mjs';
const dir=new URL('../data/',import.meta.url);
const read=name=>JSON.parse(fs.readFileSync(new URL(name+'.json',dir),'utf8').replace(/^\uFEFF/,''));
const labels=read('stam-korean'), market=read('trade-market'), places=read('locations').locations;
const makers={AEGS:['Aegis','이지스'],ANVL:['Anvil','앤빌'],ARGO:['Argo','아르고'],BANU:['Banu','바누'],CNOU:['Consolidated Outland','컨솔리데이티드 아웃랜드'],CRUS:['Crusader','크루세이더'],DRAK:['Drake','드레이크'],ESPR:['Esperia','에스페리아'],GAMA:['Gatac','가탁'],GREY:['Greycat','그레이캣'],GRIN:['Greycat','그레이캣'],GLSN:['Greycat','그레이캣'],KRIG:['Kruger','크루거'],MISC:['MISC','미스크'],MRAI:['Mirai','미라이'],ORIG:['Origin','오리진'],RSI:['RSI','알에스아이'],TMBL:['Tumbril','텀브릴'],VNCL:['Vanduul','반둘'],XIAN:["Aopoa",'아오포아'],XNAA:["Aopoa",'아오포아']};
const pairs=`Avenger 어벤저|Titan 타이탄|Stalker 스토커|Renegade 레니게이드|Warlock 워록|M80 엠팔공|M50 엠오십|Gladius 글라디우스|Arrow 애로우|Carrack 캐럭|Pisces 파이시스|Cutlass 커틀러스|Black 블랙|Blue 블루|Red 레드|Steel 스틸|Constellation 컨스텔레이션|Andromeda 안드로메다|Taurus 타우러스|Aquila 아퀼라|Phoenix 피닉스|Aurora 오로라|Mustang 머스탱|Hornet 호넷|Super 슈퍼|Lightning 라이트닝|Prospector 프로스펙터|MOLE 몰|Vulture 벌처|Reclaimer 리클레이머|Terrapin 테라핀|Medic 메딕|Apollo 아폴로|Triage 트리아지|Medivac 메디백|Galaxy 갤럭시|Hercules 허큘리스|Starlifter 스타리프터|Star 스타|Runner 러너|Mercury 머큐리|Eclipse 이클립스|Sabre 세이버|Raven 레이븐|Vanguard 뱅가드|Sentinel 센티널|Harbinger 하빈저|Warden 워든|Hoplite 호플라이트|Freelancer 프리랜서|Caterpillar 캐터필러|Corsair 커세어|Cutter 커터|Scout 스카우트|Rambler 램블러|Ironclad 아이언클래드|Kraken 크라켄|Privateer 프라이버티어|Javelin 재블린|Polaris 폴라리스|Perseus 페르세우스|Liberator 리버레이터|Legionnaire 리저네어|Odyssey 오디세이|Endeavor 엔데버|Orion 오라이언|Merchantman 머천트맨|Defender 디펜더|Valkyrie 발키리|Prowler 프라울러|Redeemer 리디머|Retaliator 리탤리에이터|Hammerhead 해머헤드|Nautilus 노틸러스|Gladiator 글래디에이터|Hurricane 허리케인|Hawk 호크|Ares 아레스|Ion 이온|Inferno 인페르노|Spirit 스피릿|Intrepid 인트레피드|Zeus 제우스|Scorpius 스코피우스|Antares 안타레스|Mantis 맨티스|Razor 레이저|Fury 퓨리|Guardian 가디언|Pioneer 파이오니어|Nomad 노매드|Hull 헐|Starlancer 스타랜서|Starfarer 스타페어러|Gemini 제미니|Reliant 릴라이언트|Tana 타나|Kore 코어|Sen 센|Mako 마코|Raft 래프트|Mule 뮬|Golem 골렘|Glaive 글레이브|Blade 블레이드|Scythe 사이드|Talon 탈론|Shrike 슈라이크|Peregrine 페레그린|Syulen 슐렌|Railen 레일렌|Dragonfly 드래곤플라이|Herald 헤럴드|Buccaneer 버커니어|Spartan 스파르탄|Centurion 센추리온|Ballista 발리스타|Nova 노바|Cyclone 사이클론|Ursa 우르사|Lynx 링크스|Nox 녹스|Pulse 펄스|Ranger 레인저|Archimedes 아르키메데스|Merlin 멀린|Expedition 익스페디션|Firebird 파이어버드|Comet 코멧|Heatseeker 히트시커|Heartseeker 하트시커|Ghost 고스트|Tracker 트래커|Wildfire 와일드파이어|Vindicator 빈디케이터|Vulcan 벌컨|Crucible 크루시블|Genesis 제네시스|Arrastra 아라스트라|Expanse 익스팬스|Asgard 아스가르드|Centaurus 센타우루스|Paladin 팔라딘|Hydra 히드라|Meteor 미티어|Alpha 알파|Beta 베타|Gamma 감마|Delta 델타|Omega 오메가|Jump 점프|Touring 투어링|Cargo 카고|Module 모듈|Explorer 익스플로러|Mk 마크|I 원|II 투|IV 포|Hyūn 현|Hyun 현`;
const words=new Map(pairs.split('|').map(pair=>pair.toLowerCase().split(' ')));
const groups=new Map(), ships=new Map();
const clean=v=>v.normalize('NFKC').replace(/\s+/g,' ').trim();
const norm=v=>clean(v).toLowerCase();
function add(kind,en,ko,detail=''){
 if(!en||/placeholder/i.test(en))return;
 en=clean(en);const key=kind+'/'+norm(en);
 if(!groups.has(key))groups.set(key,{kind,en,ko:ko||en,detail,clip:createHash('sha256').update(key).digest('hex').slice(0,16)});
 return groups.get(key);
}
for(const p of places)add('place',p.name,labels.places[p.name],p.system);
for(const [en,ko] of Object.entries(labels.places))add('place',en,ko);
for(const p of market.terminals)add('place',p.name,labels.places[p.name],p.system);
for(const s of ['Pyro','Stanton','Nyx'])add('place',s,{Pyro:'파이로',Stanton:'스탠턴',Nyx:'닉스'}[s]);
for(const [en,ko] of Object.entries(labels.goods))add('goods',en,ko);
for(const item of market.commodities)add('goods',item.name,labels.goods[item.name]);
function vehicle(name,maker,alias,source){
 if(!name||!maker)return;
 const [en,ko]=makers[maker]??[maker,maker];
 let model=clean(name);if(norm(model).startsWith(norm(en)+' '))model=model.slice(en.length+1);
 const key=norm(en+' '+model);
 const row=add('ship',en+' '+model,ko+' '+model.split(' ').map(w=>words.get(w.toLowerCase())??w).join(' '));
 if(!ships.has(key))ships.set(key,{id:row.clip,name:row.en,model,ko:row.ko,aliases:[],sources:[]});
 const ship=ships.get(key);
 if(alias&&!ship.aliases.includes(alias))ship.aliases.push(alias);
 if(!ship.sources.includes(source))ship.sources.push(source);
}
for(const item of read('navigation-ship-matrix'))vehicle(item.name,item.maker,null,'RSI');
for(const item of read('navigation-vehicles'))vehicle(item.name,item.maker,item.class,'Wiki');
for(const [alias,v] of Object.entries(SHIP_REFERENCES))vehicle(v.name,alias.split('_')[0],alias,'Game.log');
for(const ship of read('ships')){
 const maker=Object.entries(makers).find(([,m])=>norm(ship.name).startsWith(norm(m[0])+' '))?.[0];
 if(maker)vehicle(ship.name,maker,null,'Cargo');
}
fs.writeFileSync(new URL('navigation-names.json',dir),JSON.stringify({entries:[...groups.values()],ships:[...ships.values()]},null,1)+'\n');
console.log(Object.fromEntries(['place','goods','ship'].map(k=>[k,[...groups.values()].filter(x=>x.kind===k).length])));
