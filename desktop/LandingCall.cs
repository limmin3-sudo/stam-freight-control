using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Xml;

internal enum LandingResult { Waiting, Sent, Manual }

internal sealed class InboundThreshold {
    readonly double threshold;
    string station;
    bool outside;
    int inward;
    internal DateTime At;
    internal double Km;
    internal bool Handled;
    internal InboundThreshold(double threshold){this.threshold=threshold;}
    internal void BreakTrack(){At=DateTime.MinValue;outside=false;inward=0;}
    internal void MarkHandled(string key){station=key;Handled=true;}
    internal bool Observe(string key,DateTime at,double km){
        if(key!=station){station=key;Handled=false;BreakTrack();}
        if(String.IsNullOrEmpty(key)||Double.IsNaN(km)||Double.IsInfinity(km)||km<0){BreakTrack();return false;}
        if(at<=At)return false;
        double seconds=(at-At).TotalSeconds;
        if(seconds>8)BreakTrack();
        if(km>=threshold+2 && At!=DateTime.MinValue && Km>=threshold+2)Handled=false;
        if(km>threshold)outside=true;
        double speed=At==DateTime.MinValue?0:(Km-km)/seconds;
        bool inbound=speed>=.012 && speed<2;
        inward=inbound?inward+1:0;
        At=at;Km=km;
        return !Handled&&(outside||inward>=2)&&inbound&&km<=threshold&&km>=.8;
    }
}

internal sealed class LandingApproach {
    internal const double CallKm=7, NoticeKm=20;
    readonly InboundThreshold crossing=new InboundThreshold(CallKm);
    internal bool Enabled;
    LandingResult lastResult;
    internal LandingResult Result {get{return crossing.Handled?lastResult:LandingResult.Waiting;}}
    DateTime lastSent;
    internal LandingResult Retry(DateTime now,Func<LandingResult> send){
        double age=(now-crossing.At).TotalSeconds;
        if(!Enabled||Result!=LandingResult.Sent||age<0||age>4||
            crossing.Km>CallKm||crossing.Km<.8||(now-lastSent).TotalSeconds<2)return LandingResult.Waiting;
        var result=send();
        if(result==LandingResult.Sent)lastSent=now;
        return result;
    }
    internal void BreakTrack(){crossing.BreakTrack();}
    internal void Observe(string key,DateTime at,double km,Func<LandingResult> send){
        if(!Enabled){BreakTrack();return;}
        if(!crossing.Observe(key,at,km))return;
        lastResult=send();
        crossing.Handled=lastResult!=LandingResult.Waiting;
        if(lastResult==LandingResult.Sent)lastSent=at;
    }
}

