// Compare glyph strokes against the surrounding panel rather than comparing
// background pixels on a translucent mobiGlas window.
export function offerGlyphs(pixels:Uint8ClampedArray,width:number,height:number){
 const gray=new Uint8Array(width*height),ink=new Uint8Array(gray.length);
 for(let i=0;i<gray.length;i++)gray[i]=Math.min(pixels[4*i]!,pixels[4*i+1]!,pixels[4*i+2]!);
 for(let y=3;y<height-3;y++)for(let x=3;x<width-3;x++){
  const i=y*width+x,v=gray[i]!;
  const contrast=v-Math.min(gray[i-3]!,gray[i+3]!,gray[i-3*width]!,gray[i+3*width]!);
  ink[i]=v>=172&&contrast>=62?2:v>=105&&contrast>=29?1:0;
 }
 return {ink,width,height};
}
type Glyphs=ReturnType<typeof offerGlyphs>;
export function sameOfferGlyphs(prior:Glyphs,current:Glyphs){
 const {width,height}=prior;
 if(width!==current.width||height!==current.height)return false;
 const a=prior.ink,b=current.ink,side=10;
 const differences=(x:number,y:number,endX:number,endY:number,dx:number,dy:number,max:number)=>{
  let miss=0;
  for(let j=y;j<endY;j++)for(let i=x;i<endX;i++){
   const index=j*width+i,old=a[index],next=b[index+dy*width+dx];
   if((old===2&&next===0||old===0&&next===2)&&++miss>max)return miss;
  }
  return miss;
 };
 let unaligned=0,residual=0;
 for(let y=3;y<height-3;y+=side)for(let x=3;x<width-3;x+=side){
  const endX=Math.min(width-3,x+side),endY=Math.min(height-3,y+side);
  const direct=differences(x,y,endX,endY,0,0,3);
  if(!direct)continue;
  unaligned++;
  let best=direct;
  // Small head movements shift the interface. Limit registration to three
  // pixels; unrelated letters at another position are never a substitute.
  for(let dy=-3;dy<=3&&best;dy++)for(let dx=-3;dx<=3&&best;dx++)
   best=Math.min(best,differences(x,y,endX,endY,dx,dy,best-1));
  if(best>3)return false;
  residual+=best;
 }
 // If the panel was stationary, even an isolated differing numeral matters.
 return residual===0||unaligned>=12;
}
