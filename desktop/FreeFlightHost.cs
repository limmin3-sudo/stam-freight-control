using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Drawing.Imaging;

internal sealed partial class BridgeWindow {
    readonly FreeFlightRun freeRun=new FreeFlightRun();
    readonly Timer positionTimer=new Timer{Interval=40};
    readonly System.Diagnostics.Stopwatch positionClock=System.Diagnostics.Stopwatch.StartNew();
    long nextPositionMs,wideCaptureMs,nextMapReadMs;
    readonly Timer mapTimer=new Timer{Interval=400};
    readonly DeckButton freeButton=new DeckButton();
    FreeFlightWindow largeChart,cockpitChart;
    const int MapKey=8311;
    bool mapRegistered,searchRegistered;
    const int SearchKey=8312;
    void OpenPlaces(){Reveal();OpenFreeMap();largeChart.Chart.SearchPlaces();}
    Keys mapKey=Keys.M;uint mapMods=3;
    string MapChord {get{return (mapMods==3?"Ctrl + Alt + ":"Ctrl + Shift + ")+mapKey;}}
    readonly HudSequence autoHud=new HudSequence();
    DateTime nextProbe,confirmUntil;
    IntPtr autoTarget;
    string autoSession,autoPreference;
    bool autoEnabled=true;
    void ToggleAutoHud(){
        autoEnabled=!autoEnabled;autoHud.Reset();nextProbe=confirmUntil=DateTime.MinValue;
        try{Directory.CreateDirectory(Path.GetDirectoryName(autoPreference));File.WriteAllText(autoPreference,autoEnabled?"1":"0");}catch(IOException){}catch(UnauthorizedAccessException){}
        largeChart.AutoHud=autoEnabled;HudStatus(null,null);
    }
    long sampleAt;
    DateTime lastHudFix,lastBasic;
    void WatchPosition(){
        var now=DateTime.UtcNow;
        if(child==null||freeRun.Rehearsal||phase!="watching"||String.IsNullOrEmpty(freeRun.Session)||positionClock.ElapsedMilliseconds<nextPositionMs)return;
        long stamp=(long)(now-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;
        long ms=positionClock.ElapsedMilliseconds;
        nextPositionMs=nextPositionMs>0&&ms-nextPositionMs<475?nextPositionMs+475:ms+475;
        try{
            var w=NavKeys.GetForegroundWindow();
            if(!NavKeys.IsGame(w)||!HudPixels.IsLive(w,selected))return;
            if(!String.IsNullOrEmpty(freeRun.CockpitChannel))freeRun.ObserveCockpit(HudPixels.CockpitView(w),now);
            if(ms>=nextMapReadMs&&!String.IsNullOrEmpty(freeRun.CockpitChannel)){
                nextMapReadMs=ms+1500;
                var row=HudPixels.MapLegPixels(w);
                if(row!=null)child.StandardInput.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new{type="map-leg-sample",session=freeRun.Session,at=stamp,pixels=Convert.ToBase64String(row)}));
            }
            if(sampleAt!=0&&stamp-sampleAt<8000)return;
            bool full=ms>=wideCaptureMs;
            byte[] planetRows;
            var pixels=HudPixels.CoordinatePixels(w,full,out planetRows);if(pixels==null)return;
            if(full)wideCaptureMs=ms+1800;
            var packet=new {type="hud-sample",session=freeRun.Session,at=stamp,contact=freeRun.Contact(now),top=full?0:6,pixels=Convert.ToBase64String(pixels),planetRows=planetRows==null?null:Convert.ToBase64String(planetRows)};
            child.StandardInput.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(packet));
            sampleAt=stamp;
        }catch(System.ComponentModel.Win32Exception){}catch(InvalidOperationException){}catch(ArgumentException){}
        catch(UnauthorizedAccessException){}catch(ExternalException){}catch(EntryPointNotFoundException){}catch(IOException){}
    }
    void WatchHud(){
        if(!autoEnabled||freeRun.Rehearsal||phase!="watching"||String.IsNullOrEmpty(freeRun.Session)){
            autoHud.Interrupt();return;
        }
        var now=DateTime.UtcNow;
        if(autoSession!=freeRun.Session){autoSession=freeRun.Session;autoHud.Reset();confirmUntil=DateTime.MinValue;nextProbe=now;}
        var w=NavKeys.GetForegroundWindow();
        if(w!=autoTarget){autoHud.Interrupt();autoTarget=w;}
        if(now<nextProbe||!autoHud.NeedsScreenCheck((now-lastHudFix).TotalSeconds<4))return;
        nextProbe=now.AddSeconds(1);
        try{
            if(!NavKeys.IsGame(w)||!HudPixels.IsLive(w,selected))return;
            var view=HudPixels.Capture(w,(now-lastBasic).TotalSeconds<4);
            if(view==HudView.Coordinates){
                autoHud.Reset();confirmUntil=DateTime.MinValue;nextProbe=now.AddSeconds(5);HudStatus(null,null);return;
            }
            if(confirmUntil!=DateTime.MinValue&&now>confirmUntil){
                confirmUntil=DateTime.MinValue;HudStatus("좌표 표시를 확인하지 못했습니다 · 자동 표시를 껐다 켜면 재시도합니다","Coordinates unconfirmed · switch automatic coordinates off and on to retry");
            }
            var step=autoHud.Observe(view,now,HudPixels.Idle(750));
            if(step==HudStep.None)return;
            bool sent=step==HudStep.Type?NavKeys.SendHudCommand(w):GameKeyboard.ToggleConsole(w);
            if(!sent){autoHud.Interrupt();HudStatus("좌표 표시 입력 실패","Coordinate display input failed");}
            else if(step==HudStep.Type){confirmUntil=now.AddSeconds(10);HudStatus("좌표 표시 명령 전송 · 화면 확인 중","Coordinate command sent · checking screen");}
        }catch(System.ComponentModel.Win32Exception){autoHud.Interrupt();}
        catch(InvalidOperationException){autoHud.Interrupt();}catch(ArgumentException){autoHud.Interrupt();}
        catch(UnauthorizedAccessException){autoHud.Interrupt();}catch(ExternalException){autoHud.Interrupt();}
        catch(EntryPointNotFoundException){autoHud.Interrupt();}
    }
    void HudStatus(string ko,string en){
        if(largeChart==null||largeChart.IsDisposed)return;
        largeChart.HudKo=ko;largeChart.HudEn=en;largeChart.RefreshRun();
    }
    void PublishAtlas(){
        if(child==null)return;
        var snapshot=new {type="flight-map",ruin=freeRun.Ruin,leg=freeRun.Legs.Index,port=freeRun.Tressler,lang=english?"en":mixedNames?"mix":"ko",
            boarded=freeRun.BoardedChannel,session=freeRun.Session,offset=freeRun.Offset,active=freeRun.Active,demo=freeRun.Rehearsal,fresh=freeRun.Fresh,range=freeRun.Offset==null?(double?)null:freeRun.Range,
            at=freeRun.Offset==null?0:(long)(freeRun.LastFix-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds,
            quantum=(DateTime.UtcNow-freeRun.CueAt).TotalSeconds<9&&freeRun.CueIsQuantum};
        try{child.StandardInput.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(snapshot));child.StandardInput.Flush();}catch(IOException){}catch(InvalidOperationException){}
    }
    void OpenAtlas(){
        if(String.IsNullOrEmpty(pairedAddress)){MessageBox.Show(T("먼저 Game.log를 연결하세요.","Connect Game.log first."),"STAM");return;}
        PublishAtlas();
        var paired=new Uri(pairedAddress);
        var url=new Uri(paired,"/contract-reader/flight-map.html"+paired.Fragment);
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
    }
    void SetupFreeMap(){
        freeRun.BeforeFlightVoice=()=>{if(overlay!=null)overlay.InterruptReplyForFlight();};
        freeRun.OnLiftoff=()=>{if(overlay!=null)overlay.DepartMission();};
        freeRun.PositionPainted=(compact,fix)=>{
            if(child==null)return;
            var epoch=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
            var packet=new {type="hud-paint",surface=compact?"overlay":"monitor",at=(long)(fix-epoch).TotalMilliseconds,shown=(long)(DateTime.UtcNow-epoch).TotalMilliseconds};
            try{child.StandardInput.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(packet));}catch(IOException){}catch(InvalidOperationException){}
        };
        if(!preview)freeRun.Journal=new PassageJournal(Path.GetDirectoryName(settings));
        var chatterFile=Path.Combine(Path.GetDirectoryName(settings),"navigation-chatter.txt");
        try{freeRun.ChatterEnabled=!File.Exists(chatterFile)||File.ReadAllText(chatterFile).Trim()!="0";}catch(IOException){}catch(UnauthorizedAccessException){}
        freeRun.SaveChatter=enabled=>{
            try{Directory.CreateDirectory(Path.GetDirectoryName(settings));File.WriteAllText(chatterFile,enabled?"1":"0");}
            catch(IOException){}catch(UnauthorizedAccessException){}
        };
        var muteFile=Path.Combine(Path.GetDirectoryName(settings),"flight-voice-muted.txt");
        var cuesFile=Path.Combine(Path.GetDirectoryName(settings),"flight-voice-all.txt");
        freeRun.AllFlightCues=true;
        try{if(File.Exists(cuesFile))freeRun.AllFlightCues=File.ReadAllText(cuesFile).Trim()!="0";}catch(IOException){}catch(UnauthorizedAccessException){}
        freeRun.SaveAllCues=enabled=>{
            try{Directory.CreateDirectory(Path.GetDirectoryName(settings));File.WriteAllText(cuesFile,enabled?"1":"0");}
            catch(IOException){}catch(UnauthorizedAccessException){}
        };
        try{freeRun.Muted=File.Exists(muteFile)&&File.ReadAllText(muteFile).Trim()=="1";}catch(IOException){}catch(UnauthorizedAccessException){}
        freeRun.SaveVoiceMuted=muted=>{
            try{Directory.CreateDirectory(Path.GetDirectoryName(muteFile));File.WriteAllText(muteFile,muted?"1":"0");}catch(IOException){}catch(UnauthorizedAccessException){}
        };
        autoPreference=Path.Combine(Path.GetDirectoryName(settings),"auto-coordinate-display.txt");
        try{autoEnabled=!File.Exists(autoPreference)||File.ReadAllText(autoPreference).Trim()!="0";}catch(IOException){}catch(UnauthorizedAccessException){}
        freeRun.SendLanding=()=>LandingCall.TrySend(selected);
        freeRun.ReceiptObserved=direction=>{
            try{
                File.AppendAllText(Path.Combine(Path.GetDirectoryName(settings),"station-approach.log"),
                    DateTime.UtcNow.ToString("o")+" game-request-received "+direction+Environment.NewLine);
            }catch(IOException){}catch(UnauthorizedAccessException){}
        };
        freeRun.CockpitPlayback=(cue,ship)=>{
            try{
                File.AppendAllText(Path.Combine(Path.GetDirectoryName(settings),"cockpit-voice.log"),
                    DateTime.UtcNow.ToString("o")+" "+cue+" "+ship+Environment.NewLine);
            }catch(IOException){}catch(UnauthorizedAccessException){}
        };
        freeRun.StationEvent=(kind,id,km)=>{
            string distance=Double.IsNaN(km)?"":km.ToString("F2",System.Globalization.CultureInfo.InvariantCulture)+" km";
            try{
                File.AppendAllText(Path.Combine(Path.GetDirectoryName(settings),"station-approach.log"),
                    DateTime.UtcNow.ToString("o")+" "+kind+" "+id+" "+distance+Environment.NewLine);
            }catch(IOException){}catch(UnauthorizedAccessException){}
        };
        string pref=Path.Combine(Path.GetDirectoryName(settings),"automatic-station-atc.txt");
        try{freeRun.Landing.Enabled=!File.Exists(pref)||File.ReadAllText(pref).Trim()!="0";}catch(IOException){}catch(UnauthorizedAccessException){}
        freeRun.SaveAutoLanding=enabled=>{
            try{Directory.CreateDirectory(Path.GetDirectoryName(pref));File.WriteAllText(pref,enabled?"1":"0");}catch(IOException){}catch(UnauthorizedAccessException){}
        };
        freeButton.Dock=DockStyle.Fill;
        freeButton.Click+=(s,e)=>OpenFreeMap();
        mapTimer.Tick+=(s,e)=>{
            freeRun.English=english;freeRun.Mixed=mixedNames;freeRun.Tick();
            if(settingsPage.Visible)UpdateInput();
            PublishAtlas();WatchHud();
            if(largeChart!=null&&!largeChart.IsDisposed&&largeChart.Visible)largeChart.RefreshRun();
            if(cockpitChart!=null&&cockpitChart.Visible)cockpitChart.RefreshRun();
        };
        positionTimer.Tick+=(s,e)=>WatchPosition();positionTimer.Start();
        mapTimer.Start();
    }
    internal void OpenFreeMap(){
        workspace="deck";
        freeRun.English=english;freeRun.Mixed=mixedNames;
        if(largeChart==null||largeChart.IsDisposed){
            largeChart=new FreeFlightWindow(freeRun,false,()=>Open(true),ToggleAutoHud);
            largeChart.ReturnToFlightHome=()=>largeChart.Hide();
            largeChart.ToggleGameOverlay=ToggleFreeMap;
            largeChart.TopLevel=false;largeChart.FormBorderStyle=FormBorderStyle.None;
            largeChart.MinimumSize=Size.Empty;largeChart.Dock=DockStyle.Fill;flightHome.Controls.Add(largeChart);
        }
        ChoosePage(false);largeChart.AutoHud=autoEnabled;largeChart.MapChord=mapRegistered?MapChord:null;
        largeChart.Show();largeChart.BringToFront();largeChart.RefreshRun();
    }
    void ToggleFreeMap(){
        if(cockpitChart!=null&&cockpitChart.Visible){cockpitChart.CloseOverlay();return;}
        if(cockpitChart==null||cockpitChart.IsDisposed){
            cockpitChart=new FreeFlightWindow(freeRun,true,()=>Open(true),ToggleAutoHud);
            cockpitChart.VoiceControls=()=>Overlay();
            cockpitChart.SaveOverlayPosition=SaveCockpitPosition;
            cockpitChart.PositionForLayout=(mode,size)=>CockpitPosition(Screen.FromHandle(NavKeys.GetForegroundWindow()).WorkingArea,size);
            cockpitChart.SaveLayoutMode=mode=>{
                try{Directory.CreateDirectory(Path.GetDirectoryName(settings));File.WriteAllText(CockpitModeFile,mode);}catch(IOException){}catch(UnauthorizedAccessException){}
            };
            string modeName="bar";
            try{if(File.Exists(CockpitModeFile))modeName=File.ReadAllText(CockpitModeFile).Trim();}catch(IOException){}catch(UnauthorizedAccessException){}
            cockpitChart.SelectLayout(modeName);
        }
        var active=NavKeys.GetForegroundWindow();var bounds=Screen.FromHandle(active).WorkingArea;
        cockpitChart.ReturnFocus=active;cockpitChart.Location=CockpitPosition(bounds,cockpitChart.Size);
        cockpitChart.Show();cockpitChart.RefreshRun();
    }
    string CockpitModeFile {get{return Path.Combine(Path.GetDirectoryName(settings),"flight-overlay-mode.txt");}}
    string CockpitPositionFile {get{return Path.Combine(Path.GetDirectoryName(settings),cockpitChart.LayoutMode=="bar"?"flight-dock-position.txt":"flight-"+cockpitChart.LayoutMode+"-position.txt");}}

    void SaveCockpitPosition(Point position){

        try{
            Directory.CreateDirectory(Path.GetDirectoryName(settings));
            File.WriteAllText(CockpitPositionFile,position.X+","+position.Y);
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    Point CockpitPosition(Rectangle screen,Size size){
        Point? lastCockpitPosition=null;
        {
            try{
                if(File.Exists(CockpitPositionFile)){
                    var values=File.ReadAllText(CockpitPositionFile).Split(',');int x,y;
                    if(values.Length==2&&Int32.TryParse(values[0],out x)&&Int32.TryParse(values[1],out y))lastCockpitPosition=new Point(x,y);
                }
            }catch(IOException){}catch(UnauthorizedAccessException){}
        }
        Point target=new Point(cockpitChart.LayoutMode=="bar"?screen.Left+(screen.Width-size.Width)/2:screen.Right-size.Width-22,screen.Bottom-size.Height-(cockpitChart.LayoutMode=="bar"?Math.Max(18,screen.Height/8):18));
        if(lastCockpitPosition.HasValue){
            var p=lastCockpitPosition.Value;
            var area=Screen.FromRectangle(new Rectangle(p,size)).WorkingArea;
            if(area.IntersectsWith(new Rectangle(p,size))){screen=area;target=p;}
        }
        return new Point(Math.Max(screen.Left,Math.Min(target.X,screen.Right-size.Width)),Math.Max(screen.Top,Math.Min(target.Y,screen.Bottom-size.Height)));
    }
    void RegisterMapKey(){if(!preview){TryMapChord();if(!searchRegistered)searchRegistered=NavKeys.RegisterHotKey(Handle,SearchKey,0x4003,(uint)Keys.K);}}
    void TryMapChord(){
        if(mapRegistered)return;
        foreach(Keys key in new[]{Keys.M,Keys.F10,Keys.F11}){
            mapKey=key;mapMods=key==Keys.F11?6u:3u;
            if(NavKeys.RegisterHotKey(Handle,MapKey,0x4000|mapMods,(uint)key)){mapRegistered=true;return;}
        }
    }
    protected override void OnHandleDestroyed(EventArgs e){
        if(searchRegistered){NavKeys.UnregisterHotKey(Handle,SearchKey);searchRegistered=false;}
        if(mapRegistered){NavKeys.UnregisterHotKey(Handle,MapKey);mapRegistered=false;}base.OnHandleDestroyed(e);
    }
    protected override void WndProc(ref Message m){
        if(m.Msg==0x0312){
            if(m.WParam.ToInt32()==SearchKey){if(cockpitChart!=null&&cockpitChart.Visible)cockpitChart.OpenCockpitSearch();else OpenPlaces();return;}
            if(m.WParam.ToInt32()==MapKey){ToggleFreeMap();return;}
        }
        base.WndProc(ref m);
    }
    void DisposeFreeMap(){if(gameAnswer!=null)gameAnswer.Dispose();positionTimer.Stop();positionTimer.Dispose();mapTimer.Stop();mapTimer.Dispose();if(largeChart!=null)largeChart.Dispose();if(cockpitChart!=null)cockpitChart.Dispose();freeRun.Dispose();}
    internal static void CaptureFreeMap(string directory){
        Directory.CreateDirectory(directory);
        using(var host=new BridgeWindow(false)){
            var handle=host.Handle;host.TryMapChord();host.OpenFreeMap();
            var main=host.largeChart;main.ClientSize=new Size(1180,695);var run=host.freeRun;run.Muted=true;
            host.ToggleFreeMap();var overlay=host.cockpitChart;host.mapTimer.Stop();Application.DoEvents();run.Start(true);
            run.Offset=new[]{-6.7,-5.3,1.1};run.LastFix=DateTime.UtcNow;run.Watching=true;run.CueAt=run.LastFix;run.CueIsQuantum=true;
            foreach(var f in new[]{main,overlay}){
                f.Show();f.RefreshRun();Application.DoEvents();using(var b=new Bitmap(f.ClientSize.Width,f.ClientSize.Height)){
                    f.Controls[0].DrawToBitmap(b,new Rectangle(Point.Empty,b.Size));b.Save(Path.Combine(directory,f==main?"gaslight-monitor.png":"gaslight-overlay.png"),ImageFormat.Png);
                }
            }
            main.Chart.ChangeView();main.RefreshRun();Application.DoEvents();
            using(var b=new Bitmap(main.ClientSize.Width,main.ClientSize.Height)){main.Controls[0].DrawToBitmap(b,new Rectangle(Point.Empty,b.Size));b.Save(Path.Combine(directory,"pyro-system.png"),ImageFormat.Png);}
        }
    }
}

