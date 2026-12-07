using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

internal static class NavigationUpdateCheck {
    const string tag="app.9.0.1";
    static void Check(bool condition,string message){if(!condition)throw new Exception(message);Console.WriteLine("PASS "+message);}
    static void Reject(Action action,string message){
        try{action();}catch(IOException){Check(true,message);return;}catch(InvalidDataException){Check(true,message);return;}
        throw new Exception(message);
    }
    static void Add(ZipArchive zip,string name,byte[] data){
        using(var stream=zip.CreateEntry("STAM-"+tag+"-win-x64/"+name).Open())stream.Write(data,0,data.Length);
    }
    static int Main(string[] args){
        if(args.Length==0){File.WriteAllText("restart-ok.txt",File.ReadAllText("app/desktop/version.json"));return 0;}
        if(args[0]=="--old"){while(!File.Exists("quit.flag"))Thread.Sleep(30);return 0;}
        string root=Path.GetFullPath(args[0]),stage=Path.Combine(root,"stage"),exe=Path.Combine(root,"STAM.exe");
        Directory.CreateDirectory(stage);Directory.CreateDirectory(Path.Combine(root,"app","desktop"));
        File.WriteAllText(Path.Combine(root,"app","desktop","version.json"),"{\"version\":\"app.9.0.0\"}");
        File.WriteAllText(Path.Combine(root,"settings.txt"),"existing preference");
        File.Copy(Process.GetCurrentProcess().MainModule.FileName,exe);
        using(var archive=new MemoryStream()){
            using(var zip=new ZipArchive(archive,ZipArchiveMode.Create,true)){
                Add(zip,"STAM.exe",File.ReadAllBytes(exe));Add(zip,"STAM-Update.exe",new byte[]{1});
                Add(zip,"app/desktop/version.json",Encoding.UTF8.GetBytes("{\"version\":\""+tag+"\"}"));
            }
            string sha;using(var hash=SHA256.Create())sha=BitConverter.ToString(hash.ComputeHash(archive.ToArray())).Replace("-","");
            var release=new NavigationUpdate.Release{version=tag,status="published",url="https://github.com/limmin3-sudo/stam-freight-control/releases/download/"+tag+"/STAM-"+tag+"-win-x64.zip",sha256=sha,bytes=archive.Length};
            Check(NavigationUpdate.HasUpgrade(release,"app.9.0.0")&&!NavigationUpdate.HasUpgrade(release,tag)&&!NavigationUpdate.HasUpgrade(release,"app.10.0.0"),"only newer versions");
            using(var zip=new FileStream(Path.Combine(stage,"package.zip"),FileMode.CreateNew)){
                archive.Position=0;release.sha256=new string('0',64);
                Reject(()=>NavigationUpdate.Download(archive,zip,release,p=>{}),"damaged download rejected");
                release.sha256=sha;archive.Position=0;zip.SetLength(0);
                NavigationUpdate.Download(archive,zip,release,p=>{});
                var files=NavigationUpdate.Extract(zip,Path.Combine(stage,"new"),tag);
                using(var old=Process.Start(new ProcessStartInfo(exe,"--old"){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true})){
                    NavigationUpdate.Handoff(old,exe,stage,files,()=>File.WriteAllText(Path.Combine(root,"quit.flag"),""),()=>"APPLY");
                }
                string marker=Path.Combine(root,"restart-ok.txt");
                for(int i=0;i<150&&!File.Exists(marker);i++)Thread.Sleep(40);
                Check(File.ReadAllText(marker).Contains(tag),"new version launched after old process exited");
                Check(File.ReadAllText(Path.Combine(root,"settings.txt"))=="existing preference","existing settings retained");
            }
        }
        string staged=Path.Combine(root,"retry");Directory.CreateDirectory(staged);File.WriteAllText(Path.Combine(staged,"settings.txt"),"changed");
        Reject(()=>NavigationUpdate.Install(root,staged,Path.Combine(root,"backup"),new List<string>{"settings.txt","missing.txt"}),"interrupted replacement rolls back");
        Check(File.ReadAllText(Path.Combine(root,"settings.txt"))=="existing preference","previous file restored");
        using(var data=new MemoryStream()){
            using(var zip=new ZipArchive(data,ZipArchiveMode.Create,true))Add(zip,"../escape.txt",new byte[]{1});
            data.Position=0;Reject(()=>NavigationUpdate.Extract(data,staged,tag),"zip traversal rejected");
        }
        return 0;
    }
}
