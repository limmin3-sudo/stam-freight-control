using System;
using System.Drawing;
using System.Windows.Forms;
using System.IO;
using System.Drawing.Drawing2D;

internal sealed class NavigationRail : TableLayoutPanel {
    readonly Bitmap frame;
    internal NavigationRail(){
        DoubleBuffered=true;
        using(var image=Image.FromFile(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","theme","navigation-overlay-titanium.png")))frame=new Bitmap(image);
    }
    protected override void OnPaintBackground(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(15,16,16));
        if(Width<2||Height<2)return;
        int cap=Math.Min(Width/4,(int)Math.Round(Height*.98));
        int srcCap=(int)Math.Round(frame.Height*.98);
        g.InterpolationMode=InterpolationMode.HighQualityBicubic;
        int[] dx={0,cap,Width-cap,Width}, sx={0,srcCap,frame.Width-srcCap,frame.Width};
        for(int i=0;i<3;i++)g.DrawImage(frame,new Rectangle(dx[i],0,dx[i+1]-dx[i],Height),new Rectangle(sx[i],0,sx[i+1]-sx[i],frame.Height),GraphicsUnit.Pixel);
    }
    protected override void Dispose(bool disposing){if(disposing&&frame!=null)frame.Dispose();base.Dispose(disposing);}
}

internal sealed class FreeFlightWindow : Form {
    readonly FreeFlightRun run;
    internal readonly FlightChart Chart;
    readonly bool compact;
    readonly TextBox search=new TextBox();
    readonly CheckBox autoLanding=new CheckBox();
    readonly Label brand=new Label(),heading=new Label(),destination=new Label(),range=new Label(),fix=new Label(),action=new Label(),area=new Label(),caption=new Label();
    readonly Button change=new DeckButton(),center=new DeckButton(),voice=new DeckButton(),start=new DeckButton(),demo=new DeckButton(),share=new DeckButton(),hud=new DeckButton(),atlas=new DeckButton(),controlMap=new DeckButton();
    readonly TableLayoutPanel main=new TableLayoutPanel();
    readonly Action arm;
    readonly Timer slide=new Timer{Interval=15};
    readonly Button showMap=new Button();
    readonly Button listen=new Button(),findPlace=new Button();
    readonly Label transcript=new Label{AutoEllipsis=true,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft};
    internal Func<CompanionOverlay> VoiceControls;
    RowStyle speechRow;
    RowStyle compactHeader;
    bool expanded;
    string layoutMode="bar";
    internal string LayoutMode {get{return layoutMode;}}
    internal Func<string,Size,Point> PositionForLayout;
    internal Action<string> SaveLayoutMode;
    readonly Button layoutButton=new Button{Text="⋯"};
    TableLayoutPanel compactBar;
    readonly Label railTarget=new Label{AutoEllipsis=true,BackColor=Color.Transparent,TextAlign=ContentAlignment.BottomLeft,Margin=Padding.Empty,Dock=DockStyle.Fill};
    Button hideOverlay;
    Point foldedPosition;
    int foldedWidth;
    internal void SelectLayout(string mode){
        if(!compact)return;
        if(mode!="mini"&&mode!="summary")mode="bar";
        slide.Stop();expanded=false;layoutMode=mode;
        float scale=1;
        using(var g=CreateGraphics())scale=g.DpiX/96f;
        var size=new Size((int)Math.Round((mode=="mini"?340:mode=="summary"?280:680)*scale),
                          (int)Math.Round((mode=="mini"?320:mode=="summary"?58:112)*scale));
        var p=PositionForLayout==null?Location:PositionForLayout(mode,size);
        SetBounds(p.X,p.Y,size.Width,size.Height);
        foldedWidth=Width;closedHeight=Height;openHeight=(int)Math.Round(355*scale);
        main.Visible=mode=="mini";compactHeader.Height=0;speechRow.Height=mode=="summary"?0:48*scale;
        compactBar.Parent.PerformLayout();
        compactBar.ColumnStyles[0].Width=(mode=="bar"?70:54)*scale;
        compactBar.ColumnStyles[2].Width=mode=="summary"?0:(mode=="mini"?53:68)*scale;
        compactBar.ColumnStyles[3].Width=42*scale;
        compactBar.ColumnStyles[4].Width=mode=="bar"?40*scale:0;
        showMap.Visible=mode!="summary";hideOverlay.Visible=mode=="bar";
        showMap.Text=mode=="mini"?"⤢":run.T("지도 ▴","Map ▴");
        if(SaveLayoutMode!=null)SaveLayoutMode(mode);
        RefreshRun();
    }
    static void RailButton(Button b){
        b.Dock=DockStyle.Fill;b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.UseVisualStyleBackColor=false;
        b.BackColor=Color.FromArgb(34,37,39);b.ForeColor=Color.FromArgb(231,229,221);b.FlatAppearance.MouseOverBackColor=Color.FromArgb(58,58,54);
        b.FlatAppearance.MouseDownBackColor=Color.FromArgb(100,80,49);b.Font=HoloFonts.At(10);b.Margin=new Padding(2,3,2,3);b.Cursor=Cursors.Hand;
    }
    internal void OpenCockpitSearch(string term=null){if(!expanded)SetExpanded(true);Chart.SearchPlaces(term);Chart.Focus();}
    void OpenLayoutMenu(){
        var menu=new ContextMenuStrip{Font=HoloFonts.At(10)};
        foreach(string mode in new[]{"bar","mini","summary"}){
            string selected=mode;
            string label=mode=="bar"?run.T("하단바","Bar"):mode=="mini"?run.T("미니맵","Minimap"):run.T("요약 표시","Compact status");
            var item=new ToolStripMenuItem(label){Checked=layoutMode==mode};
            item.Click+=(s,e)=>SelectLayout(selected);menu.Items.Add(item);
        }
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(run.T("장소 검색","Find a place"),null,(s,e)=>OpenCockpitSearch());
        menu.Items.Add(run.T("완전히 숨기기","Hide overlay"),null,(s,e)=>CloseOverlay());
        menu.Closed+=(s,e)=>{if(IsHandleCreated&&!Disposing)BeginInvoke((Action)(()=>menu.Dispose()));};
        menu.Show(layoutButton,new Point(0,0),ToolStripDropDownDirection.AboveLeft);
    }
    int anchorBottom,closedHeight,openHeight;
    DateTime slideStart;
    int slideFrom,slideTo;
    void SetExpanded(bool open){
        expanded=open;
        var work=Screen.FromControl(this).WorkingArea;
        if(open&&!slide.Enabled){foldedPosition=Location;foldedWidth=Width;anchorBottom=Bottom;
            if(layoutMode!="bar"){int right=Right;Width=Math.Min(work.Width,Math.Max(480,foldedWidth));Left=Math.Max(work.Left,right-Width);}
        }
        slideFrom=Height;
        slideTo=open?Math.Min(openHeight,work.Height):closedHeight;
        slideStart=DateTime.UtcNow;
        if(open){main.Visible=true;compactHeader.Height=34;}
        showMap.Text=open?run.T("접기 ▾","Fold ▾"):run.T("지도 ▴","Map ▴");
        slide.Start();
    }
    void SlideStep(){
        double t=Math.Min(1,(DateTime.UtcNow-slideStart).TotalMilliseconds/260);
        double ease=1-Math.Pow(1-t,3);
        int h=(int)Math.Round(slideFrom+(slideTo-slideFrom)*ease);
        var work=Screen.FromControl(this).WorkingArea;
        SetBounds(Left,Math.Max(work.Top,Math.Min(anchorBottom,work.Bottom)-h),Width,h);
        if(t>=1){slide.Stop();main.Visible=expanded||layoutMode=="mini";if(!expanded){compactHeader.Height=0;Width=foldedWidth;Location=foldedPosition;showMap.Text=layoutMode=="mini"?"⤢":run.T("지도 ▴","Map ▴");}}
    }
    internal Action ReturnToFlightHome,ToggleGameOverlay;
    internal Action<Point> SaveOverlayPosition;
    internal bool AutoHud;
    internal string HudKo,HudEn;
    internal string MapChord="Ctrl + Alt + M";
    bool lang,mixed,first=true;
    static Label L(Label l,float size,Color c,bool bold){
        l.Dock=DockStyle.Fill;l.TextAlign=ContentAlignment.MiddleLeft;l.ForeColor=c;l.AutoEllipsis=true;
        l.Font=HoloFonts.At(size*.75f);return l;
    }
    static void B(Button b,bool important=false){
        var key=b as DeckButton;if(key!=null)key.Primary=important;
        b.Dock=DockStyle.Fill;b.Margin=new Padding(3);b.FlatStyle=FlatStyle.Flat;b.UseVisualStyleBackColor=false;
        b.FlatAppearance.BorderColor=important?FlightChart.Mint:Color.FromArgb(73,68,58);
        b.BackColor=important?FlightChart.Mint:Color.FromArgb(36,35,33);b.ForeColor=important?Color.FromArgb(34,33,25):FlightChart.Ink;
        b.Font=HoloFonts.At(10);b.Cursor=Cursors.Hand;
    }
    void OpenVoiceMenu(){
        var menu=new ContextMenuStrip{Font=HoloFonts.At(10)};
        var modes=new[]{run.T("게임 음성과 함께","Alongside ship voice"),run.T("모든 운항 안내","All flight announcements"),run.T("운항 음성 끄기","Mute flight announcements")};
        for(int i=0;i<modes.Length;i++){
            int choice=i;
            var item=new ToolStripMenuItem(modes[i]){Checked=i==(run.Muted?2:run.AllFlightCues?1:0)};
            item.Click+=(s,e)=>{
                run.Muted=choice==2;
                if(choice!=2){run.AllFlightCues=choice==1;if(run.SaveAllCues!=null)run.SaveAllCues(run.AllFlightCues);}
                if(run.SaveVoiceMuted!=null)run.SaveVoiceMuted(run.Muted);
                RefreshRun();
            };
            menu.Items.Add(item);
        }
        menu.Items.Add(new ToolStripSeparator());
        var chatter=new ToolStripMenuItem(run.T("아재개그","Dad jokes")){Checked=run.ChatterEnabled};
        chatter.Click+=(s,e)=>run.SetChatter(!run.ChatterEnabled);
        menu.Items.Add(chatter);
        // WinForms still uses the dropdown after Closed returns to its message loop.
        menu.Closed+=(s,e)=>{if(IsHandleCreated&&!Disposing)BeginInvoke((Action)(()=>menu.Dispose()));};
        menu.Show(voice,new Point(0,voice.Height));
    }
    internal FreeFlightWindow(FreeFlightRun state,bool small,Action openReader,Action armHud){
        Font=HoloFonts.At(10);
        run=state;compact=small;arm=armHud;Text="STAM  ·  Flight Navigation";
        BackColor=FlightChart.Panel;ForeColor=FlightChart.Ink;KeyPreview=true;DoubleBuffered=true;
        AutoScaleMode=AutoScaleMode.Dpi;MinimumSize=small?new Size(160,40):new Size(870,560);
        ClientSize=small?new Size(680,112):new Size(1180,695);
        if(small){FormBorderStyle=FormBorderStyle.None;TopMost=true;ShowInTaskbar=false;}
        StartPosition=FormStartPosition.Manual;
        var shell=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=3,Margin=Padding.Empty,Padding=new Padding(1)};
        shell.RowStyles.Add(new RowStyle(SizeType.Absolute,small?0:58));shell.RowStyles.Add(new RowStyle(SizeType.Percent,100));shell.RowStyles.Add(new RowStyle(SizeType.Absolute,small?64:40));if(small){shell.RowCount=4;speechRow=new RowStyle(SizeType.Absolute,48);shell.RowStyles.Add(speechRow);}Controls.Add(shell);
        var head=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=small?3:4,Margin=Padding.Empty,Padding=new Padding(12,4,8,5)};
        head.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));head.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,small?84:124));head.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,small?66:108));
        if(!small)head.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,108));shell.Controls.Add(head);
        L(brand,small?14:18,FlightChart.Ink,true);head.Controls.Add(brand);
        B(change);head.Controls.Add(change);change.Click+=(s,e)=>{Chart.ChangeView();RefreshRun();};
        if(small){
            var close=new DeckButton{Text="Esc    ×"};B(close);head.Controls.Add(close);close.Click+=(s,e)=>CloseOverlay();
        }else{B(center);head.Controls.Add(center);center.Click+=(s,e)=>Chart.Recenter();B(voice);head.Controls.Add(voice);voice.Click+=(s,e)=>OpenVoiceMenu();}
        main.Dock=DockStyle.Fill;main.Margin=Padding.Empty;main.ColumnCount=small?1:2;main.RowCount=1;
        main.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));if(!small)main.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,300));
        shell.Controls.Add(main);Chart=new FlightChart(run,small);if(small)Chart.AskNavigation=phrase=>{if(VoiceControls!=null)VoiceControls().SubmitCockpitQuestion(phrase);};main.Controls.Add(Chart,0,0);
        if(!small){
            var side=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(17,12,16,10),Margin=Padding.Empty,ColumnCount=1,RowCount=15};
            foreach(int size in new[]{24,32,21,37,22,42,34,36,36,30})side.RowStyles.Add(new RowStyle(SizeType.Absolute,size));
            side.RowStyles.Add(new RowStyle(SizeType.Absolute,32));side.RowStyles.Add(new RowStyle(SizeType.Absolute,38));side.RowStyles.Add(new RowStyle(SizeType.Absolute,38));
            side.RowStyles.Add(new RowStyle(SizeType.Absolute,38));
            side.RowStyles.Add(new RowStyle(SizeType.Absolute,38));
            side.BackColor=Color.FromArgb(25,25,26);side.AutoScroll=true;main.Controls.Add(side,1,0);
            side.Controls.Add(L(heading,13,FlightChart.Mint,true));search.Dock=DockStyle.Fill;search.Margin=new Padding(3,4,3,3);
            search.BorderStyle=BorderStyle.FixedSingle;search.BackColor=Color.FromArgb(37,36,34);search.ForeColor=FlightChart.Ink;search.Font=HoloFonts.At(12);
            side.Controls.Add(search);side.Controls.Add(L(area,11,FlightChart.Muted,true));side.Controls.Add(L(destination,30,FlightChart.Ink,true));
            side.Controls.Add(L(caption,12,FlightChart.Muted,false));side.Controls.Add(L(range,30,FlightChart.Mint,true));side.Controls.Add(L(fix,12,FlightChart.Muted,false));
            B(start,true);side.Controls.Add(start);B(demo);side.Controls.Add(demo);side.Controls.Add(L(action,13,FlightChart.Ink,false));
            autoLanding.Dock=DockStyle.Fill;autoLanding.AutoSize=false;autoLanding.ForeColor=FlightChart.Ink;autoLanding.Checked=run.Landing.Enabled;
            autoLanding.CheckedChanged+=(s,e)=>{if(run.Landing.Enabled!=autoLanding.Checked)run.AutoLanding(autoLanding.Checked);};
            side.Controls.Add(autoLanding);B(share);side.Controls.Add(share);share.Click+=(s,e)=>openReader();
            B(hud);side.Controls.Add(hud);hud.Click+=(s,e)=>arm();
            B(atlas);side.Controls.Add(atlas);atlas.Click+=(s,e)=>{if(ReturnToFlightHome!=null)ReturnToFlightHome();};
            B(controlMap);side.Controls.Add(controlMap);controlMap.Click+=(s,e)=>{if(ToggleGameOverlay!=null)ToggleGameOverlay();};
            search.TextChanged+=(s,e)=>{Chart.Recenter();RefreshRun();};search.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Enter&&!run.Active&&start.Enabled){start.PerformClick();e.SuppressKeyPress=true;}};
            start.Click+=(s,e)=>{if(run.Active)run.Stop();else run.Start(false);Chart.Recenter();RefreshRun();};
            demo.Click+=(s,e)=>{if(run.Rehearsal)run.Stop();else run.Start(true);Chart.Recenter();RefreshRun();};
        }
        L(footer,small?13:14,FlightChart.Ink,false);footer.Padding=new Padding(10,0,4,0);
        if(small){
            compactHeader=shell.RowStyles[0];
            shell.Padding=Padding.Empty;shell.BackColor=Color.FromArgb(15,16,16);
            var bar=new NavigationRail{Dock=DockStyle.Fill,ColumnCount=5,RowCount=1,Margin=Padding.Empty,Padding=new Padding(7,5,15,6)};
            bar.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,62));bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,76));bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,36));
            compactBar=bar;bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,32));
            var readout=new TableLayoutPanel{RowCount=2,ColumnCount=1,BackColor=Color.Transparent,Margin=Padding.Empty,Dock=DockStyle.Fill};
            readout.RowStyles.Add(new RowStyle(SizeType.Percent,56));readout.RowStyles.Add(new RowStyle(SizeType.Percent,44));
            railTarget.Font=HoloFonts.At(14);railTarget.ForeColor=FlightChart.Ink;
            footer.BackColor=Color.Transparent;footer.Font=HoloFonts.At(10);footer.ForeColor=Color.FromArgb(218,199,162);
            footer.Padding=Padding.Empty;footer.Margin=Padding.Empty;footer.TextAlign=ContentAlignment.TopLeft;
            readout.Controls.Add(railTarget,0,0);readout.Controls.Add(footer,0,1);bar.Controls.Add(readout,1,0);
            EnableWindowDrag(railTarget);EnableWindowDrag(readout);
            RailButton(showMap);showMap.ForeColor=FlightChart.Gold;showMap.FlatAppearance.BorderColor=Color.FromArgb(128,107,70);
            bar.Controls.Add(showMap,2,0);showMap.Click+=(s,e)=>SetExpanded(!expanded);
            RailButton(layoutButton);layoutButton.AccessibleName=run.T("표시 형태","Overlay layout");layoutButton.Click+=(s,e)=>OpenLayoutMenu();bar.Controls.Add(layoutButton,3,0);
            var hide=hideOverlay=new Button{Text="×",AccessibleName=run.T("오버레이 숨기기","Hide overlay")};RailButton(hide);bar.Controls.Add(hide,4,0);hide.Click+=(s,e)=>CloseOverlay();
            shell.Controls.Add(bar,0,2);
            var voiceLine=new TableLayoutPanel{Dock=DockStyle.Fill,RowCount=1,ColumnCount=3,BackColor=Color.FromArgb(24,26,28),Margin=Padding.Empty,Padding=new Padding(12,4,12,4)};
            voiceLine.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));voiceLine.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));voiceLine.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            RailButton(listen);RailButton(findPlace);listen.AutoSize=findPlace.AutoSize=true;listen.MinimumSize=new Size(72,0);findPlace.MinimumSize=new Size(50,0);
            listen.Click+=(s,e)=>{if(VoiceControls!=null)VoiceControls().ToggleButtonTalk();RefreshRun();};
            findPlace.Click+=(s,e)=>OpenCockpitSearch();transcript.Font=HoloFonts.At(10);transcript.ForeColor=Color.FromArgb(226,225,218);transcript.Padding=new Padding(8,0,6,0);
            voiceLine.Controls.Add(listen,0,0);voiceLine.Controls.Add(transcript,1,0);voiceLine.Controls.Add(findPlace,2,0);shell.Controls.Add(voiceLine,0,3);EnableWindowDrag(transcript);
            main.Visible=false;EnableWindowDrag(bar);
            slide.Tick+=(s,e)=>SlideStep();Disposed+=(s,e)=>slide.Dispose();
            Shown+=(s,e)=>{if(closedHeight==0)SelectLayout("bar");};

        }else shell.Controls.Add(footer);
        if(small){EnableWindowDrag(brand);EnableWindowDrag(head);EnableWindowDrag(footer);}
        FormClosing+=(s,e)=>{if(small&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;CloseOverlay();}};
        if(!small){
            // Keep native navigation controls available if the embedded renderer cannot load.
            Chart.LoadFailed=()=>{Chart.Hide();shell.BringToFront();};
            Controls.Add(Chart);Chart.BringToFront();
            Chart.DeckCommand=cmd=>{
                if(cmd.StartsWith("start-route:")||cmd.StartsWith("demo-route:")){
                    if(run.Active||run.ContractNavigating||cmd.Length>50000)return;
                    string[] points;
                    try{points=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<string[]>(cmd.Substring(cmd.IndexOf(':')+1));}
                    catch(ArgumentException){return;}catch(InvalidOperationException){return;}
                    if(points!=null&&run.SelectStops(points)){run.Start(cmd.StartsWith("demo"));Chart.Recenter();RefreshRun();}
                    return;
                }
                switch(cmd){
                    case "overlay": if(ToggleGameOverlay!=null)ToggleGameOverlay();break;
                    case "summary": if(ReturnToFlightHome!=null)ReturnToFlightHome();break;
                    case "reader": openReader();break;
                    case "clipboard-stanton": case "clipboard-pyro": case "clipboard-nyx": run.UseClipboard(cmd.Substring(10));break;
                    case "stop": if(run.Active)run.Stop();break;
                    case "start-gas": case "start-port": case "demo-gas": case "demo-port": case "start-ruin": case "demo-ruin":
                        if(run.Active||run.ContractNavigating)break;
                        search.Text=cmd.EndsWith("ruin")?"Ruin Station":cmd.EndsWith("port")?"Port Tressler":"Gaslight";
                        if(run.SelectDestination(search.Text)){run.Start(cmd.StartsWith("demo"));Chart.Recenter();}
                        break;
                    case "atc-on": case "atc-off": run.AutoLanding(cmd=="atc-on");break;
                    case "hud-on": case "hud-off": if(AutoHud!=(cmd=="hud-on"))armHud();break;
                    case "jokes-on": case "jokes-off": run.SetChatter(cmd=="jokes-on");break;
                    case "voice-off": case "voice-all": case "voice-alongside":
                        run.Muted=cmd=="voice-off";
                        if(!run.Muted){run.AllFlightCues=cmd=="voice-all";if(run.SaveAllCues!=null)run.SaveAllCues(run.AllFlightCues);}
                        if(run.SaveVoiceMuted!=null)run.SaveVoiceMuted(run.Muted);
                        break;
                    default: return;
                }
                RefreshRun();
            };
        }
        RefreshRun();
    }
    readonly Label footer=new Label();
    void EnableWindowDrag(Control surface){
        Point anchor=Point.Empty,original=Point.Empty;
        bool dragging=false;
        surface.Cursor=Cursors.SizeAll;
        surface.MouseDown+=(s,e)=>{
            if(e.Button!=MouseButtons.Left)return;
            original=Location;anchor=surface.PointToScreen(e.Location);
            dragging=true;surface.Capture=true;
        };
        surface.MouseMove+=(s,e)=>{
            if(!dragging||!surface.Capture)return;
            Point at=surface.PointToScreen(e.Location);
            Location=new Point(original.X+at.X-anchor.X,original.Y+at.Y-anchor.Y);
        };
        surface.MouseUp+=(s,e)=>{if(dragging&&e.Button==MouseButtons.Left)surface.Capture=false;};
        surface.MouseCaptureChanged+=(s,e)=>{
            if(!dragging||surface.Capture)return;
            dragging=false;
            var work=Screen.FromControl(this).WorkingArea;
            Location=new Point(Math.Max(work.Left,Math.Min(Left,work.Right-Width)),Math.Max(work.Top,Math.Min(Top,work.Bottom-Height)));
            if(expanded){anchorBottom=Bottom;foldedPosition=new Point(Math.Max(work.Left,Right-foldedWidth),Math.Max(work.Top,Bottom-closedHeight));}
            if(Location!=original&&SaveOverlayPosition!=null)SaveOverlayPosition(expanded?foldedPosition:Location);
        };
    }
    protected override bool ShowWithoutActivation {get{return compact;}}
    internal IntPtr ReturnFocus;
    internal void CloseOverlay(){Hide();if(compact&&expanded){slide.Stop();SelectLayout(layoutMode);}if(NavKeys.IsGame(ReturnFocus))NavKeys.SetForegroundWindow(ReturnFocus);}
    internal void FoldOrHide(){if(expanded)SetExpanded(false);else CloseOverlay();}
    protected override bool ProcessCmdKey(ref Message msg,Keys key){if(compact&&key==Keys.Escape){FoldOrHide();return true;}return base.ProcessCmdKey(ref msg,key);}
    internal void RefreshRun(){
        if(!compact)autoLanding.Checked=run.Landing.Enabled;
        bool matches=compact||run.SelectDestination(search.Text);
        string name=run.Destination;
        if(first||run.English!=lang||run.Mixed!=mixed){
            first=false;lang=run.English;mixed=run.Mixed;
            brand.Text=compact? "⠿   STAM   ·   "+run.T("네비게이션","NAVIGATION"):"STAM     /     "+run.T("네비게이션","Navigation");
            showMap.Text=expanded?run.T("접기 ▾","Fold ▾"):run.T("지도 ▴","Map ▴");
            heading.Text=run.T("목적지 검색","Find a destination");search.AccessibleName=heading.Text;center.Text=run.T("시점 복귀","Recenter");
            share.Text=run.T("계약 화면 읽기","Read contract screen");
            autoLanding.Text=run.T("격납고 자동 호출","Automatic hangar request");
            controlMap.Text=run.T("게임 오버레이 표시 / 숨기기","Show / hide game overlay");
            atlas.Text=run.T("운항 요약으로","Flight summary");
            caption.Text=run.T("목적지까지","Distance to destination");
        }
        string shipName=run.English||run.Mixed?run.CockpitName:run.CockpitKo;
        if(!compact)brand.Text=run.T("STAM 네비게이션","STAM Navigation")+(run.Watching&&!String.IsNullOrEmpty(shipName)?"     ·     "+shipName:"");
        hud.Text=AutoHud?run.T("좌표 자동 표시 · 켜짐","Automatic coordinates · On"):run.T("좌표 자동 표시 · 꺼짐","Automatic coordinates · Off");
        area.Text=matches?run.Region:"";
        destination.Text=matches||run.Active?name:run.T("검색 결과 없음","No match");
        start.Enabled=run.Active||matches;search.Enabled=!run.Active;demo.Enabled=run.Rehearsal||(!run.Active&&matches);
        start.Text=run.Active?run.T("안내 종료","End guidance"):run.T("이곳으로 안내","Start guidance");
        demo.Text=run.Rehearsal?run.T("모의 비행 끝내기","Stop rehearsal"):run.T("모의 비행으로 미리 보기","Preview simulated flight");
        voice.Text=run.Muted?run.T("음성 꺼짐 ▾","Voice off ▾"):run.T("음성 안내 ▾","Voice ▾");
        range.Text=run.Active&&run.Fresh?run.Range.ToString("0.0")+" km":"—";
        string fixText=run.Offset==null?run.T("위치 수신 대기","Waiting for a position"):run.Fresh?run.T("좌표 수신","Position received"):run.T("마지막 확인 위치","Last known position");
        fix.Text=fixText+(run.Offset==null?"":"   "+run.LastFix.ToLocalTime().ToString("HH:mm:ss"));
        bool shipPosition=!run.Rehearsal&&run.ShipTrail.Length>0;
        string shipStatus=shipPosition?(run.ShipFresh?run.T("내 위치 수신","Receiving position"):run.T("마지막 확인 위치","Last known position"))+"  "+run.ShipAt.ToLocalTime().ToString("HH:mm:ss"):fixText;
        if(shipPosition)fix.Text=shipStatus;
        change.Text=Chart.Overview?run.T("내 함선 보기","Show my ship"):run.T("성계 전체","System atlas");
        string notice=(DateTime.UtcNow-run.CueAt).TotalSeconds<9?
            (run.CueIsStart?run.T("퀀텀 이동을 시작합니다.","Starting quantum travel."):run.CueIsQuantum?run.T("퀀텀 이동을 마쳤습니다.","Quantum travel complete."):run.T((run.ApproachName??name)+" 20 km 이내","Within 20 km of "+(run.ApproachName??name))):"";
        string atc=!run.Rehearsal&&run.Landing.Enabled&&run.AtcStation!=null?
            (run.Landing.Result==LandingResult.Sent?run.T("관제 호출 키 전송 · 배정 미확인","ATC key sent · assignment unconfirmed"):
             run.Landing.Result==LandingResult.Manual?run.T("게임에서 직접 관제를 호출하세요","Request landing in game"):""):"";
        if(atc.Length>0)notice=(run.English||run.Mixed?run.AtcEnglish:run.AtcStation)+" · "+atc;
        else if(!run.Active&&run.Landing.Enabled&&!run.Rehearsal&&notice.Length==0)
            notice=run.AtcStation==null?run.T("주변 정거장 감지 대기","Listening for nearby stations"):
                (run.English||run.Mixed?run.AtcEnglish:run.AtcStation)+" · "+run.T("접근 감지","Approach tracking");
        if(run.Active&&notice.Length==0)notice=run.Fresh&&run.Range<=LandingApproach.NoticeKm?run.T("정거장으로 접근","Approach the station"):run.T("목적지로 이동","Proceed to destination");
        action.Text=notice;
        if(!run.Active&&!run.Rehearsal&&atc.Length==0&&(DateTime.UtcNow-run.CueAt).TotalSeconds>=9&&!String.IsNullOrEmpty(run.GameTarget)){
            notice=run.T("게임 선택 목적지 · ","Game target · ")+(run.English||run.Mixed||String.IsNullOrEmpty(run.GameTargetKo)?run.GameTarget:run.GameTargetKo);
            action.Text=notice;
        }
        footer.Text=compact?(run.Active?name+"    ·    "+(run.Fresh?range.Text:shipStatus):shipPosition?shipStatus:run.T("안내 대기","Standby"))+"     "+notice:
            (run.Rehearsal?run.T("모의 비행","Rehearsal"):run.T("자유 비행","Free flight"))+"    /    "+(run.Active?name:run.T("목적지를 선택하세요","Choose a destination"))+"       ·       "+(MapChord!=null?MapChord+"   "+run.T("게임 지도","Cockpit map"):run.T("지도 단축키 사용 중","Map shortcut unavailable"));
        if(!compact&&HudKo!=null)footer.Text=run.T(HudKo,HudEn);
        if(run.ContractNavigating&&!run.Rehearsal&&!String.IsNullOrEmpty(run.MissionDestination)){
            if(!compact){
                area.Text=run.T("미션 경로","Mission route");
                destination.Text=run.MissionDestination;
                range.Text="—";action.Text=run.MissionTask??"";
            }
            footer.Text=run.MissionDestination+"    ·    "+(run.MissionTask??"");
        }
        if(run.CueIsStart&&(DateTime.UtcNow-run.CueAt).TotalSeconds<9&&!String.IsNullOrEmpty(run.LegTarget)){
            string leg=run.English||run.Mixed||String.IsNullOrEmpty(run.LegTargetKo)?run.LegTarget:run.LegTargetKo;
            footer.Text=run.T("퀀텀 시작 · 선택 표적  ","Quantum start · selected target  ")+leg;
        }
        if(!String.IsNullOrEmpty(run.LegNotice)&&(DateTime.UtcNow-run.CueAt).TotalSeconds<10)action.Text=footer.Text=run.English?run.LegNoticeEn:run.LegNotice;
        if(run.ChatterEnabled&&!String.IsNullOrEmpty(run.ChatterText)&&(DateTime.UtcNow-run.ChatterAt).TotalSeconds<6&&
            (DateTime.UtcNow-run.CueAt).TotalSeconds>10&&atc.Length==0)footer.Text=run.ChatterText;
        if(compact&&layoutMode!="bar"&&!expanded){
            string target=run.ContractNavigating&&!String.IsNullOrEmpty(run.MissionDestination)?run.MissionDestination:
                run.Active?name:!String.IsNullOrEmpty(run.GameTargetKo)?run.GameTargetKo:run.GameTarget;
            string status=run.Active&&run.Fresh&&!run.ContractNavigating?range.Text:!String.IsNullOrEmpty(notice)?notice:shipStatus;
            footer.Text=!String.IsNullOrEmpty(run.LegNotice)&&(DateTime.UtcNow-run.CueAt).TotalSeconds<10?run.T(run.LegNotice,run.LegNoticeEn):String.IsNullOrEmpty(target)?status:target+Environment.NewLine+status;
            if(layoutMode=="mini")showMap.Text="⤢";
        }
        if(!run.Rehearsal&&(DateTime.UtcNow-run.AtcReceiptAt).TotalSeconds<9){
            string receipt=run.AtcDirection=="departure"?run.T("출항 요청 접수","Departure request received"):
                run.AtcDirection=="landing"?run.T("착륙 요청 접수","Landing request received"):
                run.T("관제 요청 접수","ATC request received");
            action.Text=footer.Text=receipt;
        }
        if(compact&&DateTime.UtcNow<run.ShowAnswerUntil&&!String.IsNullOrWhiteSpace(run.LastSpokenAnswer))
            footer.Text=run.T("답변 · ","Answer · ")+run.LastSpokenAnswer;
        if(compact){
            var mic=VoiceControls==null?null:VoiceControls();
            bool listening=mic!=null&&mic.Listening,processing=mic!=null&&mic.ProcessingSpeech;
            listen.Text=listening?run.T("● 듣는 중","● Listening"):run.T("말하기","Speak");
            listen.BackColor=listening?Color.FromArgb(91,74,43):Color.FromArgb(34,37,39);
            findPlace.Text=run.T("검색","Search");
            string heard=mic==null?null:mic.LastHeard;
            transcript.Text=listening?run.T("말씀하세요 · 다시 누르면 전송","Speak now · tap again to send"):processing?run.T("음성 인식 중…","Recognizing speech…"):!String.IsNullOrWhiteSpace(heard)?run.T("들은 말   ","Heard   ")+heard:mic!=null&&!String.IsNullOrEmpty(mic.TalkStatus)?mic.TalkStatus:run.T("마우스 4를 한 번 눌러 말하세요","Tap Mouse 4 to speak");
            string target=run.CueIsStart&&!String.IsNullOrWhiteSpace(run.LegTarget)?run.T(run.LegTargetKo??run.LegTarget,run.LegTarget):
                run.ContractNavigating?run.MissionDestination:run.Active?name:run.T(run.GameTargetKo??run.GameTarget,run.GameTarget);
            railTarget.Text=String.IsNullOrWhiteSpace(target)?(!String.IsNullOrWhiteSpace(shipName)?shipName:run.T("네비게이션 대기","Navigation standby")):target;
            if(run.Active&&run.Fresh&&!run.ContractNavigating&&!String.IsNullOrWhiteSpace(range.Text))railTarget.Text+="   ·   "+range.Text;
            if(footer.Text.StartsWith(railTarget.Text,StringComparison.Ordinal))footer.Text=footer.Text.Substring(railTarget.Text.Length).Trim(' ','·');
            if(run.Active&&footer.Text.StartsWith(name+"    ·    ",StringComparison.Ordinal)&&run.Fresh)footer.Text=notice;
            if(footer.Text.StartsWith((target??"")+Environment.NewLine,StringComparison.Ordinal))footer.Text=footer.Text.Substring((target??"").Length).Trim();
            footer.Text=footer.Text.Replace(Environment.NewLine,"  ·  ").Trim();
        }
        Chart.AutoHud=AutoHud;Chart.UpdatePosition();
    }
}

