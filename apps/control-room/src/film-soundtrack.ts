// The HD and 4K picture share one English mix. Native video controls are the
// clock, including seeks, buffering, mute, and playback-rate changes.
export function filmSoundtrack(video:HTMLVideoElement,url:string,onFailure:()=>void) {
  const ctx=new AudioContext();
  const original=ctx.createMediaElementSource(video);
  // Keep the native media clock connected while silencing the embedded mix.
  const silent=ctx.createGain();silent.gain.value=0;
  original.connect(silent);silent.connect(ctx.destination);
  const gain=ctx.createGain();
  gain.connect(ctx.destination);
  const abort=new AbortController();
  let buffer:AudioBuffer|undefined;
  let playing:AudioBufferSourceNode|undefined;
  let sourceTime=0,videoTime=0,rate=1,buffering=false;
  const stop=()=>{
    if(playing){playing.stop();playing.disconnect();playing=undefined;}
  };
  const volume=()=>{gain.gain.value=video.muted?0:video.volume;};
  const sync=()=>{
    if(!buffer||buffering||video.paused||video.ended||video.seeking||video.readyState<3){
      stop();return;
    }
    const now=video.currentTime;
    if(now>=buffer.duration){stop();return;}
    if(playing&&rate===video.playbackRate&&Math.abs(videoTime+(ctx.currentTime-sourceTime)*rate-now)<.09)return;
    stop();
    playing=ctx.createBufferSource();playing.buffer=buffer;
    rate=video.playbackRate;playing.playbackRate.value=rate;playing.connect(gain);
    videoTime=now;sourceTime=ctx.currentTime;playing.start(0,now);
  };
  const listen=(event:string,fn:()=>void)=>video.addEventListener(event,fn,{signal:abort.signal});
  listen('playing',()=>{buffering=false;sync();});
  listen('waiting',()=>{buffering=true;stop();});
  for(const name of ['pause','ended','seeking','emptied'])listen(name,stop);
  for(const name of ['seeked','ratechange','timeupdate'])listen(name,sync);
  listen('volumechange',volume);
  volume();
  let pending:Promise<void>|undefined;
  const prepare=()=>{
    pending??=Promise.all([ctx.resume(),fetch(url,{signal:abort.signal}).then(async res=>{
      if(!res.ok)throw Error('English soundtrack unavailable');
      buffer=await ctx.decodeAudioData(await res.arrayBuffer());
    })]).then(()=>{if(!abort.signal.aborted)sync();}).catch(error=>{
      pending=undefined;
      if(!abort.signal.aborted){video.pause();onFailure();}
      throw error;
    });
    return pending;
  };
  return {prepare,close(){
    abort.abort();stop();original.disconnect();silent.disconnect();gain.disconnect();void ctx.close();
  }};
}
