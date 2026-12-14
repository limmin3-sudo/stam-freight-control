import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';

// Large PNG assets are re-encoded as lossless WebP in the built site only.
// Source images stay untouched. A conversion is kept only when every RGBA
// value, including the colour under transparent pixels, decodes identically.
const MIN_BYTES=200_000;
const cacheDir=new URL('./node_modules/.cache/stam-lossless-webp/',import.meta.url);
const special=/[\\^$.*+?()[\]{}|]/g;

async function encode(sharp,png){
 const key=createHash('sha256').update(png).digest('hex');
 const cached=new URL(key+'.webp',cacheDir);
 try{const hit=await readFile(cached);return hit.length?hit:null;}catch{}
 const webp=await sharp(png).webp({lossless:true,effort:4,exact:true}).toBuffer();
 const [a,b]=await Promise.all([png,webp].map(buf=>sharp(buf).ensureAlpha().raw().toBuffer({resolveWithObject:true})));
 const identical=a.info.width===b.info.width&&a.info.height===b.info.height&&a.info.depth===b.info.depth&&a.data.equals(b.data);
 const result=identical&&webp.length<png.length?webp:null;
 await mkdir(cacheDir,{recursive:true});
 await writeFile(cached,result??Buffer.alloc(0));
 return result;
}

export function losslessWebp({disabled=process.env.STAM_KEEP_PNG==='1'}={}){
 return {
  name:'stam-lossless-webp',
  apply:'build',
  enforce:'post',
  async generateBundle(_options,bundle){
   if(disabled)return;
   let sharp;
   try{sharp=(await import('sharp')).default;}catch{this.warn('sharp unavailable; PNG assets kept');return;}
   const pngs=Object.values(bundle).filter(f=>f.type==='asset'&&f.fileName.endsWith('.png')&&f.source?.length>=MIN_BYTES);
   const renames=new Map();let before=0,after=0;
   const queue=[...pngs];
   await Promise.all(Array.from({length:Math.max(1,Math.min(4,availableParallelism()))},async()=>{
    for(let asset;(asset=queue.shift());){
     const webp=await encode(sharp,Buffer.from(asset.source));
     if(!webp?.length)continue;
     const fileName=asset.fileName.replace(/\.png$/,'.webp');
     before+=asset.source.length;after+=webp.length;
     renames.set(asset.fileName,fileName);
     delete bundle[asset.fileName];
     this.emitFile({type:'asset',fileName,source:webp});
    }
   }));
   if(!renames.size)return;
   // Hashed names are unique, so the base name identifies every reference
   // in scripts, stylesheets and HTML regardless of the relative prefix.
   const pattern=new RegExp([...renames.keys()].map(n=>n.split('/').pop().replace(special,'\\$&')).join('|'),'g');
   const swap=name=>name.replace(/\.png$/,'.webp');
   for(const file of Object.values(bundle)){
    if(file.type==='chunk')file.code=file.code.replace(pattern,swap);
    else if(typeof file.source==='string'&&/\.(css|html|js|json)$/.test(file.fileName))file.source=file.source.replace(pattern,swap);
   }
   console.log(`lossless WebP: ${renames.size} PNG assets ${(before/1048576).toFixed(1)} MB -> ${(after/1048576).toFixed(1)} MB`);
  },
 };
}
