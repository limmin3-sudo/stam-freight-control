using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class NavigationUpdate {
    const string Feed = "https://limmin3-sudo.github.io/stam-freight-control/data/desktop-release.json";
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    public sealed class Release {
        public string status {get;set;}
        public string version {get;set;}
        public string url {get;set;}
        public string sha256 {get;set;}
        public long bytes {get;set;}
    }
    static Version Number(string tag) {
        if (!Regex.IsMatch(tag ?? "", @"^app\.\d+\.\d+\.\d+$")) throw new InvalidDataException("version");
        return new Version(tag.Substring(4));
    }
    internal static bool HasUpgrade(Release release, string installed) {
        if (release == null || release.status != "published") throw new InvalidDataException("release");
        if (Number(release.version) <= Number(installed)) return false;
        string expected = "https://github.com/limmin3-sudo/stam-freight-control/releases/download/" +
            release.version + "/STAM-" + release.version + "-win-x64.zip";
        if (release.url != expected || !Regex.IsMatch(release.sha256 ?? "", "^[a-fA-F0-9]{64}$") ||
            release.bytes <= 0 || release.bytes > 4L*1024*1024*1024) throw new InvalidDataException("package metadata");
        return true;
    }
    static HttpResponseMessage Get(HttpClient http,string url,bool asset) {
        var uri = new Uri(url);
        for(int i=0;i<6;i++) {
            bool trusted = asset ? (uri.Host=="github.com" || uri.Host=="release-assets.githubusercontent.com" || uri.Host=="objects.githubusercontent.com") : uri.Host=="limmin3-sudo.github.io";
            if(!trusted || uri.Scheme!="https" || !uri.IsDefaultPort || uri.UserInfo.Length>0)throw new InvalidDataException("redirect");
            var response=http.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead).GetAwaiter().GetResult();
            int code=(int)response.StatusCode;
            if(code>=300 && code<=399 && response.Headers.Location!=null){
                uri=new Uri(uri,response.Headers.Location);response.Dispose();continue;
            }
            if(!response.IsSuccessStatusCode){response.Dispose();throw new IOException("HTTP "+code);}
            return response;
        }
        throw new InvalidDataException("redirect limit");
    }
    internal static void Download(Stream source,FileStream file,Release release,Action<int> progress){
        var buffer=new byte[131072];long total=0;int count,last=-1;
        using(var hash=SHA256.Create()){
            while((count=source.Read(buffer,0,buffer.Length))>0){
                total+=count;if(total>release.bytes)throw new InvalidDataException("size");
                file.Write(buffer,0,count);hash.TransformBlock(buffer,0,count,buffer,0);
                int pct=(int)(100L*total/release.bytes);if(pct!=last){progress(pct);last=pct;}
            }
            hash.TransformFinalBlock(buffer,0,0);
            if(total!=release.bytes || !String.Equals(BitConverter.ToString(hash.Hash).Replace("-",""),release.sha256,StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("checksum");
        }
        file.Flush();file.Position=0;
    }
    internal static List<string> Extract(Stream archive,string folder,string version){
        string prefix="STAM-"+version+"-win-x64/";
        var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var files=new List<string>();
        using(var zip=new ZipArchive(archive,ZipArchiveMode.Read,true)){
            foreach(var entry in zip.Entries){
                string raw=entry.FullName.Replace('\\','/');
                if(!raw.StartsWith(prefix,StringComparison.Ordinal))throw new InvalidDataException("package layout");
                string name=raw.Substring(prefix.Length).TrimEnd('/');
                if(name.Length==0)continue;
                foreach(string part in name.Split('/')){
                    if(part.Length==0||part=="."||part==".."||part.EndsWith(".")||part.EndsWith(" ")||
                        part.IndexOfAny(Path.GetInvalidFileNameChars())>=0||Regex.IsMatch(part,@"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)",RegexOptions.IgnoreCase))
                        throw new InvalidDataException("package path");
                }
                if(raw.EndsWith("/"))continue;
                if(!names.Add(name))throw new InvalidDataException("duplicate file");
                string to=Path.Combine(folder,name);
                Directory.CreateDirectory(Path.GetDirectoryName(to));
                using(var source=entry.Open())using(var dest=new FileStream(to,FileMode.CreateNew))source.CopyTo(dest);
                files.Add(name);
            }
        }
        if(!names.Contains("STAM.exe")||!names.Contains("STAM-Update.exe")||ReadVersion(folder)!=version)
            throw new InvalidDataException("incomplete application");
        return files;
    }
    static string ReadVersion(string root){
        return Json.Deserialize<Dictionary<string,string>>(File.ReadAllText(Path.Combine(root,"app","desktop","version.json")))["version"];
    }
    // A user may keep other files beside the portable app. Replace only files from this release.
    internal static void Install(string root,string staged,string backup,List<string> files){
        var applied=new List<string>();
        try{
            foreach(string name in files){
                string target=Path.Combine(root,name),original=Path.Combine(backup,name);
                for(string dir=Path.GetDirectoryName(target);dir!=root;dir=Path.GetDirectoryName(dir)){
                    if(dir==null)throw new InvalidDataException("target");
                    if(Directory.Exists(dir)&&(File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException("linked directory");
                }
                if(File.Exists(target)&&(File.GetAttributes(target)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException("linked file");
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                string source=Path.Combine(staged,name);
                if(File.Exists(target)){
                    Directory.CreateDirectory(Path.GetDirectoryName(original));
                    File.Replace(source,target,original,true);
                }else File.Move(source,target);
                applied.Add(name);
            }
        }catch{
            applied.Reverse();
            foreach(string name in applied){
                string target=Path.Combine(root,name),original=Path.Combine(backup,name);
                if(File.Exists(original))File.Replace(original,target,null,true);else File.Delete(target);
            }
            throw;
        }
    }
    internal static void Handoff(Process parent,string exe,string stage,List<string> files,Action ready,Func<string> confirm){
        string root=Path.GetDirectoryName(exe);
        foreach(string alias in new[]{"STAM-Navigation-Review.exe","STAM-Navigation-Dock-Review.exe","STAM-Flight.exe","STAM-Flight-HUD.exe"}){
            if(!File.Exists(Path.Combine(root,alias))||files.Contains(alias))continue;
            File.Copy(Path.Combine(stage,"new","STAM.exe"),Path.Combine(stage,"new",alias));files.Add(alias);
        }
        ready();
        if(confirm()!="APPLY")return;
        if(!parent.WaitForExit(30000))throw new IOException("app still open");
        try{Install(root,Path.Combine(stage,"new"),Path.Combine(stage,"previous"),files);}
        finally{Process.Start(new ProcessStartInfo(exe){WorkingDirectory=root,UseShellExecute=false});}
    }
    static void Send(string text){Console.WriteLine(text);Console.Out.Flush();}
    static int Main(string[] args){
        if(args.Length!=2)return 2;
        string stage=null;bool handed=false,success=false;
        try{
            ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
            using(var parent=Process.GetProcessById(Int32.Parse(args[0],CultureInfo.InvariantCulture)))
            using(var handler=new HttpClientHandler{AllowAutoRedirect=false})
            using(var http=new HttpClient(handler){Timeout=TimeSpan.FromSeconds(45)}){
                string exe=parent.MainModule.FileName,root=Path.GetDirectoryName(exe);
                if(!Regex.IsMatch(Path.GetFileName(exe),@"^STAM(?:-Navigation-(?:Dock-)?Review|-Flight(?:-HUD)?)?\.exe$",RegexOptions.IgnoreCase))return 2;
                Release release;
                using(var response=Get(http,Feed+"?t="+DateTime.UtcNow.Ticks,false)){
                    response.Content.LoadIntoBufferAsync(65536).GetAwaiter().GetResult();
                    release=Json.Deserialize<Release>(response.Content.ReadAsStringAsync().GetAwaiter().GetResult().TrimStart('\uFEFF'));
                }
                if(!HasUpgrade(release,ReadVersion(root))){Send("CURRENT");return 0;}
                using(var updateLock=new FileStream(Path.Combine(root,".stam-update.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None,1,FileOptions.DeleteOnClose)){
                if(!HasUpgrade(release,ReadVersion(root))){Send("CURRENT");return 0;}
                stage=Path.Combine(root,".stam-update-"+Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(stage);string staged=Path.Combine(stage,"new");
                List<string> files;
                using(var response=Get(http,release.url,true))
                using(var stream=response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
                using(var zip=new FileStream(Path.Combine(stage,"package.zip"),FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None,131072,FileOptions.DeleteOnClose)){
                    if(stream.CanTimeout)stream.ReadTimeout=60000;
                    Download(stream,zip,release,p=>Send("DOWNLOAD "+p));
                    Send("VERIFY");files=Extract(zip,staged,release.version);
                }
                Handoff(parent,exe,stage,files,()=>Send("READY"),()=>{var reply=Console.ReadLine();handed=reply=="APPLY";return reply;});
                }
            }
            success=true;return 0;
        }catch(Exception e){
            if(handed)MessageBox.Show((args[1]=="en"?"Update failed. ":"업데이트를 완료하지 못했습니다. ")+e.Message,"STAM");
            else Send("ERROR "+e.GetType().Name);
            return 1;
        }finally{
            if(stage!=null && Directory.Exists(stage) && (!handed||success)){
                // Keep backups if cleanup itself is interrupted.
                try{Directory.Delete(stage,true);}catch(IOException){}catch(UnauthorizedAccessException){}
            }
        }
    }
}
