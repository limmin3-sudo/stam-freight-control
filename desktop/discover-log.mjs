// Bounded known-installation search. Never crawl drives or read the contents of Game.log.
import {open,stat} from 'node:fs/promises';
import path from 'node:path';
export function installationRoots(env=process.env,drives=['C:','D:','E:','F:']){
 const roots=[];
 for(const base of [env.ProgramFiles,env['ProgramFiles(x86)'],...drives.flatMap(d=>[d+'\\',d+'\\Games'])].filter(Boolean))
  for(const suffix of ['Roberts Space Industries\\StarCitizen','RSI\\StarCitizen','StarCitizen'])roots.push(path.win32.join(base,suffix));
 return [...new Set(roots.map(p=>p.toLowerCase()))].map(key=>roots.find(p=>p.toLowerCase()===key));
}
async function latestLaunchedLive(launcherLog){
 if(!launcherLog)return null;
 let file;
 try{
  file=await open(launcherLog,'r');
  const {size}=await file.stat();
  const buffer=Buffer.alloc(Math.min(size,512*1024));
  const {bytesRead}=await file.read(buffer,0,buffer.length,size-buffer.length);
  const lines=buffer.toString('utf8',0,bytesRead).split(/\r?\n/);
  for(let i=lines.length-1;i>=0;i--){
   if(!lines[i].includes('[Launcher::launch] Launching Star Citizen LIVE from ('))continue;
   let record;
   try{record=JSON.parse(lines[i].trim().replace(/,$/,''));}catch{continue;}
   const message=record?.['[main][info] '];
   if(typeof message!=='string')continue;
   const dir=message.match(/^\[Launcher::launch\] Launching Star Citizen LIVE from \((.+)\)$/)?.[1];
   if(typeof dir==='string'&&/^[a-z]:[\\/]/i.test(dir)&&!/[\0\r\n]/.test(dir)&&path.win32.basename(dir).toLowerCase()==='live')
    return path.win32.join(dir,'Game.log');
  }
 }catch{/* New launchers or missing history fall back to the known installation roots. */}
 finally{await file?.close();}
 return null;
}
export async function discoverLogs({roots=installationRoots(),inspect=stat,
 launcherLog=process.env.APPDATA&&path.join(process.env.APPDATA,'rsilauncher','logs','log.log')}={}){
 const candidates=[],launched=await latestLaunchedLive(launcherLog);
 // At most the known roots x three channels; never recursively enumerate a drive.
 await Promise.all(roots.slice(0,48).flatMap(root=>['LIVE','PTU','EPTU'].map(async channel=>{
  const file=path.join(root,channel,'Game.log');
  try{const info=await inspect(file);if(info.isFile())candidates.push({file,channel,modified:info.mtimeMs});}catch{/* Missing installation, permission or offline drive. */}
 })));
 if(launched){
  const match=candidates.find(c=>path.win32.normalize(c.file).toLowerCase()===launched.toLowerCase());
  if(match)match.launcher=true;
  else try{
   const info=await inspect(launched);
   if(info.isFile())candidates.push({file:launched,channel:'LIVE',modified:info.mtimeMs,launcher:true});
  }catch{/* The most recent launcher path can belong to an installation that was moved. */}
 }
 return candidates.sort((a,b)=>(a.channel==='LIVE'?0:1)-(b.channel==='LIVE'?0:1)||b.modified-a.modified||a.file.localeCompare(b.file));
}
export function automaticLog(candidates){
 const live=candidates.filter(c=>c.channel==='LIVE');
 const launched=live.filter(c=>c.launcher);
 if(launched.length===1)return launched[0].file;
 return live.length===1?live[0].file:null;
}
