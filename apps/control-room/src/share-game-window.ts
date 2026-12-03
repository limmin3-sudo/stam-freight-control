export async function shareGameWindow(signal:AbortSignal,onVideo:(video:HTMLVideoElement)=>void){
 const stream=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'window'},audio:false});
 const source=stream.getVideoTracks()[0],video=document.createElement('video');
 let end:()=>void=()=>{};
 const ended=new Promise<void>(resolve=>{end=resolve;});
 const stop=()=>{stream.getTracks().forEach(track=>track.stop());end();};
 try{
  if(signal.aborted)return;
  if(source?.getSettings().displaySurface!=='window')throw Error('window-required');
  signal.addEventListener('abort',stop,{once:true});
  source.addEventListener('ended',stop,{once:true});
  video.muted=true;video.srcObject=stream;await video.play();
  if(signal.aborted||source.readyState==='ended')return;
  onVideo(video);await ended;
 }finally{
  signal.removeEventListener('abort',stop);source?.removeEventListener('ended',stop);
  stop();video.pause();video.srcObject=null;
 }
}
