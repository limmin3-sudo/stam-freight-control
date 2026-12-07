import {glyphMasks} from './hud-font.mjs';

// The two right-aligned rows use a 7.5 physical pixel cell, with a 13 px baseline interval.
export const stripTop=18, stripHeight=52, width=720;
export function captureHeight(top){
  return top===0?96:top===6?64:top===stripTop?stripHeight:top===31?39:top===44?26:0;
}
const templates=Object.fromEntries(Object.entries(glyphMasks).map(([ch, masks])=>
  [ch,masks.map(mask=>Buffer.from(mask,'base64'))]));
const bits=Uint8Array.from({length:256},(_,v)=>v.toString(2).replaceAll('0','').length);
const axis=/^(-?\d{1,12}\.\d{4}km|-?\d{1,12}\.\d{2}m)$/;
function cell(pixels,top,n,edge){
  const left=Math.floor(edge-7.5*n),right=Math.floor(edge-7.5*(n-1)),rows=new Uint8Array(12);
  for(let y=0;y<12;y++){
    const offset=(top+y)*width;
    for(let x=left;x<right;x++)if(pixels[offset+x]>=145)rows[y]|=1<<(x-left);
  }
  return rows;
}
function distance(rows,ch,shift=0){
  let best=96;
  for(const mask of templates[ch]){
    let d=0;
    for(let y=0;y<12&&d<best;y++){
      const m=shift<0?mask[y]>>1:(mask[y]<<shift)&255;
      d+=bits[rows[y]^m];
    }
    best=Math.min(best,d);
  }
  return best;
}
function recognize(rows,alphabet){
  let best=99,second=99,letter='';
  for(const ch of alphabet){
    const d=distance(rows,ch);
    if(d<best){second=best;best=d;letter=ch;}
    else second=Math.min(second,d);
  }
  // A missing minus or decimal point would change a coordinate by orders of magnitude.
  if(letter==='-'&&rows.every((v,y)=>y===5?/^(?:11|111|1111)0*$/.test(v.toString(2)):v===0))return letter;
  if(' .-:'.includes(letter))return best===0&&second>0?letter:null;
  return best<=5&&second>=best+2?letter:null;
}
function row(pixels,top,solar,edge){
  let n=1;
  const next=()=>cell(pixels,top,n++,edge);
  function literal(value){
    for(const ch of [...value].reverse()){
      const pixels=next(),score=Math.min(distance(pixels,ch),distance(pixels,ch,-1),distance(pixels,ch,1));
      if(score>(ch===' '?0:7))return false;
    }
    return true;
  }
  let suffix='',colon=false;
  while(n<=62){
    const ch=recognize(next(),'0123456789-.km :');
    if(ch===null)return null;
    if(ch===':'){colon=true;break;}
    suffix=ch+suffix;
  }
  const fields=suffix.slice(1).split(' ');
  if(!colon||suffix[0]!==' '||fields.length!==3||!fields.every(s=>axis.test(s))||!literal(' Pos'))return null;
  const xyz=fields.map(s=>parseFloat(s)*(s.endsWith('km')?1000:1));
  if(solar==='planet'){
    const planet=recognize(next(),'1234');
    if(!planet)return null;
    const atName=n;
    for(const prefix of ['stanton','Stanton']){
      n=atName;
      if(literal('Zone: '+prefix))return {frame:'stanton'+planet,xyz};
    }
    return null;
  }
  if(!solar)return literal('Root')?{xyz}:null;
  let id='';
  while(n<=87){
    const ch=recognize(next(),'0123456789 ');
    if(ch===' ')break;
    if(ch===null||id.length>=20)return null;
    id=ch+id;
  }
  return n+10<=Math.floor(714/7.5)&&id&&literal('SolarSystem')?{frame:'SolarSystem_'+id,xyz}:null;
}
export function readCoordinates(pixels,top=0){
  const height=captureHeight(top);
  if(!height||pixels.length!==height*width)return null;
  for(const solarY of [19,32,45]){
    if(solarY<top||solarY+13+12>top+height)continue;
    const roots=[714,714.5].map(edge=>row(pixels,solarY+13-top,false,edge)).filter(Boolean);
    if(!roots.length)continue;
    const matches=[714,714.5].map(edge=>row(pixels,solarY-top,true,edge))
      .filter(s=>s&&roots.some(root=>s.xyz.every((v,i)=>v===root.xyz[i])));
    if(matches.length&&matches.every(s=>s.frame===matches[0].frame&&s.xyz.every((v,i)=>v===matches[0].xyz[i]))){
      const fix=matches[0],y=solarY-13-top;
      if(y>=0){
        const bodies=[714,714.5].map(edge=>row(pixels,y,'planet',edge)).filter(Boolean);
        if(bodies.length&&bodies.every(b=>b.frame===bodies[0].frame&&b.xyz.every((v,i)=>v===bodies[0].xyz[i])))fix.stationFrames=[bodies[0]];
      }
      return fix;
    }
  }
  return null;
}
