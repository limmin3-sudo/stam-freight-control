using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class NumericVoice : IDisposable {
    readonly SemaphoreSlim gate=new SemaphoreSlim(1,1);
    readonly object sync=new object();
    Process worker;
    bool closed;

    internal static string Slot(string kind,decimal value){return "@"+kind+"/"+value.ToString("0.##",CultureInfo.InvariantCulture);}
    internal static string TextSlot(string text){
        return "@speech/"+Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(text));
    }
    Process GetWorker(){
        lock(sync){
            if(closed)throw new ObjectDisposedException("NumericVoice");
            if(worker!=null&&!worker.HasExited)return worker;
            if(worker!=null)worker.Dispose();
            string dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"voice");
            var info=new ProcessStartInfo(Path.Combine(dir,"runtime","python.exe"),"-I -B -u serve.py --numbers"){
                WorkingDirectory=dir,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
            };
            worker=Process.Start(info);
            worker.ErrorDataReceived+=(s,e)=>{};
            worker.BeginErrorReadLine();
            return worker;
        }
    }
    void StopWorker(){
        lock(sync){
            if(worker==null)return;
            try{worker.StandardInput.Close();if(!worker.HasExited)worker.Kill();}catch(InvalidOperationException){}catch(IOException){}
            worker.Dispose();worker=null;
        }
    }
    internal async Task<byte[]> Render(string slot,bool english,CancellationToken token){
        await gate.WaitAsync(token);
        try{
            var parts=slot.Substring(1).Split(new[]{'/'},2);
            var p=GetWorker();
            string line=new JavaScriptSerializer().Serialize(new {kind=parts[0],value=parts[1],lang=english?"en":"ko"});
            p.StandardInput.WriteLine(line);p.StandardInput.Flush();
            using(var limit=CancellationTokenSource.CreateLinkedTokenSource(token)){
                var timeout=Task.Delay(parts[0]=="speech"?60000:15000,limit.Token);
                while(true){
                    var read=p.StandardOutput.ReadLineAsync();
                    if(await Task.WhenAny(read,timeout)!=read){token.ThrowIfCancellationRequested();throw new TimeoutException();}
                    var data=await read;
                    if(data==null||data.StartsWith("STAM-ERROR"))throw new IOException("Number speech failed");
                    if(data.StartsWith("STAM-WAV ",StringComparison.Ordinal)){
                        limit.Cancel();
                        return Convert.FromBase64String(data.Substring(9));
                    }
                }
            }
        }catch{StopWorker();throw;}
        finally{gate.Release();}
    }
    public void Dispose(){lock(sync)closed=true;StopWorker();}
}