internal static class GameKeyboard {
    [StructLayout(LayoutKind.Sequential)] struct Keyboard {public ushort vk,scan;public uint flags,time;public UIntPtr extra;}
    [StructLayout(LayoutKind.Sequential)] struct Mouse {public int x,y;public uint data,flags,time;public UIntPtr extra;}
    [StructLayout(LayoutKind.Explicit)] struct Payload {[FieldOffset(0)] public Keyboard keyboard;[FieldOffset(0)] public Mouse mouse;}
    [StructLayout(LayoutKind.Sequential)] struct Input {public uint type;public Payload payload;}
    [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,Input[] inputs,int size);
    static Input Stroke(ushort scan,bool up){
        return new Input{type=1,payload=new Payload{keyboard=new Keyboard{scan=scan,flags=8u|(up?2u:0u)}}};
    }
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,IntPtr pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern short VkKeyScanEx(char ch,IntPtr layout);
    [DllImport("user32.dll")] static extern uint MapVirtualKeyEx(uint code,uint type,IntPtr layout);
    [DllImport("user32.dll")] static extern short GetKeyState(int key);
    internal static bool SendConsoleText(IntPtr window,string command){
        var layout=GetKeyboardLayout(GetWindowThreadProcessId(window,IntPtr.Zero));
        var keys=new System.Collections.Generic.List<Input>();
        foreach(char ch in command){
            short vk=VkKeyScanEx(ch,layout);
            if(vk<0||(vk>>8)>1)return false;
            ushort scan=(ushort)MapVirtualKeyEx((uint)(vk&255),0,layout);
            if(scan==0)return false;
            bool shift=((vk>>8)==1)^(Char.IsLetter(ch)&&(GetKeyState(0x14)&1)!=0);
            if(shift)keys.Add(Stroke(0x2a,false));
            keys.Add(Stroke(scan,false));keys.Add(Stroke(scan,true));
            if(shift)keys.Add(Stroke(0x2a,true));
        }
        keys.Add(Stroke(0x1c,false));keys.Add(Stroke(0x1c,true));
        if(window==IntPtr.Zero||NavKeys.GetForegroundWindow()!=window)return false;
        var batch=keys.ToArray();int size=Marshal.SizeOf(typeof(Input));
        uint sent=SendInput((uint)batch.Length,batch,size);
        if(sent>0&&sent<batch.Length){
            var last=batch[(int)sent-1].payload.keyboard;
            var release=new[]{Stroke(last.scan,true),Stroke(0x2a,true)};
            SendInput(2,release,size);
        }
        return sent==batch.Length;
    }
    internal static bool ToggleConsole(IntPtr window){
        if(window==IntPtr.Zero||NavKeys.GetForegroundWindow()!=window)return false;
        var keys=new[]{Stroke(0x29,false),Stroke(0x29,true)};
        return SendInput(2,keys,Marshal.SizeOf(typeof(Input)))==2;
    }
    internal static LandingResult RequestLanding(){
        var keys=new[]{Stroke(0x38,false),Stroke(0x31,false),Stroke(0x31,true),Stroke(0x38,true)};
        var size=Marshal.SizeOf(typeof(Input));uint count=SendInput(4,keys,size);
        if(count==4)return LandingResult.Sent;
        if(count>0){var release=count==2?new[]{keys[2],keys[3]}:new[]{keys[3]};SendInput((uint)release.Length,release,size);}
        return LandingResult.Manual;
    }
}

// Use the game's normal Request Landing control. Resolve the active LIVE profile read-only.
internal static class LandingCall {
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    internal static bool DefaultBinding(string profile){
        var doc=new XmlDocument{XmlResolver=null};
        using(var reader=XmlReader.Create(profile,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,MaxCharactersInDocument=2000000}))doc.Load(reader);
        if(doc.SelectSingleNode("/ActionMaps/ActionProfiles")==null)return false;
        foreach(XmlElement node in doc.SelectNodes("//action/rebind")){
            var key=node.GetAttribute("input").Trim().ToLowerInvariant();
            var action=(XmlElement)node.ParentNode;
            bool landing=action.GetAttribute("name")=="v_atc_request";
            if(landing && (key==""||key.StartsWith("kb",StringComparison.Ordinal)) &&
                (key!="kb1_lalt+n" || (node.HasAttribute("activationMode") && node.GetAttribute("activationMode")!="tap")))return false;
            if(!landing && key=="kb1_lalt+n")return false;
        }
        return true;
    }
    internal static LandingResult TrySend(string log){
        IntPtr w=NavKeys.GetForegroundWindow();
        if(!NavKeys.IsGame(w))return LandingResult.Waiting;
        try{
            if(String.IsNullOrEmpty(log)||!Path.IsPathRooted(log))return LandingResult.Manual;
            var root=Path.GetDirectoryName(Path.GetFullPath(log));
            if(!String.Equals(Path.GetFileName(log),"Game.log",StringComparison.OrdinalIgnoreCase)||
               !String.Equals(Path.GetFileName(root),"LIVE",StringComparison.OrdinalIgnoreCase))return LandingResult.Manual;
            if(!HudPixels.IsLive(w,log))return LandingResult.Manual;
            if(!DefaultBinding(Path.Combine(root,"user","client","0","Profiles","default","actionmaps.xml")))return LandingResult.Manual;
            foreach(int key in new[]{0x10,0x11,0x12,0x5b,0x5c,0x4e})if(GetAsyncKeyState(key)<0)return LandingResult.Waiting;
            if(NavKeys.GetForegroundWindow()!=w)return LandingResult.Waiting;
            return GameKeyboard.RequestLanding();
        }catch(IOException){}catch(UnauthorizedAccessException){}catch(XmlException){}catch(InvalidOperationException){}catch(ArgumentException){}catch(System.ComponentModel.Win32Exception){}
        return LandingResult.Manual;
    }
}
