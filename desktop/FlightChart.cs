using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// The navigation console and cockpit host the same atlas page as the browser monitor.
internal sealed class FlightChart : Panel {
    internal static readonly Color Ink=Color.FromArgb(242,239,229),Muted=Color.FromArgb(175,175,166),
        Gold=Color.FromArgb(226,192,126),Mint=Color.FromArgb(220,191,133),Panel=Color.FromArgb(22,23,24);
    readonly FreeFlightRun run;
    readonly bool compact;
    readonly Label status;
    WebView2 view;
    bool starting,ready,pendingSearch;
    string pendingTerm;
    internal Action<string> AskNavigation;
    internal void SearchPlaces(string term=null){
        pendingTerm=term;
        if(!ready){pendingSearch=true;return;}
        pendingSearch=false;view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new{kind="search",query=term}));
    }
    internal bool Overview;
    internal bool Ready {get{return ready;}}
    internal Action<string> DeckCommand;
    internal Action LoadFailed;
    internal bool AutoHud;
    const string Origin="https://stam-chart.invalid";
    static readonly DateTime epoch=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    internal FlightChart(FreeFlightRun model,bool overlay){
        run=model;compact=overlay;Dock=DockStyle.Fill;BackColor=Panel;
        status=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,ForeColor=Muted,
            Text=model.T("지도 여는 중…","Opening map…")};
        Controls.Add(status);
    }
    protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);if(Visible)StartChart();}
    protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);if(Visible)BeginInvoke((Action)StartChart);}
    async void StartChart(){
        if(starting||IsDisposed||!Visible||!IsHandleCreated)return;
        starting=true;
        try{
            string assets=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"contract-reader");
            if(!File.Exists(Path.Combine(assets,"flight-map.html")))throw new FileNotFoundException();
            view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=Panel,CreationProperties=new CoreWebView2CreationProperties{
                UserDataFolder=Path.Combine(Launcher.SettingsDirectory,"NavigationWebView")}};
            Controls.Add(view);view.BringToFront();
            await view.EnsureCoreWebView2Async();
            if(IsDisposed||view.IsDisposed)return;
            var core=view.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping("stam-chart.invalid",assets,CoreWebView2HostResourceAccessKind.DenyCors);
            core.Settings.AreDefaultContextMenusEnabled=false;core.Settings.IsStatusBarEnabled=false;
            core.NavigationStarting+=(s,e)=>{ready=false;if(!e.Uri.StartsWith(Origin+"/",StringComparison.OrdinalIgnoreCase))e.Cancel=true;};
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.WebMessageReceived+=(s,e)=>{
                if(!e.Source.StartsWith(Origin+"/",StringComparison.OrdinalIgnoreCase))return;
                string message=e.TryGetWebMessageAsString();
                if(message=="map-unavailable"&&LoadFailed!=null){LoadFailed();return;}
                if(!compact&&message.StartsWith("deck:")&&DeckCommand!=null){DeckCommand(message.Substring(5));return;}
                if(compact&&message.StartsWith("ask:")&&message.Length<=164&&AskNavigation!=null){AskNavigation(message.Substring(4));return;}
                if(message=="escape"){var window=FindForm() as FreeFlightWindow;if(compact&&window!=null)window.FoldOrHide();return;}
                if(message=="ready"){ready=true;UpdatePosition();if(pendingSearch)SearchPlaces(pendingTerm);return;}
                long at;
                if(message.StartsWith("paint:")&&Int64.TryParse(message.Substring(6),out at)&&at>0&&at<253402300800000L&&run.PositionPainted!=null)
                    run.PositionPainted(compact,epoch.AddMilliseconds(at));
            };
            core.NavigationCompleted+=(s,e)=>{if(!e.IsSuccess&&LoadFailed!=null)LoadFailed();};
            core.Navigate(Origin+"/flight-map.html?view="+(compact?"cockpit":"deck"));
        }catch(Exception){
            if(IsDisposed)return;
            status.Text=run.T("웹 지도를 열 수 없습니다. WebView2 런타임을 확인하세요.","Web map unavailable. Check the WebView2 Runtime.");
            status.BringToFront();
            if(LoadFailed!=null)LoadFailed();
        }
    }
    internal void UpdatePosition(){
        if(!ready||!Visible||view==null||view.IsDisposed||view.CoreWebView2==null)return;
        var trail=run.ShipTrail;
        object ship=run.Rehearsal||trail.Length==0?null:(object)new {xyz=trail[trail.Length-1],trail,system=run.ShipSystem,frame=run.ShipFrame,at=(long)(run.ShipAt-epoch).TotalMilliseconds};
        bool manual=!run.Rehearsal&&run.ManualCoordinates!=null&&run.ManualAt>run.ShipAt;
        if(manual)ship=new {raw=run.ManualCoordinates,system=run.ManualSystem,at=(long)(run.ManualAt-epoch).TotalMilliseconds};
        var message=new {kind="state",manual,clipboardStatus=run.ClipboardStatus,ruin=run.Ruin,stops=run.DisplayStops,currentId=run.CurrentId,planName=run.PlanName,leg=run.Legs.Index,legMoving=run.Legs.InLeg,notice=run.English?run.LegNoticeEn:run.LegNotice,etaSeconds=run.RemainingSeconds,history=run.Journal.Recent,ship,mission=run.ContractNavigating&&!run.Rehearsal?run.ChartMission:null,
            craft=run.English||run.Mixed?run.CockpitName:run.CockpitKo,connected=run.Watching&&!run.Rehearsal,
            gameTarget=run.English||run.Mixed||String.IsNullOrEmpty(run.GameTargetKo)?run.GameTarget:run.GameTargetKo,
            autoHud=AutoHud,atc=run.Landing.Enabled,jokes=run.ChatterEnabled,voiceMode=run.Muted?"off":run.AllFlightCues?"all":"alongside",
            tracking=!manual&&run.ShipTracking,port=run.Tressler,active=run.Active,demo=run.Rehearsal,
            fresh=run.Fresh,range=run.Offset==null?(double?)null:run.Range,offset=run.Offset,
            received=(long)(DateTime.UtcNow-epoch).TotalMilliseconds,at=run.Offset==null?0:(long)(run.LastFix-epoch).TotalMilliseconds,
            lang=run.English?"en":run.Mixed?"mix":"ko",quantum=run.CueIsQuantum&&(DateTime.UtcNow-run.CueAt).TotalSeconds<9};
        view.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
    }
    void Command(string value){if(ready)view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new{kind="camera",value}));}
    internal void Recenter(){Overview=false;Command("follow");}
    internal void ChangeView(){Overview=!Overview;Command(Overview?"overview":"follow");}
    internal System.Threading.Tasks.Task<Bitmap> Snapshot(){return CaptureBitmap();}
    async System.Threading.Tasks.Task<Bitmap> CaptureBitmap(){
        if(!ready)return null;
        using(var stream=new MemoryStream()){
            await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
            stream.Position=0;using(var image=new Bitmap(stream))return new Bitmap(image);
        }
    }
}
