using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal sealed partial class BridgeWindow {
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w,uint msg,IntPtr key,IntPtr data);
    [DllImport("user32.dll")] static extern void keybd_event(byte key,byte scan,uint flags,UIntPtr extra);
    static void ReviewKey(Keys key,bool pressed){keybd_event((byte)key,0,pressed?0u:2u,UIntPtr.Zero);}
    static void Pump(int ms){var end=DateTime.UtcNow.AddMilliseconds(ms);while(DateTime.UtcNow<end){Application.DoEvents();Thread.Sleep(10);}}
    static void Verify(bool value,string name){if(!value)throw new InvalidOperationException(name);}
    internal static int CheckRouteSpeech(string directory){
        var rows=new List<string>();
        try{
            CompanionOverlay.CheckRouteDecisions();
            foreach(var file in Directory.GetFiles(directory,"*.wav")){
                byte[] bytes=File.ReadAllBytes(file);int pos=12;
                while(pos+8<=bytes.Length&&System.Text.Encoding.ASCII.GetString(bytes,pos,4)!="data"){
                    int length=BitConverter.ToInt32(bytes,pos+4);pos+=8+length+(length&1);
                }
                byte[] pcm=new byte[BitConverter.ToInt32(bytes,pos+4)+32000];
                Buffer.BlockCopy(bytes,pos+8,pcm,0,pcm.Length-32000);
                if(Path.GetFileNameWithoutExtension(file)=="어디야"){
                    KoreanRecognition.Phrase question=null;
                    using(var engine=new KoreanRecognition()){
                        for(int offset=0;offset<pcm.Length&&question==null;offset+=3200){
                            int count=Math.Min(3200,pcm.Length-offset);
                            var chunk=new byte[count];Buffer.BlockCopy(pcm,offset,chunk,0,count);
                            question=engine.Feed(chunk,count);
                        }
                        if(question==null)question=engine.Finish();
                    }
                    question=KoreanRecognition.Refine(question,pcm,false,CancellationToken.None);
                    CompanionOverlay.CheckDestinationAnswer(question.text,question.Confidence,directory);
                    rows.Add("질문 | "+question.text+" | 가스라이트 녹음 확인");
                }
                var result=KoreanRecognition.FromRecording(pcm,CancellationToken.None,routeQuestion:true);
                string vosk=result.text;
                result=KoreanRecognition.Refine(result,pcm,true,CancellationToken.None);
                bool? reply=CompanionOverlay.RouteReply(result.text);
                rows.Add(Path.GetFileNameWithoutExtension(file)+" | "+result.text+" | "+result.Confidence.ToString("0.00")+" | "+
                    (!reply.HasValue||result.Confidence<.85f&&!result.ConfirmedRouteReply?"확인 필요":reply==true?"승인":"취소")+" | Vosk="+vosk+" | Whisper="+result.WhisperText+" | "+result.WhisperMs+" ms | "+(result.WhisperPeak/1048576)+" MiB");
            }
            File.WriteAllLines(Path.Combine(directory,"whisper-result.txt"),rows.ToArray());return 0;
        }catch(Exception e){File.WriteAllText(Path.Combine(directory,"whisper-result.txt"),e.ToString());return 1;}
    }
    internal static int CheckNavigationInput(string output){
        try{
            using(var overlay=new CompanionOverlay(s=>{},false,Path.GetTempPath()))
            using(var englishOverlay=new CompanionOverlay(s=>{},true,Path.GetTempPath()))
            using(var run=new FreeFlightRun())
            using(var dock=new FreeFlightWindow(run,true,()=>{},()=>{})){
                Verify(overlay.ReadOnlyTopic("잡담, 오늘 기븐 어때?")==null,"Korean transcription error");
                Verify(overlay.ReadOnlyTopic("너 기분은 좀 어때")==null,"Korean paraphrase");
                Verify(overlay.ReadOnlyTopic("다음 목적찌 알려조")=="destination","route typo");
                Verify(overlay.ReadOnlyTopic("다음 행선지가 어디지?")=="destination","route paraphrase");
                Verify(englishOverlay.ReadOnlyTopic("what is the next stop")=="destination","English route question");
                foreach(var s in new[]{"다시 요청하지 마","적재 완료","수량 18로 변경","다음 목적지 삭제","커피 주문해"})
                    Verify(overlay.ReadOnlyTopic(s)==null,"unmatched or action: "+s);
                run.Muted=true;var one=run.Chatter("dad");Verify(one.Length>0&&one!=run.Chatter("dad"),"two distinct replies");
                run.SetChatter(false);Verify(run.Chatter("dad")=="잡담이 꺼져 있습니다.","mute");
                dock.Location=new Point(80,400);dock.Show();Pump(100);
                var rect=dock.Bounds;var b=(Button)typeof(FreeFlightWindow).GetField("showMap",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(dock);
                b.PerformClick();Pump(350);Verify(dock.Height>rect.Height&&dock.Bottom==rect.Bottom,"expand up from dock");
                var key=typeof(FreeFlightWindow).GetMethod("ProcessCmdKey",BindingFlags.Instance|BindingFlags.NonPublic);
                key.Invoke(dock,new object[]{new Message(),Keys.Escape});Pump(350);
                Verify(dock.Visible&&dock.Bounds==rect,"Escape folds to dock");
                var savedModes=new List<string>();dock.SaveLayoutMode=mode=>savedModes.Add(mode);
                dock.PositionForLayout=(mode,size)=>mode=="mini"?new Point(160,220):new Point(100,400);
                dock.SelectLayout("mini");Verify(dock.Chart.Visible&&dock.Top==220&&dock.Width<rect.Width,"minimap preset");
                var grip=(Control)typeof(FreeFlightWindow).GetField("footer",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(dock);
                Point savedPoint=Point.Empty;dock.SaveOverlayPosition=p=>savedPoint=p;
                var mouseFlags=BindingFlags.Instance|BindingFlags.NonPublic;
                typeof(Control).GetMethod("OnMouseDown",mouseFlags).Invoke(grip,new object[]{new MouseEventArgs(MouseButtons.Left,1,4,4,0)});
                typeof(Control).GetMethod("OnMouseMove",mouseFlags).Invoke(grip,new object[]{new MouseEventArgs(MouseButtons.Left,0,36,24,0)});
                typeof(Control).GetMethod("OnMouseUp",mouseFlags).Invoke(grip,new object[]{new MouseEventArgs(MouseButtons.Left,1,4,4,0)});
                Verify(savedPoint==dock.Location&&savedPoint==new Point(192,240),"dragged minimap saves new location");
                var mini=dock.Bounds;b.PerformClick();Pump(350);key.Invoke(dock,new object[]{new Message(),Keys.Escape});Pump(350);
                Verify(dock.Bounds==mini&&dock.Chart.Visible,"expanded minimap returns to saved position");
                dock.SelectLayout("summary");Verify(!dock.Chart.Visible&&dock.Width<mini.Width&&dock.Top==400,"compact information mode");
                dock.SelectLayout("bar");Verify(!dock.Chart.Visible&&savedModes.Count==3,"movable bar restored");
            }
            File.WriteAllText(output,"PASS Korean and English input, action exclusions, alternate replies, mute, draggable layouts, saved minimap position, summary and Escape.");return 0;
        }catch(Exception e){File.WriteAllText(output,e.ToString());return 1;}
    }
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int ReadWindowStyle(IntPtr hwnd,int index);
    internal static int CheckAnswerDisplay(string path){
        try{
            const string reply="가스라이트까지 20킬로미터입니다.";
            using(var app=new BridgeWindow(false)){
                app.ShowInTaskbar=false;app.StartPosition=FormStartPosition.Manual;app.Location=new Point(-20000,100);app.Show();
                var listener=app.Overlay();
                typeof(CompanionOverlay).GetMethod("Answer",BindingFlags.Instance|BindingFlags.NonPublic).Invoke(listener,new object[]{reply,false,null});
                app.PerformLayout();
                Verify(app.answerText.Visible&&app.answerText.Text==reply&&app.answerText.Height>=app.answerText.Font.Height*2,"main answer readable");
                app.ChoosePage(true);
                Verify(app.answerText.Visible&&app.answerLabel.Text=="최근 답변","answer survives tab change");
                using(var viewport=new Form())
                using(var toast=new GameAnswerToast()){
                    viewport.ShowInTaskbar=false;viewport.StartPosition=FormStartPosition.Manual;
                    viewport.Bounds=new Rectangle(Screen.PrimaryScreen.WorkingArea.Location,new Size(800,460));
                    viewport.Show();viewport.Activate();Pump(150);var focus=NavKeys.GetForegroundWindow();
                    toast.Present(viewport.Handle,reply,false,Rectangle.Empty);
                    Verify(toast.Visible&&viewport.RectangleToScreen(viewport.ClientRectangle).Contains(toast.Bounds),"answer appears inside the game viewport with the dock closed");
                    Verify(NavKeys.GetForegroundWindow()==focus,"answer does not take keyboard focus: before "+focus+" after "+NavKeys.GetForegroundWindow()+" toast "+toast.Handle+" viewport "+viewport.Handle);
                    var styles=ReadWindowStyle(toast.Handle,-20);
                    Verify((styles&0x08000028)==0x08000028,"answer is topmost, click-through and cannot activate");
                    bool readable=false;foreach(Control c in toast.Controls)if(c.Text==reply&&c.Visible&&c.Width>50&&c.Height>=c.Font.Height)readable=true;
                    Verify(readable,"answer text displayed in game notification");
                }
                using(var dock=new FreeFlightWindow(app.freeRun,true,()=>{},()=>{})){
                    var label=(Label)typeof(FreeFlightWindow).GetField("footer",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(dock);
                    foreach(string mode in new[]{"bar","mini","summary"}){
                        dock.SelectLayout(mode);dock.RefreshRun();
                        Verify(label.Text.Contains(reply),"missing answer in "+mode);
                    }
                    app.freeRun.ShowAnswerUntil=DateTime.UtcNow.AddSeconds(-1);dock.RefreshRun();
                    Verify(!label.Text.Contains(reply)&&app.answerText.Text==reply,"app retains answer after overlay expires");
                }
            }
            File.WriteAllText(path,"PASS: in-game answer window with dock closed, no focus change, click-through, common app panel, dock modes and expiration.");return 0;
        }catch(Exception ex){File.WriteAllText(path,ex.ToString());return 1;}
    }
    internal static int CheckAppChart(string path){
        Action<string> mark=value=>File.WriteAllText(path+".stage",value);
        try{
            mark("creating navigation");
            using(var app=new BridgeWindow(false)){
                app.ShowInTaskbar=false;app.StartPosition=FormStartPosition.Manual;
                app.Location=new Point(-20000,100);
                mark("showing navigation");app.Show();app.ClientSize=new Size(960,800);
                app.CaptureHeaderChoices(Path.GetDirectoryName(path));
                mark("opening chart");app.OpenFreeMap();mark("waiting for chart");var map=app.largeChart;
                Verify(!map.TopLevel&&map.Parent==app.flightHome,"map belongs to the app");
                for(int i=0;i<400&&!map.Chart.Ready;i++)Pump(100);
                Verify(map.Chart.Ready,"shared web map ready");mark("chart initialized");
                var browser=(Microsoft.Web.WebView2.WinForms.WebView2)map.Chart.Controls[0];
                Func<string,string> script=js=>{
                    Verify(browser.CoreWebView2!=null&&!browser.IsDisposed,"WebView still attached: "+js);
                    var result=browser.CoreWebView2.ExecuteScriptAsync(js);
                    while(!result.IsCompleted)Pump(20);
                    return result.GetAwaiter().GetResult();
                };
                Verify(script("document.getElementById('deck-dest').hidden && document.getElementById('deck-start').disabled")=="true","empty plan on standby");
                Verify(script("document.querySelectorAll('#deck-worlds button').length")!="0","planet destinations available");
                Verify(app.languageButton.Visible&&app.settingsToggle.Visible,"Language and settings visible");
                var languages=app.languageButton.ContextMenuStrip;
                foreach(var choice in new[]{2,1,0}){
                    app.languageButton.PerformClick();Pump(60);
                    Verify(languages.Visible&&languages.Items.Count==3,"language menu");
                    languages.Items[choice].PerformClick();languages.Close();
                    Verify(app.english==(choice==2)&&app.mixedNames==(choice==1),"native language choice");
                }
                Verify(script("!document.querySelector('.deck-identity h1') && !!document.querySelector('#deck-worlds button')")=="true","one native masthead above the flight chart");
                bool initialAutoCall=app.freeRun.Landing.Enabled;
                try{
                    string pref=Path.Combine(Path.GetDirectoryName(app.settings),"automatic-station-atc.txt");
                    foreach(bool enabled in new[]{!initialAutoCall,initialAutoCall}){
                        script("document.getElementById('deck-atc').click()");
                        for(int tick=0;tick<50&&app.freeRun.Landing.Enabled!=enabled;tick++)Pump(40);
                        Verify(app.freeRun.Landing.Enabled==enabled&&File.ReadAllText(pref).Trim()==(enabled?"1":"0"),"visible hangar switch updates and saves preference");
                    }
                }finally{app.freeRun.AutoLanding(initialAutoCall);}
                Pump(650);
                mark("capturing chart");var capture=map.Chart.Snapshot();
                while(!capture.IsCompleted)Pump(25);
                using(var chart=capture.GetAwaiter().GetResult())
                using(var shot=new Bitmap(app.ClientSize.Width,app.ClientSize.Height)){
                    app.DrawToBitmap(shot,new Rectangle(Point.Empty,shot.Size));
                    var origin=app.PointToClient(map.Chart.PointToScreen(Point.Empty));
                    using(var panel=new Bitmap(map.Width,map.Height))
                    using(var g=Graphics.FromImage(shot)){
                        map.DrawToBitmap(panel,new Rectangle(Point.Empty,panel.Size));
                        g.DrawImageUnscaled(panel,app.PointToClient(map.PointToScreen(Point.Empty)));
                        g.DrawImage(chart,new Rectangle(origin,map.Chart.ClientSize));
                    }
                    var bounds=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<double[]>(
                        script("(()=>{const b=document.querySelector('.chart-surface article').getBoundingClientRect();return [b.left/innerWidth,b.top/innerHeight,b.width/innerWidth,b.height/innerHeight]})()"));
                    var chartBox=new Rectangle((int)(bounds[0]*chart.Width),(int)(bounds[1]*chart.Height),(int)(bounds[2]*chart.Width),(int)(bounds[3]*chart.Height));
                    using(var chartOnly=chart.Clone(chartBox,chart.PixelFormat))
                        chartOnly.Save(System.IO.Path.Combine(System.IO.Path.GetDirectoryName(path),"네비게이션-웹지도.png"),System.Drawing.Imaging.ImageFormat.Png);
                    shot.Save(path,System.Drawing.Imaging.ImageFormat.Png);
                }
                app.freeRun.Muted=true;
                script("const s=document.getElementById('deck-system');s.value='nyx';s.dispatchEvent(new Event('change'));");
                Pump(200);Verify(script("document.querySelector('main').dataset.system")=="\"nyx\"","system switch");
                script("const p=document.getElementById('deck-port');p.value='gas';p.dispatchEvent(new Event('change'));document.getElementById('deck-demo').click();");
                Pump(700);Verify(app.freeRun.Active&&app.freeRun.Rehearsal,"in-app rehearsal started");
                script("document.getElementById('deck-start').click()");Pump(200);
                Verify(!app.freeRun.Active,"guidance stopped");
                var played=new List<string>();app.freeRun.ReviewPlayback=name=>played.Add(name);app.freeRun.Muted=false;
                map.Chart.SearchPlaces();Pump(250);
                Verify(script("document.getElementById('deck-palette').open")=="true","search palette opens");
                script("const q=document.getElementById('deck-query');q.value='Ruin';q.dispatchEvent(new Event('input'));");
                Verify(script("document.querySelectorAll('#deck-hits button').length>0")=="true","Ruin searchable");
                script("document.getElementById('deck-palette').close();const rp=document.getElementById('deck-port');rp.value='ruin';rp.dispatchEvent(new Event('change'));document.getElementById('deck-demo').click()");
                for(int i=0;i<180&&app.freeRun.Legs.Index<1;i++)Pump(100);
                Verify(app.freeRun.Legs.Index==1&&(app.freeRun.LegNotice??"").Contains("루인"),"Terminus arrival and next destination: "+app.freeRun.LegNotice);
                for(int i=0;i<180&&(!app.freeRun.Legs.Complete||played.Count<4);i++)Pump(100);Pump(350);
                Verify(app.freeRun.Legs.Complete&&script("document.getElementById('deck-route').hidden")=="true","Ruin arrival and empty remaining legs");
                Verify(String.Join(",",played.ToArray())=="terminus-depart,terminus-arrive,ruin-depart,ruin-arrive","four packaged recordings in playback order: "+String.Join(",",played.ToArray()));app.freeRun.Muted=true;
                script("document.getElementById('deck-start').click()");Pump(200);
                script("document.querySelector('[data-cmd=summary]').click()");Pump(200);
                Verify(!map.Visible,"summary action");
                app.OpenFreeMap();
                var area=new Rectangle(-1920,0,1920,1040);
                Verify(HalfWindow(area,620,true)==new Rectangle(-960,0,960,1040)&&HalfWindow(area,620,false)==new Rectangle(-1920,0,960,1040),"16:9 companion screen split");
                foreach(var width in new[]{960,1920}){
                    app.ClientSize=new Size(width,1040);Pump(450);
                    mark("capturing layout "+width);if(width==960)app.CaptureHeaderChoices(Path.GetDirectoryName(path));
                    if(width==960)using(var full=new Bitmap(app.ClientSize.Width,app.ClientSize.Height)){
                        app.DrawToBitmap(full,new Rectangle(Point.Empty,full.Size));
                        using(var header=full.Clone(new Rectangle(0,0,full.Width,105),full.PixelFormat))
                            header.Save(Path.Combine(Path.GetDirectoryName(path),"네비게이션-상단바.png"),System.Drawing.Imaging.ImageFormat.Png);
                    }
                    Verify(script("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.chart-surface').clientHeight>220")=="true","half/full viewport "+width);
                    var imageTask=map.Chart.Snapshot();while(!imageTask.IsCompleted)Pump(15);
                    using(var shot=imageTask.GetAwaiter().GetResult())shot.Save(System.IO.Path.Combine(System.IO.Path.GetDirectoryName(path),width==960?"네비게이션-절반.png":"네비게이션-최대화.png"),System.Drawing.Imaging.ImageFormat.Png);
                }
                app.ClientSize=new Size(820,600);Pump(250);
                Verify(script("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.chart-surface').clientHeight>120")=="true","compact desktop layout");
                var priorLanguage=app.english?"en":app.mixedNames?"mix":"ko";
                try{
                    foreach(var language in new[]{"en","mix","ko"}){
                        app.Receive("{\"type\":\"display\",\"display\":{\"language\":\""+language+"\"}}");
                        Verify(app.english==(language=="en")&&app.mixedNames==(language=="mix"),"linked web language "+language);
                    }
                }finally{app.SetLanguage(priorLanguage=="en",priorLanguage=="mix",false);}
                Verify(app.appUpdate.Parent is NavigationMast&&app.appUpdate.Visible&&app.appUpdate.Enabled,"update available on flight mast");app.ChoosePage(true);Verify(app.appUpdate.Visible&&app.appUpdate.Enabled,"update available on settings mast");
                foreach(string key in new[]{"mission","operations","market","map"}){
                    app.SwitchWorkspace(key);
                    bool loaded=false;
                    for(int i=0;i<130&&!loaded;i++){
                        Pump(100);if(!app.consoleReady)continue;
                        var check=app.consoleWeb.CoreWebView2.ExecuteScriptAsync("location.hash.startsWith('#/"+(key=="market"?"division":key)+"?') && document.getElementById('root')?.innerText.length>25");
                        while(!check.IsCompleted)Pump(10);loaded=check.Result=="true";
                    }
                    Verify(loaded,"embedded "+key+" workspace");
                }
                var core=app.consoleWeb.CoreWebView2;
                Func<string,string> openingJs=js=>{var a=core.ExecuteScriptAsync(js);while(!a.IsCompleted)Pump(10);return a.Result;};
                core.Navigate(app.ConsoleOrigin()+"/console/#/service?lang=ko&opening=replay");
                for(int i=0;i<80&&openingJs("!!document.querySelector('.stam-header-language select')")!="true";i++)Pump(100);
                foreach(var item in new[]{"1:mix","2:en","0:ko"}){
                    var choice=item.Split(':');
                    openingJs("(()=>{const s=document.querySelector('.departure-bar .stam-header-language select');s.value='"+choice[1]+"';s.dispatchEvent(new Event('change',{bubbles:true}));})()");Pump(100);
                    Verify(openingJs("location.hash.includes('lang="+choice[1]+"') && document.querySelector('.departure-bar .stam-header-language select').value==='"+choice[1]+"' && !document.querySelector('#departure-premiere')")=="true","opening language "+choice[1]+" and removed party film");
                }
                app.Close();
            }
            if(File.Exists(path+".error"))File.Delete(path+".error");File.Delete(path+".stage");
            return 0;
        }catch(Exception e){System.IO.File.WriteAllText(path+".error",e.ToString());return 1;}
    }
    void CaptureHeaderChoices(string directory){
        bool originalFace=HoloFonts.ReviewPretendard;
        foreach(var face in new[]{"Pretendard","SUIT"}){
            HoloFonts.ReviewPretendard=face=="Pretendard";
            HoloFonts.CheckSelection(Path.Combine(directory,"서체-"+face+".json"));
            Invalidate(true);Update();Pump(80);
            using(var full=new Bitmap(ClientSize.Width,ClientSize.Height)){
                DrawToBitmap(full,new Rectangle(Point.Empty,full.Size));
                using(var crop=full.Clone(new Rectangle(0,0,full.Width,105),full.PixelFormat))
                    crop.Save(Path.Combine(directory,"상단바-"+face+".png"),System.Drawing.Imaging.ImageFormat.Png);
            }
        }
        HoloFonts.ReviewPretendard=originalFace;Invalidate(true);Update();
        var button=workspaceButtons[1];
        using(var strip=new Bitmap(450,85))
        using(var g=Graphics.FromImage(strip)){
            g.Clear(Color.FromArgb(20,22,24));var labels=new[]{"기본","커서를 올렸을 때","눌렀을 때"};
            for(int i=0;i<3;i++){
                button.PreviewPointer(i);Pump(280);
                using(var frame=new Bitmap(button.Width,button.Height)){
                    button.DrawToBitmap(frame,new Rectangle(Point.Empty,frame.Size));
                    g.DrawImageUnscaled(frame,i*150+(150-frame.Width)/2,6);
                }
                HoloFonts.Draw(g,labels[i],button.Font,DeckTheme.Ink,new Rectangle(i*150,48,150,28),true);
            }
            button.PreviewPointer(0);button.Capture=false;
            strip.Save(Path.Combine(directory,"상단바-버튼상태.png"),System.Drawing.Imaging.ImageFormat.Png);
        }
    }
    static void CheckLandingAndStandby(){
        var t=DateTime.UtcNow;
        using(var flight=new FreeFlightRun()){
            var spoken=new List<string>();flight.ReviewPlayback=name=>spoken.Add(name);
            flight.AutoLanding(false);
            long ms=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-3000;
            var station=new Dictionary<string,object>{{"id","s1"},{"name","Example Station"},{"ko","정거장"},{"at",ms},{"km",20.2}};
            var packet=new Dictionary<string,object>{{"session","standby"},{"watching",true},{"arrival",null},{"at",null},{"offset",null},{"station",station}};
            flight.Read(packet);
            Verify(spoken.Count==0,"quiet above 20 km");
            station["at"]=ms+500;station["km"]=20.0;flight.Read(packet);flight.Read(packet);
            Verify(String.Join(",",spoken)=="approach-20","standby 20 km with ATC off");
            flight.ContractNavigating=true;flight.MissionApproach("pyro:s1","Example Station",true);
            Verify(spoken.Count==1,"contract and local coordinates share one station announcement");
            int sent=0;flight.SendLanding=()=>{sent++;return LandingResult.Sent;};
            station["at"]=ms+650;station["km"]=7.1;flight.Read(packet);
            station["at"]=ms+800;station["km"]=6.9;flight.Read(packet);
            Verify(sent==0&&spoken.Count==1,"manual hangar requests keep approach guidance only");
            flight.AutoLanding(true);
            station["at"]=ms+1000;station["km"]=7.1;flight.Read(packet);
            Verify(sent==0,"hold ATC above seven");
            station["at"]=ms+1500;station["km"]=7.0;flight.Read(packet);flight.Read(packet);
            Verify(sent==1&&spoken.Count==1,"seven km request once without cutting approach speech");
            int receipts=0;flight.ReceiptObserved=direction=>{Verify(direction=="landing","approach context");receipts++;};
            packet["atcReceipt"]=new Dictionary<string,object>{{"at",ms+2000},{"direction","landing"}};
            flight.Read(packet);flight.Read(packet);
            var next=typeof(FreeFlightRun).GetField("nextClip",BindingFlags.Instance|BindingFlags.NonPublic);
            next.SetValue(flight,DateTime.MinValue);flight.Tick();
            Verify(receipts==1&&String.Join(",",spoken)=="approach-20,landing-call-sent","speak only once on game acknowledgment");
        }
        using(var cabin=new FreeFlightRun()){
            long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var clips=new List<string>();cabin.ReviewPlayback=clips.Add;
            var packet=new Dictionary<string,object>{{"session","galaxy-flight"},{"watching",true},{"arrival",null},{"at",null},{"offset",null},
                {"cockpitChannel","b0be76e37891abfb/test"},{"cockpitName","RSI Galaxy"},{"cockpitJoinedAt",now-60000}};
            cabin.Read(packet);cabin.Tick();Verify(clips.Count==0,"old comms are silent on reconnect");
            packet["cockpitJoinedAt"]=now;cabin.Read(packet);cabin.Tick();cabin.Read(packet);
            Verify(clips.Count==1&&clips[0]=="welcome","fresh Galaxy boarding speaks without visible hints");
            var leave=new Dictionary<string,object>{{"at",now},{"channel","b0be76e37891abfb/test"}};
            packet["cockpitLeave"]=leave;packet["cockpitChannel"]=null;packet["cockpitName"]=null;packet["cockpitJoinedAt"]=0;
            cabin.Read(packet);cabin.Read(packet);
            var clock=typeof(FreeFlightRun).GetField("nextClip",BindingFlags.Instance|BindingFlags.NonPublic);
            clock.SetValue(cabin,DateTime.MinValue);cabin.Tick();
            Verify(String.Join(",",clips)=="welcome,farewell","explicit matching ship departure says goodbye once");
            packet["session"]="other";cabin.Read(packet);cabin.Tick();
            Verify(clips.Count==2,"session reset never says goodbye");
        }
        var seq=new CockpitSequence();var phases=new List<string>();
        seq.Welcome("galaxy/test",phases.Add);
        seq.Observe("galaxy/test","idle-controls",t,phases.Add);
        seq.Observe("galaxy/test","idle-controls",t.AddMilliseconds(500),phases.Add);
        seq.Observe("galaxy/test","powered-controls",t.AddSeconds(1),phases.Add);
        seq.Observe("galaxy/test","powered-controls",t.AddSeconds(2),phases.Add);
        seq.Observe("galaxy/test","powered-controls",t.AddSeconds(3),phases.Add);
        Verify(String.Join(",",phases)=="welcome","powering up does not announce readiness");
        foreach(string lang in new[]{"ko","en"}){
            string dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",lang);
            if(lang=="ko")Verify(GreetingAudio.Recording(dir,"b0be76e37891abfb")!=null&&GreetingAudio.Recording(dir,"5b609a891c6bce46")==null,"approved Galaxy recording and M80 slot fallback");
            Verify(GreetingAudio.Assemble(dir,"b0be76e37891abfb",lang=="en")!=null,"Galaxy greeting renders "+lang);
            Verify(GreetingAudio.Assemble(dir,"5b609a891c6bce46",lang=="en")!=null,"M80 greeting renders "+lang);
            Verify(GreetingAudio.Assemble(dir,"0000000000000000",lang=="en")==null,"missing name uses complete fallback");
            foreach(string cue in new[]{"farewell","atc-departure","atc-landing","atc-unknown"})
                Verify(File.Exists(Path.Combine(dir,cue+".wav")),"missing approved recording "+lang+"/"+cue);
        }
        foreach(double ground in new[]{9.70,-53.22}){
            var flight=new CockpitSequence();var cues=new List<string>();
            var seat=new[]{0.0,8.54,1.52};
            flight.Position("ship","bay","id",seat,ground,t,cues.Add);
            flight.Position("ship","bay","id",seat,ground,t.AddSeconds(2),cues.Add);
            flight.Request("departure",t.AddSeconds(3));
            Verify(cues.Count==0,"ATC receipt is not liftoff");
            flight.Position("ship","bay","id",seat,ground+4,t.AddSeconds(4),cues.Add);
            flight.Position("ship","bay","id",seat,ground+11.62,t.AddSeconds(6),cues.Add);
            for(int i=7;i<12;i++)flight.Observe("ship","air",t.AddSeconds(i),cues.Add);
            flight.Request("landing",t.AddSeconds(15));
            for(int i=0;i<5;i++)flight.Position("ship","another bay","id",seat,80-Math.Min(i,2)*4,t.AddSeconds(18+i*2),cues.Add);
            Verify(String.Join(",",cues)=="liftoff","cross-ship lift once and hover quiet");
            for(int i=0;i<6;i++)flight.Observe("ship","ground-ready",t.AddSeconds(30+i),cues.Add);
            Verify(String.Join(",",cues)=="liftoff,landed","confirmed touchdown once in new bay");
            var walker=new CockpitSequence();
            walker.Position("other","bay","other-id",seat,ground,t,cues.Add);
            walker.Request("departure",t.AddSeconds(1));
            for(int i=1;i<=4;i++)walker.Position("other","bay","other-id",new[]{0.0,8.0+i,1.5},ground+i*3,t.AddSeconds(i*2),cues.Add);
            Verify(cues.Count==2,"moving inside another ship is not takeoff");
        }
        var phoenix=new CockpitSequence();var padEvents=new List<string>();
        for(int i=0;i<4;i++)phoenix.Observe("phoenix","air",t.AddSeconds(i),padEvents.Add);
        phoenix.Inbound(t.AddSeconds(4));
        for(int i=4;i<8;i++)phoenix.Observe("phoenix","ground-ready",t.AddSeconds(i),padEvents.Add);
        for(int i=8;i<12;i++)phoenix.Observe("phoenix","air",t.AddSeconds(i),padEvents.Add);
        Verify(!padEvents.Contains("liftoff"),"landing on Gaslight's external pad cannot announce lift from HUD alone");
        var gate=new LandingApproach();int calls=0;
        Func<LandingResult> send=()=>{calls++;return LandingResult.Sent;};
        gate.Observe("a",t,5.3,send);gate.Observe("a",t.AddSeconds(1),4.8,send);
        Verify(calls==0,"disabled landing");
        gate.Enabled=true;gate.Observe("a",t,4.8,send);gate.Observe("a",t.AddSeconds(1),4.5,send);
        Verify(calls==0,"already inside on first fix");
        gate.Observe("a",t.AddSeconds(2),5.2,send);gate.Observe("a",t.AddSeconds(20),4.9,send);
        Verify(calls==0,"stale crossing");
        gate.Observe("a",t.AddSeconds(21),7.2,send);
        gate.Observe("a",t.AddSeconds(22),7.0,()=>LandingResult.Waiting);
        gate.Observe("a",t.AddSeconds(22),7.0,send);
        Verify(calls==0,"duplicate reading / focus defer");
        gate.Observe("a",t.AddSeconds(23),6.9,send);gate.Observe("a",t.AddSeconds(24),6.8,send);
        Verify(calls==1&&gate.Result==LandingResult.Sent,"one request per approach");
        int repeat=0;
        Func<LandingResult> count=()=>{repeat++;return LandingResult.Sent;};
        var edge=new LandingApproach{Enabled=true};
        int sample=0;
        foreach(double km in new[]{7.4,7.1,7.02})edge.Observe("ruin",t.AddSeconds(sample++),km,count);
        Verify(repeat==0,"hold above seven km");
        foreach(double km in new[]{7.0,7.1,7.03,6.99,7.15,6.97})edge.Observe("ruin",t.AddSeconds(sample++),km,count);
        Verify(repeat==1,"seven km boundary jitter");
        foreach(double km in new[]{8.0,9.0,9.2,8.4,7.01,6.98})edge.Observe("ruin",t.AddSeconds(sample++),km,count);
        Verify(repeat==2,"new inbound pass after rearming");
        var retried=0;
        Func<LandingResult> resend=()=>{retried++;return LandingResult.Sent;};
        edge.Retry(t.AddSeconds(sample-1),resend);
        Verify(retried==0,"no immediate repeat");
        edge.Retry(t.AddSeconds(sample+1),resend);
        edge.Retry(t.AddSeconds(sample+1),resend);
        edge.Retry(t.AddSeconds(sample+8),resend);
        Verify(retried==1,"one explicit retry with fresh station");
        edge.Observe("different station",t.AddSeconds(sample+9),6.9,count);
        edge.Retry(t.AddSeconds(sample+9),resend);
        Verify(retried==1,"no retry from another station");
        gate.Observe("b",t.AddSeconds(25),5.4,send);gate.Observe("b",t.AddSeconds(26),.5,send);
        Verify(calls==1,"jump or interior");
        using(var run=new FreeFlightRun()){
            run.Muted=true;run.AutoLanding(true);run.SendLanding=send;
            var packet=new Dictionary<string,object>{{"session","one"},{"watching",true},{"arrival",t.AddSeconds(-3).ToString("o")},{"offset",null},{"at",null},{"atcFlight",null}};
            run.Read(packet);Verify(run.CueAt==DateTime.MinValue,"standby skips history");
            packet["arrival"]=t.AddSeconds(-1).ToString("o");run.Read(packet);
            var first=run.CueAt;Verify(!run.Active&&run.CueIsQuantum&&first!=DateTime.MinValue,"standby detects fresh arrival");
            run.Read(packet);Verify(first==run.CueAt,"standby deduplicates");
            run.ContractNavigating=true;packet["arrival"]=t.ToString("o");run.Read(packet);
            Verify(first==run.CueAt,"contract guidance owns its speech");
            packet["arrival"]=null;packet["offset"]=null;run.ContractNavigating=false;
            var ms=(long)(DateTime.UtcNow-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds-1000;
            var station=new Dictionary<string,object>{{"id","port-tressler"},{"name","Port Tressler"},{"ko","포트 트레슬러"},{"km",7.04},{"at",ms}};
            packet["station"]=station;run.Read(packet);station["km"]=7.0;station["at"]=ms+100;run.Read(packet);
            Verify(!run.Active&&calls==2,"Port Tressler without route or jump");
            station["km"]=4.91;station["at"]=ms+200;run.Read(packet);Verify(calls==2,"duplicate ambient call");
            station["id"]="ruin";station["name"]="Ruin Station";station["km"]=4.8;station["at"]=ms+300;run.Read(packet);
            station["km"]=4.74;station["at"]=ms+400;run.Read(packet);station["km"]=4.68;station["at"]=ms+500;run.Read(packet);
            Verify(calls==3,"Ruin on already-in-range moving approach");
            var ship=new System.Collections.Generic.Dictionary<string,object>{{"system","pyro"},{"at",ms},{"trail",new System.Collections.ArrayList{new System.Collections.ArrayList{12.0,15.0,8.0},new System.Collections.ArrayList{16.0,18.0,8.0}}}};
            packet["ship"]=ship;run.Read(packet);
            Verify(!run.Active&&run.ShipFresh&&run.ShipTrail.Length==2&&run.ShipSystem=="pyro","standby live ship trail");
            run.SelectDestination("Port Tressler");run.Read(packet);
            Verify(run.ShipTrail[1][0]==16&&run.ShipSystem=="pyro","route selection cannot relocate ship");
            ship["at"]=ms-10000;run.Read(packet);Verify(!run.ShipFresh&&run.ShipTrail.Length==2,"timestamp ages independently");
            run.Start(true);packet["atcFlight"]="new";run.Read(packet);Verify(calls==3,"rehearsal cannot send");
        }
    }
    internal static int CheckFreeMap(string result){
        try{
            CheckLandingAndStandby();
            var prefs=Path.Combine(Path.GetTempPath(),"stam-mic-check-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(prefs);
            try{
                using(var fresh=new CompanionOverlay(s=>{},false,prefs)){
                    Verify(fresh.OpenMicPreferred,"new installations default to open mic");
                    fresh.SelectMicrophone(false);
                }
                using(var restored=new CompanionOverlay(s=>{},false,prefs)){
                    restored.RestoreMicrophone();
                    Verify(!restored.OpenMicPreferred&&!restored.VoiceEnabled,"push to talk persists without starting the microphone");
                }
            }finally{File.Delete(Path.Combine(prefs,"overlay.json"));Directory.Delete(prefs);}
            string testedChord;
            using(var b=new BridgeWindow(false)){
                var handle=b.Handle;
                b.TryMapChord();
                b.OpenFreeMap();Pump(150);
                var f=b.largeChart;
                var sequence=new HudSequence();
                var t=DateTime.UtcNow;
                Verify(sequence.Observe(HudView.Coordinates,t,true)==HudStep.None,"already enabled");
                Verify(sequence.Observe(HudView.EmptyConsole,t,true)==HudStep.None,"player owns open console");
                for(int i=0;i<2;i++)Verify(sequence.Observe(HudView.Gameplay,t.AddSeconds(i),true)==HudStep.None,"wait for repeated HUD evidence");
                Verify(sequence.Observe(HudView.Gameplay,t.AddSeconds(2),true)==HudStep.Open,"open with no shortcut");
                Verify(sequence.Observe(HudView.EmptyConsole,t.AddSeconds(3),true)==HudStep.Type,"confirmed empty console");
                Verify(sequence.NeedsScreenCheck(true),"fresh OCR still allows closing our console");
                Verify(sequence.Observe(HudView.EmptyConsole,t.AddSeconds(4.1),true)==HudStep.Close,"close own console");
                Verify(sequence.Observe(HudView.Gameplay,t.AddSeconds(5),true)==HudStep.None,"no repeat when unconfirmed");
                sequence.Reset();
                for(int i=0;i<3;i++)sequence.Observe(HudView.Gameplay,t.AddSeconds(i),true);
                Verify(sequence.Observe(HudView.BusyConsole,t.AddSeconds(3),true)==HudStep.None&&sequence.Observe(HudView.EmptyConsole,t.AddSeconds(4),true)==HudStep.None,"user typing cancels");
                string hudTest="automatic console open, exact empty-prompt gate, close, cancel, no repeat";
                using(var fieldTest=new Form())
                using(var input=new TextBox()){
                    fieldTest.Controls.Add(input);fieldTest.Show();fieldTest.Activate();input.Focus();
                    NavKeys.SetForegroundWindow(fieldTest.Handle);Pump(100);
                    if(NavKeys.GetForegroundWindow()==fieldTest.Handle){
                        bool enter=false;input.KeyDown+=(sender,e)=>{if(e.KeyCode==Keys.Enter){enter=true;e.SuppressKeyPress=true;}};
                        Verify(GameKeyboard.SendConsoleText(fieldTest.Handle,"r_DisplayInfo 3"),"console scan codes sent");Pump(150);
                        Verify(input.Text=="r_DisplayInfo 3"&&enter,"console text and Enter received");
                        hudTest+=", exact command plus Enter received by Windows textbox";
                    }else hudTest+=", foreground textbox unavailable";
                }
                testedChord=hudTest;
                var field=BindingFlags.Instance|BindingFlags.NonPublic;
                var search=(TextBox)typeof(FreeFlightWindow).GetField("search",field).GetValue(f);
                var btn=(Button)typeof(FreeFlightWindow).GetField("start",field).GetValue(f);
                search.Text="no such station";Verify(!btn.Enabled,"unmatched search");
                search.Text="포트 트레슬러";Verify(btn.Enabled&&b.freeRun.Tressler,"Korean destination search");
                b.freeRun.Mixed=true;f.RefreshRun();Verify(b.freeRun.Destination=="Port Tressler"&&b.freeRun.T("다음 행동","Next action")=="다음 행동","mixed locale");
                b.freeRun.English=true;b.freeRun.Mixed=false;f.RefreshRun();Verify(b.freeRun.Destination=="Port Tressler"&&b.freeRun.T("다음 행동","Next action")=="Next action","English locale");
                b.freeRun.English=false;f.RefreshRun();
                long fixMs=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                b.Receive("{\"type\":\"free-flight\",\"watching\":true,\"session\":\"cross\",\"at\":"+fixMs+",\"offset\":[3,4,12],\"arrival\":null}");
                Verify(b.freeRun.Offset==null,"Gaslight coordinates rejected for Port Tressler");
                b.Receive("{\"type\":\"free-flight\",\"watching\":true,\"session\":\"cross\",\"at\":null,\"offset\":null,\"arrival\":null,\"station\":{\"id\":\""+FreeFlightRun.TresslerId+"\",\"name\":\"Port Tressler\",\"ko\":\"포트 트레슬러\",\"km\":8.4,\"offset\":[0,8.4,0],\"at\":"+fixMs+"}}");
                Verify(b.freeRun.Fresh&&Math.Abs(b.freeRun.Range-8.4)<.0001,"Port Tressler station-only packet");
                search.Text="Gaslight";Verify(btn.Enabled,"English search");b.freeRun.Muted=true;btn.PerformClick();
                Verify(b.freeRun.Active&&!b.freeRun.Rehearsal&&b.freeRun.Offset==null,"contract-free start");
                var now=DateTime.UtcNow;
                var ms=(long)(now-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;
                b.Receive("{\"type\":\"free-flight\",\"watching\":true,\"session\":\"qa\",\"at\":"+ms+",\"offset\":[3,4,12],\"arrival\":null}");
                Verify(b.freeRun.Fresh && b.freeRun.Range==13,"3D distance");
                b.Receive("{\"type\":\"free-flight\",\"watching\":false,\"session\":\"qa\",\"at\":null,\"offset\":null,\"arrival\":null}");
                Verify(!b.freeRun.Fresh&&b.freeRun.Range==13,"stale fix");
                f.Chart.ChangeView();Verify(f.Chart.Overview&&b.freeRun.Active,"atlas keeps route");
                Verify(b.mapRegistered,"global hotkey registration");testedChord+="; map "+b.MapChord;f.Activate();NavKeys.SetForegroundWindow(f.Handle);Pump(150);
                bool realInput=NavKeys.GetForegroundWindow()==f.Handle;
                if(realInput){var mod=b.mapMods==3?Keys.Menu:Keys.ShiftKey;
                ReviewKey(Keys.ControlKey,true);ReviewKey(mod,true);ReviewKey(b.mapKey,true);ReviewKey(b.mapKey,false);ReviewKey(mod,false);ReviewKey(Keys.ControlKey,false);}else{testedChord+=" (registered; WM_HOTKEY replay)";PostMessage(handle,0x0312,new IntPtr(MapKey),IntPtr.Zero);}
                Pump(250);
                Verify(b.cockpitChart!=null&&b.cockpitChart.Visible,"global open");
                b.cockpitChart.Activate();NavKeys.SetForegroundWindow(b.cockpitChart.Handle);Pump(100);
                if(NavKeys.GetForegroundWindow()==b.cockpitChart.Handle){ReviewKey(Keys.Escape,true);ReviewKey(Keys.Escape,false);}else{testedChord+=" (Esc message replay)";PostMessage(b.cockpitChart.Handle,0x100,new IntPtr((int)Keys.Escape),IntPtr.Zero);}
                Pump(150);Verify(!b.cockpitChart.Visible,"Escape dismissed");
                btn.PerformClick();Verify(!b.freeRun.Active,"stop flight");
            }
            File.WriteAllText(result,"PASS open mic default, saved push to talk, standby arrival, deduplication, ATC crossing, focus defer, stale positions, replay isolation, search, flight start, 3D distance, stale fix, atlas, global "+testedChord+", Esc, stop.");return 0;
        }catch(Exception e){File.WriteAllText(result,e.ToString());return 1;}
    }

}

