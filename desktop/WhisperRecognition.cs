using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

internal sealed partial class KoreanRecognition {
    sealed class WhisperFile {public WhisperSegment[] transcription {get;set;}}
    sealed class WhisperSegment {public string text {get;set;} public WhisperToken[] tokens {get;set;}}
    sealed class WhisperToken {public string text {get;set;} public double p {get;set;}}
    internal static readonly string WhisperFolder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"whisper");
    static readonly SemaphoreSlim whisperSlot=new SemaphoreSlim(1,1);
    static string ReplyKey(string s){
        s=Regex.Replace((s??"").ToLowerInvariant(),@"[\s.,!，。！]","");
        if(s=="ok"||s=="okay"||s=="오케이")return "오케이";
        if(s=="yes"||s=="예스")return "예스";
        return s;
    }
    internal static bool HasActiveSamples(byte[] pcm,int length=-1){
        int n=length<0?pcm.Length:length;
        for(int i=0;i+1<n;i+=2)if(Math.Abs((int)(short)(pcm[i]|pcm[i+1]<<8))>450)return true;
        return false;
    }
    static bool HasVoice(byte[] pcm){
        int active=0;
        for(int i=0;i+319<pcm.Length;i+=320){
            double energy=0;for(int j=i;j<i+320;j+=2){double v=(short)(pcm[j]|pcm[j+1]<<8);energy+=v*v;}
            if(energy>160*160*160&&++active>=7)return true;
        }
        return false;
    }
    static void WriteWave(Stream output,byte[] pcm){
        using(var w=new BinaryWriter(output)){
            w.Write(Encoding.ASCII.GetBytes("RIFF"));w.Write(36+pcm.Length);w.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
            w.Write(16);w.Write((short)1);w.Write((short)1);w.Write(16000);w.Write(32000);w.Write((short)2);w.Write((short)16);
            w.Write(Encoding.ASCII.GetBytes("data"));w.Write(pcm.Length);w.Write(pcm);
        }
    }
    // Decode a complete utterance only. Preserve a clear Vosk result and specialized cargo/receipt evidence.
    internal static Phrase Refine(Phrase first,byte[] pcm,bool routeQuestion,CancellationToken cancel){
        if(first==null||pcm==null||pcm.Length<3200||pcm.Length>640000)return first;
        var original=CompanionOverlay.RouteReply(first.text);
        if(routeQuestion&&original.HasValue&&first.Confidence>=.85f||
           !routeQuestion&&first.Confidence>=.90f&&!String.IsNullOrWhiteSpace(first.text)||
           first.CargoReadback!=null||first.PlaceOption>0||first.ReceiptPairHint!=null||first.SuggestedQuantity>0||!HasVoice(pcm))return first;
        var exe=Path.Combine(WhisperFolder,"whisper-cli.exe");
        if(!File.Exists(exe)||!File.Exists(Path.Combine(WhisperFolder,"ggml-small-q5_1.bin"))||!whisperSlot.Wait(0))return first;
        var clock=Stopwatch.StartNew();string dest=Path.Combine(Path.GetTempPath(),"stam-asr-"+Guid.NewGuid().ToString("N"));
        try{
            int context=Math.Min(1500,Math.Max(256,(int)Math.Ceiling(pcm.Length/640.0)+80));
            using(var process=new Process()){
                process.StartInfo=new ProcessStartInfo(exe,"-m ggml-small-q5_1.bin -l ko -ng -t 4 -bs 1 -bo 1 -nf -np -nt -ac "+context+" -ojf -of \""+dest+"\" -f -"){
                    WorkingDirectory=WhisperFolder,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
                cancel.ThrowIfCancellationRequested();
                process.Start();
                using(cancel.Register(()=>{try{if(!process.HasExited)process.Kill();}catch(InvalidOperationException){}})){
                    try{
                        process.PriorityClass=ProcessPriorityClass.BelowNormal;
                        process.BeginOutputReadLine();process.BeginErrorReadLine();
                        WriteWave(process.StandardInput.BaseStream,pcm);
                        while(!process.WaitForExit(100)){
                            cancel.ThrowIfCancellationRequested();
                            try{process.Refresh();first.WhisperPeak=Math.Max(first.WhisperPeak,process.PeakWorkingSet64);}catch(InvalidOperationException){}
                            if(clock.ElapsedMilliseconds>20000)return first;
                        }
                        cancel.ThrowIfCancellationRequested();
                        if(process.ExitCode!=0||!File.Exists(dest+".json"))return first;
                    }finally{try{if(!process.HasExited)process.Kill();}catch(InvalidOperationException){}}
                }
            }
            var decoded=new JavaScriptSerializer().Deserialize<WhisperFile>(File.ReadAllText(dest+".json",Encoding.UTF8));
            var text=new StringBuilder();double prob=0;int count=0;
            foreach(var seg in decoded.transcription){
                text.Append(seg.text);
                foreach(var t in seg.tokens)if(!t.text.StartsWith("[_")&&Regex.IsMatch(t.text,@"[\p{L}\p{N}\uFFFD]")){prob+=t.p;count++;}
            }
            string words=text.ToString().Trim();float score=count==0?0:(float)(prob/count);
            first.WhisperText=words;
            if(words.Length==0||words.Length>256||!Regex.IsMatch(words,@"[\p{L}\p{N}]"))return first;
            if(routeQuestion){
                bool? intent=CompanionOverlay.RouteReply(words);
                if(!intent.HasValue){
                    if(score>=.76f&&Regex.IsMatch(words,"근데|그런데|말고|대신|빼고|제외|추가|바꿔")){
                        first.text=words;first.result=new[]{new Word{word=words,conf=score}};
                    }
                    return first;
                }
                if(original.HasValue&&original!=intent)return first;
                // Before changing a route, require a second acoustic decoding of the same complete reply.
                var check=CheckRecording(pcm,routeGrammar,cancel);
                bool agreed=check!=null&&check.Confidence>=.78f&&ReplyKey(check.text)==ReplyKey(words);
                if(!agreed||score<.25f)return first;
                first.ConfirmedRouteReply=true;
            }else if(score<.80f||score<first.Confidence)return first;
            first.text=words;first.result=new[]{new Word{word=words,conf=score}};return first;
        }catch(OperationCanceledException){throw;}
         catch(Exception e){Trace.WriteLine("Whisper: "+e.Message);return first;}
        finally{
            first.WhisperMs=clock.ElapsedMilliseconds;
            try{File.Delete(dest+".json");}catch(IOException){}catch(UnauthorizedAccessException){}
            whisperSlot.Release();
        }
    }
}
