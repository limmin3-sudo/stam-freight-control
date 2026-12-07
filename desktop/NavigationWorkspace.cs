using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed partial class BridgeWindow {
    readonly FlowLayoutPanel workspaceTabs=new FlowLayoutPanel();
    readonly DeckButton[] workspaceButtons=new DeckButton[4];
    readonly Panel consolePage=new Panel{Dock=DockStyle.Fill,Visible=false};
    WebView2 consoleWeb;
    bool initializingConsole,consoleReady;
    string workspace="deck",previousPairedOrigin;
    readonly string[] workspaces={"deck","mission","operations","market"};
    readonly TextBox answerText=new TextBox{ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,
        Dock=DockStyle.Fill,BorderStyle=BorderStyle.None,TabStop=true,Margin=new Padding(0,6,0,4)};
    readonly RowStyle answerRow=new RowStyle(SizeType.Absolute,0);
    readonly Label answerLabel=new Label{AutoSize=true,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,Margin=new Padding(0,0,12,0)};
    void SetupAnswerPanel(TableLayoutPanel frame){
        frame.RowCount=4;
        frame.RowStyles.Add(answerRow);
        var panel=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=Padding.Empty,Padding=new Padding(14,2,8,2),BackColor=DeckTheme.Housing};
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        answerLabel.Font=HoloFonts.At(11,true);answerLabel.ForeColor=FlightChart.Gold;
        answerText.Font=HoloFonts.At(13);answerText.ForeColor=Ink;answerText.BackColor=panel.BackColor;
        panel.Controls.Add(answerLabel,0,0);panel.Controls.Add(answerText,1,0);
        frame.Controls.Add(panel,0,3);
    }
    GameAnswerToast gameAnswer;
    void ShowNavigationAnswer(string text){
        freeRun.LastSpokenAnswer=text;
        freeRun.ShowAnswerUntil=DateTime.UtcNow.AddSeconds(20);
        answerText.Text=text;
        answerText.Select(0,0);answerText.ScrollToCaret();
        answerRow.Height=Math.Max(56,answerText.Font.Height*3+12);
        if(cockpitChart!=null&&cockpitChart.Visible)cockpitChart.RefreshRun();
        var foreground=NavKeys.GetForegroundWindow();
        if(NavKeys.IsGame(foreground)){
            if(gameAnswer==null)gameAnswer=new GameAnswerToast();
            gameAnswer.Present(foreground,text,english,cockpitChart!=null&&cockpitChart.Visible?cockpitChart.Bounds:Rectangle.Empty);
        }
    }
    void SetupWorkspaces(TableLayoutPanel frame,Panel pages){
        pages.Controls.Add(consolePage);
        workspaceTabs.Dock=DockStyle.Fill;workspaceTabs.Padding=new Padding(10,1,0,1);workspaceTabs.WrapContents=false;
        workspaceTabs.BackColor=Color.FromArgb(20,22,24);workspaceTabs.Margin=Padding.Empty;
        frame.Controls.Add(workspaceTabs,0,1);
        for(int i=0;i<workspaces.Length;i++){
            string key=workspaces[i];
            var b=new DeckButton{Width=122,Height=35,Margin=new Padding(1,1,1,1),FlatStyle=FlatStyle.Flat,BackColor=DeckTheme.Housing,ForeColor=Ink,Font=HoloFonts.At(12,true)};
            b.FlatAppearance.BorderSize=0;b.Cursor=Cursors.Hand;
            b.Click+=(s,e)=>SwitchWorkspace(key);
            workspaceTabs.Controls.Add(b);workspaceButtons[i]=b;
        }
        LabelWorkspaces();
    }
    void LabelWorkspaces(){
        answerLabel.Text=answerText.AccessibleName=T("최근 답변","Latest answer");
        var ko=new[]{"네비게이션","미션 · 경로","관제","무역 시세"};
        var en=new[]{"Navigation","Missions & route","Control","Market"};
        for(int i=0;i<workspaces.Length;i++)if(workspaceButtons[i]!=null){
            workspaceButtons[i].Text=english?en[i]:ko[i];
            bool active=workspace==workspaces[i]&&!settingsPage.Visible;
            workspaceButtons[i].Primary=active;
            workspaceButtons[i].BackColor=workspaceTabs.BackColor;workspaceButtons[i].Invalidate();
            workspaceButtons[i].ForeColor=active?FlightChart.Gold:Ink;
        }
    }
    void SwitchWorkspace(string key){
        workspace=key;
        if(key=="deck"){OpenFreeMap();return;}
        settingsPage.Visible=flightHome.Visible=false;consolePage.Visible=true;consolePage.BringToFront();
        LabelWorkspaces();LoadConsole();
    }
    string ConsoleOrigin(){
        Uri paired;
        if(Uri.TryCreate(pairedAddress,UriKind.Absolute,out paired)&&paired.IsLoopback)return paired.GetLeftPart(UriPartial.Authority);
        return previousPairedOrigin??(Launcher.FlightReview?"http://127.0.0.1:23459":"http://127.0.0.1:23458");
    }
    async void LoadConsole(){
        if(workspace=="deck"&&String.IsNullOrEmpty(pairedAddress))return;
        try{
            if(!consoleReady){
                if(initializingConsole)return;
                initializingConsole=true;
                consoleWeb=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=DeckTheme.Housing,CreationProperties=new CoreWebView2CreationProperties{UserDataFolder=Path.Combine(Path.GetDirectoryName(settings),"ConsoleWebView")}};
                consolePage.Controls.Clear();consolePage.Controls.Add(consoleWeb);await consoleWeb.EnsureCoreWebView2Async();
                if(IsDisposed||consoleWeb.IsDisposed)return;
                var core=consoleWeb.CoreWebView2;
                core.Settings.IsStatusBarEnabled=false;
                core.AddWebResourceRequestedFilter("http://127.0.0.1:*/*",CoreWebView2WebResourceContext.All);
                core.WebResourceRequested+=(s,e)=>{
                    var uri=new Uri(e.Request.Uri);
                    if(uri.GetLeftPart(UriPartial.Authority)!=ConsoleOrigin()||!String.IsNullOrEmpty(pairedAddress))return;
                    // The same origin serves packaged assets while the game is offline, preserving the mission draft.
                    string root=Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"preview-console"))+Path.DirectorySeparatorChar;
                    string path=uri.AbsolutePath.StartsWith("/console/")?Uri.UnescapeDataString(uri.AbsolutePath.Substring(9)):null;
                    string file=path==null?null:Path.GetFullPath(Path.Combine(root,path.Length==0?"index.html":path.Replace('/',Path.DirectorySeparatorChar)));
                    if(file==null||!file.StartsWith(root,StringComparison.OrdinalIgnoreCase)||!File.Exists(file)){
                        e.Response=core.Environment.CreateWebResourceResponse(new MemoryStream(),404,"Not found","Content-Type: text/plain");return;
                    }
                    string ext=Path.GetExtension(file).ToLowerInvariant();
                    string mime=ext==".js"||ext==".mjs"?"text/javascript":ext==".css"?"text/css":ext==".html"?"text/html; charset=utf-8":ext==".json"?"application/json":ext==".png"?"image/png":ext==".jpg"?"image/jpeg":ext==".webp"?"image/webp":ext==".svg"?"image/svg+xml":ext==".woff2"?"font/woff2":ext==".mp3"?"audio/mpeg":"application/octet-stream";
                    e.Response=core.Environment.CreateWebResourceResponse(File.OpenRead(file),200,"OK","Content-Type: "+mime);
                };
                core.NavigationStarting+=(s,e)=>{Uri uri;if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out uri)||uri.GetLeftPart(UriPartial.Authority)!=ConsoleOrigin())e.Cancel=true;};
                core.NewWindowRequested+=(s,e)=>e.Handled=true;
                consoleReady=true;initializingConsole=false;
            }
            if(workspace=="deck"&&String.IsNullOrEmpty(pairedAddress))return;
            string lang=english?"en":mixedNames?"mix":"ko";
            if(workspace=="deck"&&consoleWeb.Source!=null)return;
            string route=workspace=="market"?"division?lang="+lang+"&facility=trade&room=market":(workspace=="deck"?"mission":workspace)+"?lang="+lang;
            string url=ConsoleOrigin()+"/console/?host=navigation#/"+route;
            if(workspace=="reader"){
                if(String.IsNullOrEmpty(pairedAddress)){SwitchWorkspace("mission");return;}
                var paired=new Uri(pairedAddress);url=new Uri(paired,"/contract-reader/?lang="+lang+paired.Fragment).AbsoluteUri;
            }
            if(consoleWeb.Source==null||consoleWeb.Source.AbsoluteUri!=url)consoleWeb.CoreWebView2.Navigate(url);
        }catch(Exception){initializingConsole=false;consoleReady=false;if(consoleWeb!=null)consoleWeb.Dispose();consolePage.Controls.Clear();
            consolePage.Controls.Add(new Label{Dock=DockStyle.Fill,ForeColor=Ink,TextAlign=ContentAlignment.MiddleCenter,Text=T("콘솔을 열 수 없습니다. 탭을 눌러 다시 시도하세요.","Console unavailable. Select the tab to retry.")});}
    }
}
