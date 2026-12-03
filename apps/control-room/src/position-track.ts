import type {PlayerFix} from '../../../integration/log/live-client.mjs';

export const fixLifetime = 4000;

export function appendFix(track:PlayerFix[],fix:PlayerFix|null){
 if(!fix)return track.length?[]:track;
 const previous=track.at(-1);
 if(previous&&fix.at<previous.at)return track;
 if(previous?.at===fix.at){
  if(fix.frame!==previous.frame||fix.xyz.some((v,i)=>v!==previous.xyz[i]))return track;
  if((!fix.place||previous.place)&&(!fix.local||previous.local))return track;
  return [...track.slice(0,-1),{...fix,place:previous.place??fix.place,local:previous.local??fix.local}];
 }
 if(!previous||previous.frame!==fix.frame)return [fix];
 return [...track.slice(-119),fix];
}

export type Plane='XY'|'XZ'|'YZ';

// Distances stay in the coordinate system printed by the HUD. A change of local
// object starts a new trail even when the solar frame stays the same.
export function movementPlot(track:PlayerFix[],useLocal:boolean,plane:Plane){
 const last=track.at(-1);
 if(!last)return null;
 const local=useLocal?last.local:undefined;
 let first=track.length-1;
 while(first>0&&(!local||track[first-1]!.local?.frame===local.frame))first--;
 const points=track.slice(first).map(f=>local?f.local!.xyz:f.xyz);
 const origin=points[0]!;
 const a=plane==='YZ'?1:0,b=plane==='XY'?1:2;
 const delta=points.map(p=>[p[a]!-origin[a]!,p[b]!-origin[b]!] as const);
 const extent=Math.max(local?1:10,...delta.map(([x,y])=>Math.max(Math.abs(x),Math.abs(y))));
 const unit=10**Math.floor(Math.log10(extent));
 const radius=([1,2,5,10].find(step=>step*unit>=extent)??10)*unit;
 const segment=track.slice(first);
 const anchors=segment.flatMap((fix,index)=>fix.place&&fix.place!==segment[index-1]?.place?[{place:fix.place,index}]:[]);
 const projected=delta.map(([x,y])=>[100+90*x/radius,100-90*y/radius] as const);
 const segments:(typeof projected)[]=[];
 for(const [index,point] of projected.entries()){
  if(index===0||segment[index]!.at-segment[index-1]!.at>fixLifetime)segments.push([]);
  segments.at(-1)!.push(point);
 }
 return {points:projected,segments,radius,anchors};
}
