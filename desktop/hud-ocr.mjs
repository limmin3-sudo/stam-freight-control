import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {parentPort,workerData} from 'node:worker_threads';
import {hangarPose,matchingFrames,planetStationRows,stationRows} from '../integration/log/atc-stations.mjs';

const axis='(-?\\d{1,12}(?:\\.\\d{1,6})?)\\s*(km|m)';
const coordinate=new RegExp('\\b(SolarSystem[ _]+\\d{1,20}|Root)\\s+Pos:\\s*'+[axis,axis,axis].join('\\s+')+'\\s*$','i');
function solar(text){
  const rows=text.split(/\r?\n/).flatMap(line=>{
    const m=coordinate.exec(line.trim().replace(/(\d)\s*\.\s*(\d)/g,'$1.$2'));
    return m?[{frame:m[1].replace(/[ _]+/g,'_'),xyz:[2,4,6].map(i=>Number(m[i])*(m[i+1].toLowerCase()==='km'?1000:1))}]:[];
  });
  const s=rows.find(x=>/^SolarSystem/i.test(x.frame)),root=rows.find(x=>/^Root$/i.test(x.frame));
  return root&&s&&s.xyz.every((v,i)=>v===root.xyz[i])?s:null;
}
function shipSeat(text){
  const line=text.split(/\r?\n/)[0]?.replace(/[©⓪]/g,'0').replace(/\b00\./g,'0.');
  const m=/^\s*Zone:\s*(.+?)[ _](\d{8,20})\s+Pos:\s*(-?\d+(?:\.\d+)?)m\s+(-?\d+(?:\.\d+)?)m\s+(-?\d+(?:\.\d+)?)m\s*$/i.exec(line??'');
  return m&&!/^hangar|^solarsystem|^root/i.test(m[1])?{id:m[2],xyz:m.slice(3).map(Number)}:null;
}
export async function openHudReader(directory){
  const root=new URL(directory),load=createRequire(import.meta.url);
  const core=await load(fileURLToPath(new URL('tesseract-core-lstm.wasm.js',root)))();
  core.FS.writeFile('/eng.traineddata',gunzipSync(await readFile(new URL('eng.traineddata.gz',root))));
  const api=new core.TessBaseAPI();
  if(api.Init('/','eng',1)!==0)throw Error('HUD OCR model unavailable');
  api.SetPageSegMode(6);
  function read(gray,w,h,scale,threshold){
    const width=w*scale,height=h*scale,ptr=core._malloc(width*height);
    try{
      const image=core.HEAPU8.subarray(ptr,ptr+width*height);
      for(let y=0;y<height;y++){
        const sy=Math.max(0,(y+.5)/scale-.5),iy=Math.floor(sy),fy=sy-iy,y0=iy*w,y1=Math.min(h-1,iy+1)*w;
        for(let x=0;x<width;x++){
          const sx=Math.max(0,(x+.5)/scale-.5),ix=Math.floor(sx),fx=sx-ix,j=Math.min(ix+1,w-1);
          const v=(gray[y0+ix]*(1-fx)+gray[y0+j]*fx)*(1-fy)+(gray[y1+ix]*(1-fx)+gray[y1+j]*fx)*fy;
          image[y*width+x]=255-Math.min(255,Math.max(0,(v-threshold)*2));
        }
      }
      api.SetImage(ptr,width,height,1,width);return api.GetUTF8Text();
    }finally{api.Clear();core._free(ptr);}
  }
  let preferredRow=16;
  function stations(gray,w,h,at,bodyPixels,body){
    if(w!==720||h!==96||gray.length!==w*h)return null;
    for(const y of new Set([preferredRow,16,29,3,42])){
      const strip=gray.subarray(y*w,(y+13)*w);
      const raw=read(strip,w,13,3,38);
      const first=stationRows(raw);
      if(!first.length&&!/p(?:d?v|y)rob\s+Pos:/i.test(raw))continue;
      const other=stationRows(read(strip,w,13,3,54),first);
      const frames=matchingFrames(stationRows(raw,other),other);
      if(frames.length){preferredRow=y;return {frames,at};}
    }
    if(body&&bodyPixels?.length===150*w){
      const first=planetStationRows(read(bodyPixels,w,150,2,38),body);
      if(first.length){
        const second=planetStationRows(read(bodyPixels,w,150,2,54),body);
        return {frames:matchingFrames(first,second),at};
      }
    }
    return {frames:[],at};
  }
  function mapLeg(gray,w,h,at){
    if(w!==330||h!==60||gray.length!==w*h)return null;
    // Use the time next to the first stop. The header totals all legs.
    function strip(x,y,width,height){
      const result=Buffer.alloc(width*height);
      for(let i=0;i<height;i++)gray.copy(result,i*width,(y+i)*w+x,(y+i)*w+x+width);
      return result;
    }
    const label=read(strip(0,1,325,29),325,29,3,78).trim();
    const duration=read(strip(6,35,99,18),99,18,4,150).trim();
    const m=/^\s*([0-9oO]{1,2})\s*h\s*(\d{1,2})\s*m\s*(\d{1,2})\s*s\s*$/i.exec(duration);
    const latin=label.match(/\(\s*([A-Z0-9][A-Z0-9 .'\-]{0,65}?)\s*\)/i);
    const name=latin?latin[1]:label;
    if(!m||+m[2]>=60||+m[3]>=60||!/^[A-Z0-9][A-Z0-9 .'\-]{0,65}$/i.test(name))return null;
    const seconds=Number(m[1].replace(/o/gi,'0'))*3600+Number(m[2])*60+Number(m[3]);
    return seconds>0&&seconds<86400?{name:name.trim(),seconds,at}:null;
  }
  return {stations,mapLeg,read(gray,w,h,at){
    if(w!==720||h!==96||gray.length!==w*h)return null;
    const band=gray.subarray(27*w,70*w);
    const a=read(band,w,43,3,38),first=solar(a),station=stationRows(a);
    const b=!first?read(gray,w,h,3,38):station.length?read(gray.subarray(27*w,44*w),w,17,3,54):'';
    const second=solar(b),frames=matchingFrames(station,stationRows(b));
    // Each solar fix already requires exact agreement with the separately printed Root row.
    const x=first&&second&&(first.frame!==second.frame||first.xyz.some((v,i)=>v!==second.xyz[i]))?null:first??second;
    const p5=frames.find(row=>row.frame==='p5_l2');
    const fix=x?{...x,at,stationFrames:frames,...(p5?{p5l2:p5.xyz}:{})}:null;
    const basic=!fix&&/\bFPS\s*[: ]\s*[0-9]/i.test(b)&&!/SolarSystem|Root\s+Pos|Zone:/i.test(b);
    let hangar=null,seat=null;
    if(!basic){
      const top=gray.subarray(0,42*w);
      const text=read(top,w,42,3,38),p=hangarPose(text);
      if(p){
        const other=read(top,w,42,3,54),q=hangarPose(other);
        const near=(a,b)=>a&&b&&a.xyz.every((v,i)=>Math.abs(v-b.xyz[i])<=0.5);
        if(near(p,q)){
          if(p.frame===q.frame)hangar=p;
          else if(p.frame.replace(/_\d+$/,'')===q.frame.replace(/_\d+$/,'')){
            const third=hangarPose(read(gray.subarray(16*w,29*w),w,13,3,45));
            // The narrow crop can misread the hangar name. Vote on the instance ID separately.
            if(near(p,third))hangar=[p,q].find(h=>h.frame.split('_').pop()===third.frame.split('_').pop())??null;
          }
        }
        const a=shipSeat(text),b=shipSeat(other);
        if(a&&b?.id===a.id&&near(a,b))seat=a;
      }
    }
    return {fix,frames,hangar,seat,at,basic};
  },close(){api.End();core.destroy(api);}};
}
if(parentPort){
  const reader=await openHudReader(workerData);
  parentPort.on('message',({pixels,at,stationOnly,mapLeg,planetRows,body})=>{
    try{parentPort.postMessage(reader[mapLeg?'mapLeg':stationOnly?'stations':'read'](Buffer.from(pixels,'base64'),mapLeg?330:720,mapLeg?60:96,at,planetRows?Buffer.from(planetRows,'base64'):null,body));}
    catch{parentPort.postMessage(null);}
  });
}
