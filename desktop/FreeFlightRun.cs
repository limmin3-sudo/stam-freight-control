using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Media;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal sealed partial class FreeFlightRun : IDisposable {
    internal Action OnLiftoff, BeforeFlightVoice;
    internal Action<string,string> CockpitPlayback;
    internal Action<bool,DateTime> PositionPainted;
    internal Action<bool> SaveVoiceMuted;
    internal Action<bool> SaveAllCues;
    internal bool AllFlightCues;
    internal string CockpitChannel,CockpitName,CockpitKo;
    internal string GameTarget,GameTargetKo,LegTarget,LegTargetKo;
    CockpitSequence cockpit=new CockpitSequence();
    long cockpitVisit,lastLeaveAt;
    internal string BoardedChannel {get{return Watching&&!Rehearsal&&cockpit.Boarded?CockpitChannel:null;}}
    sealed class PhaseClip {
        internal string Clip,Target;
        internal int Seconds;
        internal PhaseClip(string clip,string target=null,int seconds=0){Clip=clip;Target=target;Seconds=seconds;}
    }
    readonly Queue<PhaseClip> phaseClips=new Queue<PhaseClip>();
    readonly Queue<string> detailClips=new Queue<string>();
    bool detailEnglish;
    DateTime nextClip;
    internal string Contact(DateTime now){return cockpit.Contact(now);}
    internal void ObserveCockpit(string view,DateTime now){
        cockpit.Observe(CockpitChannel,view,now,QueueCockpitCue);
    }
    void QueueCockpitCue(string cue){
            if(cue=="liftoff"&&Watching&&!Rehearsal&&OnLiftoff!=null)OnLiftoff();
            if(cue=="liftoff"&&Active&&!ContractNavigating&&!Ruin&&manualStops==null)cue=Tressler?"depart-tressler":"depart-gaslight";
            if(!Muted&&(AllFlightCues||cue!="liftoff"&&cue!="landed"))phaseClips.Enqueue(new PhaseClip(cue,CockpitName));
    }
    internal bool Active, Rehearsal, Muted, English, Mixed, Watching, CueIsQuantum;
    internal DateTime LastFix, CueAt;
    internal double[] Offset;
    internal string Session;
    internal double[][] ShipTrail=new double[0][];
    internal string ShipSystem,ShipFrame;
    internal object ChartMission;
    internal DateTime ShipAt,ManualAt;
    internal double[] ManualCoordinates;
    internal string ManualSystem,ClipboardStatus;
    internal static double[] ParseLocation(string text){
        if(String.IsNullOrWhiteSpace(text)||text.Length>256)return null;
        const string number=@"([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)";
        var match=System.Text.RegularExpressions.Regex.Match(text.Trim(),@"^(?:Coordinates:\s*)?x:\s*"+number+@"\s+y:\s*"+number+@"\s+z:\s*"+number+"$",System.Text.RegularExpressions.RegexOptions.IgnoreCase|System.Text.RegularExpressions.RegexOptions.CultureInvariant);
        if(!match.Success)return null;
        var point=new double[3];
        for(int i=0;i<3;i++)if(!Double.TryParse(match.Groups[i+1].Value,System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out point[i])||Math.Abs(point[i])>=1e15)return null;
        return point;
    }
    internal void UseClipboard(string system){
        double[] xyz=null;
        try{xyz=ParseLocation(Clipboard.GetText());}catch(ExternalException){}
        if(xyz==null){ClipboardStatus=T("게임 채팅에서 /showlocation을 입력한 뒤 다시 시도하세요.","Enter /showlocation in game chat and try again.");return;}
        if(system!="pyro"&&system!="stanton"&&system!="nyx")return;
        ManualAt=DateTime.UtcNow;ManualCoordinates=xyz;ManualSystem=system;
        ClipboardStatus=T("수동 위치를 지도에 표시했습니다.","Manual position added to the chart.");
    }
    internal bool ShipTracking;
    internal bool ShipFresh {get{return ShipTracking&&(DateTime.UtcNow-ShipAt).TotalSeconds>=0&&(DateTime.UtcNow-ShipAt).TotalSeconds<=4;}}
    void ReadShip(Dictionary<string,object> packet){
        object value;
        var ship=packet.TryGetValue("ship",out value)?value as Dictionary<string,object>:null;
        ShipTracking=Watching&&ship!=null;
        if(ship==null){ShipTrail=new double[0][];return;}
        var rows=ship["trail"] as System.Collections.ArrayList;
        if(rows==null||rows.Count>120){ShipTrail=new double[0][];return;}
        var points=new List<double[]>();
        foreach(var row in rows){
            var a=row as System.Collections.ArrayList;
            if(a==null||a.Count!=3)return;
            points.Add(new[]{Convert.ToDouble(a[0]),Convert.ToDouble(a[1]),Convert.ToDouble(a[2])});
        }
        object frame;ShipFrame=ship.TryGetValue("frame",out frame)?Convert.ToString(frame):null;
        ShipTrail=points.ToArray();ShipSystem=Convert.ToString(ship["system"]);
        ShipAt=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(Convert.ToInt64(ship["at"]));
    }
    string arrival;
    long motionAt,passageAt,jumpAt;
    DateTime lastAutomaticCall;
    DateTime lastEnd;
    internal bool CueIsStart;
    bool heardBaseline;
    internal bool ContractNavigating;
    internal string MissionDestination,MissionTask;
    internal readonly LandingApproach Landing=new LandingApproach();
    internal string AtcStation,AtcEnglish,AtcDirection;
    internal DateTime AtcReceiptAt;
    internal Action<string> ReceiptObserved;
    string routeSelection,routeVia,routeFinal;
    bool passedVia;
    DateTime gaslightAt;
    bool AtGaslight {get{return gaslightAt!=DateTime.MinValue&&(DateTime.UtcNow-gaslightAt).TotalSeconds<=4;}}
    bool automaticPlan,skipAutoRoute;
    void ObserveRouteSelection(Dictionary<string,object> packet,DateTime now){
        object value;
        var route=packet.TryGetValue("calculatedApproach",out value)?value as Dictionary<string,object>:null;
        string selected=route==null?null:Convert.ToString(route["selectedAt"]);
        if(selected!=routeSelection){
            routeSelection=selected;passedVia=false;
            routeVia=route==null?null:Convert.ToString(route["via"]);
            routeFinal=route==null?null:Convert.ToString(route["final"]);
        }
        var st=packet.TryGetValue("station",out value)?value as Dictionary<string,object>:null;
        if(st!=null&&Convert.ToString(st["name"])=="Gaslight"&&Convert.ToDouble(st["km"])<=25)
            gaslightAt=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(st["at"]));
        if(!String.IsNullOrEmpty(GameTarget)&&GameTarget!="Ruin Station"&&GameTarget!="Terminus"){
            skipAutoRoute=false;
            if(automaticPlan){Stop();skipAutoRoute=false;}
        }
        if(!ContractNavigating&&!Active&&!skipAutoRoute&&AtGaslight&&GameTarget=="Ruin Station"){
            SelectDestination("Ruin Station");Start(false);automaticPlan=true;
        }
    }
    internal Action<bool> SaveAutoLanding;
    internal Func<LandingResult> SendLanding=()=>LandingResult.Waiting;
    internal void Disconnect(){Legs.ResetSignals();ShipTracking=false;Watching=false;heardBaseline=false;BreakStationTrack();ContractNavigating=false;pendingApproach=false;}
    internal void AutoLanding(bool enabled){if(Landing.Enabled==enabled)return;Landing.Enabled=enabled;Landing.BreakTrack();if(SaveAutoLanding!=null)SaveAutoLanding(enabled);}
    bool near, pendingApproach;
    readonly Dictionary<string,InboundThreshold> stationNotices=new Dictionary<string,InboundThreshold>(StringComparer.OrdinalIgnoreCase);
    internal string ApproachName;
    internal Action<string,string,double> StationEvent;
    string lastAtcAttempt,lastStationBand;
    InboundThreshold NoticeFor(string id){
        InboundThreshold threshold;
        if(!stationNotices.TryGetValue(id,out threshold))stationNotices[id]=threshold=new InboundThreshold(LandingApproach.NoticeKm);
        return threshold;
    }
    void BreakStationTrack(){
        Landing.BreakTrack();
        foreach(var threshold in stationNotices.Values)threshold.BreakTrack();
    }
    void ObserveNotice(string id,string name,DateTime at,double km){
        var threshold=NoticeFor(id);
        if(threshold.Observe(id,at,km))AnnounceApproach(id,name,km);
    }
    internal void MissionApproach(string id,string name,bool physicalStation){
        if(Rehearsal||!ContractNavigating||String.IsNullOrEmpty(id))return;
        string key=id.Substring(id.LastIndexOf(':')+1);
        if(!physicalStation)stationNotices.Remove(key);
        AnnounceApproach(key,name,Double.NaN);
    }
    void AnnounceApproach(string id,string name,double km){
        var threshold=NoticeFor(id);
        if(threshold.Handled)return;
        threshold.MarkHandled(id);
        if(!Double.IsNaN(km))cockpit.Inbound(DateTime.UtcNow);
        ApproachName=name;LegNotice=LegNoticeEn=null;
        CueAt=DateTime.UtcNow;CueIsQuantum=CueIsStart=false;
        if(StationEvent!=null)StationEvent("approach",id,km);
        QueueFlightNotice("approach-20",AtcEnglish??name);
    }
    void QueueFlightNotice(string clip,string target=null){
        if(Muted)return;
        if(!playingChatter&&(nextClip>DateTime.UtcNow||phaseClips.Count>0))phaseClips.Enqueue(new PhaseClip(clip,target));
        else Play(clip,target);
    }
    DateTime started, rehearsalStart;
    readonly SoundPlayer voice = new SoundPlayer();
    internal string T(string k,string e){return English?e:k;}
    internal const string TresslerId="233238ee-adeb-4405-8045-49fa07370f37";
    internal bool Tressler {get;private set;}
    internal bool Ruin {get;private set;}
    internal readonly QuantumItinerary Legs=new QuantumItinerary();
    internal PassageJournal Journal=new PassageJournal(null);
    internal string LegNotice,LegNoticeEn;
    internal string LastSpokenAnswer;
    internal DateTime ShowAnswerUntil;
    long lastOrbitalJump;
    string mapTarget,selectionStamp;
    DateTime mapReadAt;
    int mapSeconds,flightSeconds;
    internal void ReadMapLeg(Dictionary<string,object> data){
        if(Rehearsal||!Watching||Session!=Convert.ToString(data["session"])||CockpitChannel!=Convert.ToString(data["ship"])||
            selectionStamp!=Convert.ToString(data["selection"]))return;
        var place=NavigationPlaces.Find(Convert.ToString(data["name"]),ShipSystem);
        if(place==null)return;
        var at=DateTimeOffset.FromUnixTimeMilliseconds(Convert.ToInt64(data["at"])).UtcDateTime;
        double age=(DateTime.UtcNow-at).TotalSeconds;
        int seconds=Convert.ToInt32(data["seconds"]);
        if(at<=mapReadAt||age<0||age>5||seconds<=0||seconds>=86400)return;
        mapTarget=place.name;mapReadAt=at;mapSeconds=seconds;
        if(Legs.InLeg&&String.Equals(Place(Legs.To,true),mapTarget,StringComparison.OrdinalIgnoreCase)){
            bool first=flightSeconds<=0;
            flightSeconds=seconds+(int)Math.Max(0,(at-Legs.Departed).TotalSeconds);
            if(first&&!Muted&&!IsOrbitalMarker(mapTarget))
                phaseClips.Enqueue(new PhaseClip("eta-intro",null,seconds));
        }
    }
    internal int RemainingSeconds {get{
        if(Rehearsal||!Legs.InLeg)return 0;
        int typical=flightSeconds>0?flightSeconds:Journal.Estimate(CockpitName,Legs.From,Legs.To);
        return Math.Max(0,typical-(int)(DateTime.UtcNow-Legs.Departed).TotalSeconds);
    }}
    internal string Place(string place,bool en){
        var p=NavigationPlaces.Find(place,ShipSystem);
        if(p!=null)place=p.name;
        if(place=="Terminus")return en?place:"터미너스";
        if(place=="Ruin Station")return en?place:"루인 스테이션";
        if(place=="Gaslight")return en?place:"가스라이트";
        return !en&&p!=null?p.Ko:place;
    }
    internal Action<string,string> ReviewCue;
    internal Action<string> ReviewPlayback;
    void LegSignal(string kind,DateTime now){
        if(kind==null)return;
        bool start=kind=="start",arrived=kind=="arrive";
        LegTarget=Place(Legs.To,true);LegTargetKo=Place(LegTarget,false);
        string ko=LegTargetKo,en=LegTarget;
        LegNotice=start?(ko==null?"퀀텀 이동을 시작합니다.":(ko=="터미너스"?ko+"로":ko=="루인 스테이션"?ko+"으로":"목적지 "+ko+" 방향으로")+" 퀀텀 이동을 시작합니다."):
            arrived?(ko==null?"퀀텀 이동을 마쳤습니다.":ko+"에 도착했습니다."):"퀀텀 이동이 끝났습니다. 도착은 확인되지 않았습니다.";
        LegNoticeEn=start?(en==null?"Starting quantum travel.":"Starting quantum travel to "+en+"."):
            arrived?(en==null?"Quantum travel complete.":"Arrived at "+en+"."):"Quantum travel ended. Arrival unconfirmed.";
        if(arrived&&routeVia!=null&&en==routeVia)passedVia=true;
        string nextStop=arrived&&en==routeVia&&routeFinal!=null?routeFinal:Legs.Current;
        if(arrived&&nextStop!=null){LegNotice+=" 다음 목적지는 "+Place(nextStop,false)+"입니다.";LegNoticeEn+=" Next stop, "+Place(nextStop,true)+".";}
        CueAt=now;CueIsQuantum=true;CueIsStart=start;
        if(!Rehearsal)Journal.Add(kind,CockpitName,Legs.From,Legs.To,start?Legs.Departed:Legs.Ended,start?0:(Legs.Ended-Legs.Departed).TotalSeconds);
        if(ReviewCue!=null)ReviewCue(kind,en);
        if(start){
            bool recent=now>=mapReadAt&&(now-mapReadAt).TotalSeconds<=90;
            flightSeconds=recent&&en!=null&&en==mapTarget?mapSeconds:0;
            if(flightSeconds>0){
                var time=TimeSpan.FromSeconds(flightSeconds);
                LegNotice+=" 예상 소요 시간은 "+(int)time.TotalMinutes+"분 "+time.Seconds+"초입니다.";
                LegNoticeEn+=" Estimated travel time: "+(int)time.TotalMinutes+" min "+time.Seconds+" sec.";
            }
        }
        if(arrived){mapTarget=null;flightSeconds=0;}
        if(start||arrived){
            bool ruinTake=en=="Ruin Station"&&(start||Legs.Current==null);
            bool terminusTake=en=="Terminus"&&(start||Place(nextStop,true)=="Ruin Station");
            string clip=ruinTake||terminusTake?(terminusTake?"terminus":"ruin")+(start?"-depart":"-arrive"):start?"quantum-start":English?"quantum-arrival":"quantum";
            if(!IsOrbitalMarker(en)){
                if(!Muted&&!playingChatter&&(nextClip>now||phaseClips.Count>0))phaseClips.Enqueue(new PhaseClip(clip,en,start?flightSeconds:0));
                else Play(clip,en,start?flightSeconds:0);
            }
            if(arrived)lastEnd=Legs.Ended;
        }
        if(arrived)Legs.RememberArrival();
    }
    internal string SystemKey {get{return Tressler?"stanton":"pyro";}}
    internal string Destination {get{return Ruin?Place("Ruin Station",English||Mixed):Tressler?(English||Mixed?"Port Tressler":"포트 트레슬러"):(English||Mixed?"Gaslight":"가스라이트");}}
    internal string Region {get{return Ruin?(English||Mixed?"Pyro / Terminus":"파이로 / 터미너스"):Tressler?(English||Mixed?"Stanton / microTech":"스탠턴 / 마이크로테크"):(English||Mixed?"Pyro / P5–L2":"파이로 / P5–L2");}}
    internal bool SelectDestination(string query){
        if(Active)return true;
        if(String.IsNullOrWhiteSpace(query))return false;
        manualStops=null;
        string key=query.Trim().Replace(" ","");
        bool ruin=key=="루인스테이션"||key=="루인"||key.Equals("RuinStation",StringComparison.OrdinalIgnoreCase);
        bool port=key.Length>0&&("포트트레슬러".Contains(key)||"PortTressler".IndexOf(key,StringComparison.OrdinalIgnoreCase)>=0);
        if(!ruin&&!port&&!("가스라이트".Contains(key)||"Gaslight".IndexOf(key,StringComparison.OrdinalIgnoreCase)>=0))return SelectStops(new[]{query});
        if(port!=Tressler||ruin!=Ruin){Ruin=ruin;Tressler=port;Offset=null;LastFix=DateTime.MinValue;near=false;pendingApproach=false;CueAt=DateTime.MinValue;}
        return true;
    }
    internal bool Fresh {get{return Watching && Offset!=null && LastFix<=DateTime.UtcNow && (DateTime.UtcNow-LastFix).TotalSeconds<=4;}}
    internal double Range {get{return Offset==null?double.NaN:Math.Sqrt(Offset[0]*Offset[0]+Offset[1]*Offset[1]+Offset[2]*Offset[2]);}}
    internal void Start(bool demo){
        if(manualStops!=null)Legs.Configure(manualStops,null);
        else if(Ruin&&(demo||AtGaslight))Legs.Configure(true);
        else Legs.Configure(new[]{Ruin?"Ruin Station":Tressler?"Port Tressler":"Gaslight"},null);LegNotice=LegNoticeEn=null;demoStep=0;
        phaseClips.Clear();detailClips.Clear();nextClip=DateTime.MinValue;if(demo||Rehearsal)Landing.BreakTrack();voice.Stop();Rehearsal=demo; Active=true;near=false;pendingApproach=false;started=DateTime.UtcNow;CueAt=DateTime.MinValue;
        if(demo){rehearsalStart=started;Tick();}
        if(!Ruin&&manualStops==null)Play(Tressler?"start-any":"start");
    }
    internal void Stop(){
        if(Ruin&&!Rehearsal)skipAutoRoute=true;automaticPlan=false;phaseClips.Clear();detailClips.Clear();pendingApproach=false;if(Rehearsal)Landing.BreakTrack();voice.Stop();Active=false;CueAt=DateTime.MinValue;near=false;pendingApproach=false;
        if(Rehearsal){Offset=null;LastFix=DateTime.MinValue;Watching=false;}
        Rehearsal=false;Legs.Configure(false);LegNotice=LegNoticeEn=null;
    }
    internal bool ChatterEnabled=true;
    internal Action<bool> SaveChatter;
    internal string ChatterText;
    internal DateTime ChatterAt;
    bool playingChatter;
    static readonly Dictionary<string,NavigationLine[]> lines=new Dictionary<string,NavigationLine[]>();
    internal static NavigationLine[] Lines(string language){
        NavigationLine[] known;if(lines.TryGetValue(language,out known))return known;
        var file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","navigation-chatter-"+language+".json");
        try{return lines[language]=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<NavigationLine[]>(File.ReadAllText(file));}
        catch(IOException){return new NavigationLine[0];}catch(ArgumentException){return new NavigationLine[0];}
    }
    readonly Dictionary<string,Queue<NavigationLine>> remainingLines=new Dictionary<string,Queue<NavigationLine>>();
    readonly Random random=new Random();
    internal sealed class NavigationLine {public string[] enPrompts{get;set;} public string[] koPrompts{get;set;} public string kind{get;set;} public string id{get;set;} public string text{get;set;}}
    internal void SetChatter(bool enabled){
        ChatterEnabled=enabled;
        if(!enabled){ChatterText=null;if(playingChatter){CancelSequence();voice.Stop();nextClip=DateTime.MinValue;}playingChatter=false;}
        if(SaveChatter!=null)SaveChatter(enabled);
    }
    internal string Chatter(string kind){
        if(!ChatterEnabled)return T("잡담이 꺼져 있습니다.","Chatter is off.");
        Queue<NavigationLine> queue;
        if(!remainingLines.TryGetValue(kind+(English?"-en":"-ko"),out queue)||queue.Count==0){
            var pool=kind=="dad"?(NavigationLine[])Lines(English?"en":"ko").Clone():new NavigationLine[0];
            for(int i=pool.Length-1;i>0;i--){int j=random.Next(i+1);var swap=pool[i];pool[i]=pool[j];pool[j]=swap;}
            if(pool.Length==0)return "";
            remainingLines[kind+(English?"-en":"-ko")]=queue=new Queue<NavigationLine>(pool);
        }
        var line=queue.Dequeue();ChatterText=line.text;ChatterAt=DateTime.UtcNow;
        if(phaseClips.Count==0&&detailClips.Count==0&&ChatterAt>=nextClip){if(!Muted){var id="chatter/"+line.id;var dir=VoiceDirectory();PlaySequence(dir,new[]{File.Exists(Path.Combine(dir,id+".wav"))?id:NumericVoice.TextSlot(line.text)});playingChatter=true;}}
        return ChatterText;
    }
    int demoStep;
    internal void Tick(){
        if(Muted||(!Rehearsal&&!Watching)){phaseClips.Clear();detailClips.Clear();if(Muted)CancelSequence();}
        if(detailEnglish!=English)detailClips.Clear();
        if(DateTime.UtcNow>=nextClip){
            if(phaseClips.Count>0){var cue=phaseClips.Dequeue();Play(cue.Clip,cue.Target,cue.Seconds);}
            else if(detailClips.Count>0)Play(detailClips.Dequeue());
        }
        if(pendingApproach&&DateTime.UtcNow>=nextClip&&phaseClips.Count==0&&(DateTime.UtcNow-CueAt).TotalSeconds>=3.0){pendingApproach=false;Cue(false);}
        if(!Rehearsal)return;
        double t=(DateTime.UtcNow-rehearsalStart).TotalSeconds;
        double km=Math.Max(.53,24-t*.64);
        if(Legs.Planned){
            if(!Legs.Complete&&t>=2+demoStep*4.5){
                bool start=demoStep%2==0;var now=DateTime.UtcNow;
                LegSignal(Legs.ObserveLeg(start?"start":"end",now,DateTime.MinValue,now,Legs.Current,!start,false),now);
                demoStep++;
            }
            return;
        }
        Offset=new[]{-km*.72,-km*.68,km*.139}; Watching=true;LastFix=DateTime.UtcNow;
        if(t>=3&&CueAt==DateTime.MinValue)Cue(true);
        if(km<=LandingApproach.NoticeKm&&!near){near=true;Cue(false);}
    }
    internal void Read(Dictionary<string,object> data){
        if(Rehearsal)return;
        string session=Convert.ToString(data["session"]);
        object channel;
        object label;
        string priorShip=CockpitName,priorChannel=CockpitChannel;
        CockpitName=data.TryGetValue("cockpitName",out label)?Convert.ToString(label):null;
        CockpitKo=data.TryGetValue("cockpitKo",out label)?Convert.ToString(label):null;
        GameTarget=data.TryGetValue("selectedTarget",out label)?Convert.ToString(label):null;
        GameTargetKo=data.TryGetValue("selectedTargetKo",out label)?Convert.ToString(label):null;
        string nextChannel=data.TryGetValue("cockpitChannel",out channel)?Convert.ToString(channel):null;
        object joined;
        long visit=data.TryGetValue("cockpitJoinedAt",out joined)&&joined!=null?Convert.ToInt64(joined):0;
        bool sameSession=Session==session&&!String.IsNullOrEmpty(session);
        if(!sameSession){lastLeaveAt=0;AtcReceiptAt=DateTime.MinValue;AtcDirection=null;phaseClips.Clear();}
        object selectionValue;
        string stampText=data.TryGetValue("selectionAt",out selectionValue)?Convert.ToString(selectionValue):"";
        if(!sameSession||CockpitChannel!=nextChannel||visit!=cockpitVisit||selectionStamp!=stampText){mapTarget=null;mapReadAt=DateTime.MinValue;flightSeconds=0;}
        selectionStamp=stampText;
        if(!sameSession||CockpitChannel!=nextChannel||visit!=cockpitVisit){
            lastOrbitalJump=0;cockpitVisit=visit;cockpit=new CockpitSequence();detailClips.Clear();CockpitChannel=nextChannel;
        }
        if(session!=Session){routeSelection=routeVia=routeFinal=null;passedVia=false;gaslightAt=DateTime.MinValue;skipAutoRoute=false;Legs.ResetSignals();heardBaseline=false;Landing.BreakTrack();stationNotices.Clear();ApproachName=lastAtcAttempt=null;Session=session;LegTarget=LegTargetKo=null;Offset=null;near=false;arrival=null;motionAt=passageAt=jumpAt=0;lastAutomaticCall=DateTime.MinValue;lastEnd=DateTime.MinValue;}
        Watching=Convert.ToBoolean(data["watching"]);
        object left;
        var leave=data.TryGetValue("cockpitLeave",out left)?left as Dictionary<string,object>:null;
        if(Watching&&leave!=null){
            long leftAt=Convert.ToInt64(leave["at"]),age=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-leftAt;
            if(leftAt>lastLeaveAt&&age>=0&&age<=12000&&sameSession&&priorChannel!=null&&
                priorChannel==Convert.ToString(leave["channel"])&&!Muted)
                phaseClips.Enqueue(new PhaseClip("farewell",priorShip));
            lastLeaveAt=Math.Max(lastLeaveAt,leftAt);
        }
        if(Watching&&visit>0){
            long age=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-visit;
            if(age>=0&&age<=12000)cockpit.Welcome(CockpitChannel,QueueCockpitCue);
        }
        object receiptValue;
        var receipt=data.TryGetValue("atcReceipt",out receiptValue)?receiptValue as Dictionary<string,object>:null;
        if(Watching&&receipt!=null){
            long receiptStamp=Convert.ToInt64(receipt["at"]);
            long age=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-receiptStamp;
            if(age>=0&&age<=8000){
                var time=DateTimeOffset.FromUnixTimeMilliseconds(receiptStamp).UtcDateTime;
                if(time>AtcReceiptAt){
                    AtcReceiptAt=time;AtcDirection=Convert.ToString(receipt["direction"]);
                    if(AtcDirection!="departure"&&AtcDirection!="landing")AtcDirection="unknown";
                    cockpit.Request(AtcDirection,time);
                    if(ReceiptObserved!=null)ReceiptObserved(AtcDirection);
                    if(AtcDirection=="departure"||lastAutomaticCall==DateTime.MinValue||Math.Abs((time-lastAutomaticCall).TotalSeconds)>30)
                        QueueFlightNotice("atc-"+AtcDirection);
                }
            }
        }
        object rawHangar;
        var pose=data.TryGetValue("hangarSample",out rawHangar)?rawHangar as Dictionary<string,object>:null;
        if(Watching&&!Rehearsal&&CockpitChannel!=null&&pose!=null){
            var seat=pose["seat"] as Dictionary<string,object>;
            var seatCoordinates=seat==null?null:seat["xyz"] as System.Collections.ArrayList;
            var atPose=DateTimeOffset.FromUnixTimeMilliseconds(Convert.ToInt64(pose["at"])).UtcDateTime;
            double age=(DateTime.UtcNow-atPose).TotalSeconds;
            if(age>=0&&age<=5&&seatCoordinates!=null&&seatCoordinates.Count==3)
                cockpit.Position(CockpitChannel,Convert.ToString(pose["frame"]),Convert.ToString(seat["id"]),
                    new[]{Convert.ToDouble(seatCoordinates[0]),Convert.ToDouble(seatCoordinates[1]),Convert.ToDouble(seatCoordinates[2])},
                    Convert.ToDouble(pose["z"]),atPose,QueueCockpitCue);
        }
        ReadShip(data);
        object rawJump;
        var systemJump=data.TryGetValue("jump",out rawJump)?rawJump as Dictionary<string,object>:null;
        if(Watching&&!Rehearsal&&systemJump!=null){
            long jumpStamp=Convert.ToInt64(systemJump["at"]);
            long age=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-jumpStamp;
            string system=Convert.ToString(systemJump["to"]);
            if(heardBaseline&&jumpStamp>jumpAt&&age>=0&&age<=8000&&(system=="pyro"||system=="nyx"||system=="stanton")){
                LegNotice=(system=="pyro"?"파이로":system=="nyx"?"닉스":"스탠턴")+" 성계에 도착했습니다.";
                LegNoticeEn="Welcome to the "+Char.ToUpperInvariant(system[0])+system.Substring(1)+" system.";
                CueAt=DateTime.UtcNow;
                Journal.Add("jump",CockpitName,Convert.ToString(systemJump["from"]),system,DateTimeOffset.FromUnixTimeMilliseconds(jumpStamp).UtcDateTime,systemJump.ContainsKey("seconds")?Convert.ToDouble(systemJump["seconds"]):0);
                QueueFlightNotice("jump-"+system);
            }
            jumpAt=Math.Max(jumpStamp,jumpAt);
        }
        object rawPassage;
        var passage=data.TryGetValue("passage",out rawPassage)?rawPassage as Dictionary<string,object>:null;
        if(Watching&&passage!=null){
            long ts=Convert.ToInt64(passage["at"]);
            var utc=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(ts);
            double age=(DateTime.UtcNow-utc).TotalSeconds;
            if(Convert.ToString(passage["kind"])!="jump"&&heardBaseline&&ts>passageAt&&age>=0&&age<=4)Journal.Add(Convert.ToString(passage["kind"]),CockpitName,Convert.ToString(passage["from"]),Convert.ToString(passage["to"]),utc,Convert.ToDouble(passage["seconds"]));
            passageAt=Math.Max(ts,passageAt);
        }
        string next=Convert.ToString(data["arrival"]);
        DateTime at;
        object motionValue;
        var motion=data.TryGetValue("quantumMotion",out motionValue)?motionValue as Dictionary<string,object>:null;
        var now=DateTime.UtcNow;
        if(Watching)ObserveRouteSelection(data,now);
        long stampMs=motion==null?0:Convert.ToInt64(motion["at"]);
        string eventKind=motion!=null&&stampMs>motionAt?Convert.ToString(motion["kind"]):null;
        if(eventKind=="moving")eventKind=Legs.InLeg?null:"start";
        var eventTime=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(stampMs);
        DateTime arrivalTime=DateTime.MinValue;
        if(next!=arrival&&DateTime.TryParse(next,null,System.Globalization.DateTimeStyles.AdjustToUniversal,out at))arrivalTime=at.ToUniversalTime();
        object localEvidence;
        var vicinity=data.TryGetValue("terminusFix",out localEvidence)?localEvidence as Dictionary<string,object>:null;
        var evidenceAt=vicinity==null?DateTime.MinValue:new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(vicinity["at"]));
        bool inVicinity=vicinity!=null&&evidenceAt<=now&&(now-evidenceAt).TotalSeconds<=4&&evidenceAt>=Legs.Departed&&(Legs.Ended==DateTime.MinValue||evidenceAt>=Legs.Ended.AddSeconds(-2));
        bool ruinStation=inVicinity&&Convert.ToDouble(vicinity["stationKm"])<=25;
        // The monitor may have started after the inbound leg. A new jump from
        // the measured Terminus frame is already the onward leg.
        if(!Legs.InLeg&&eventKind=="start"&&routeVia=="Terminus"&&inVicinity&&evidenceAt<=eventTime&&Legs.Current==null)
            passedVia=true;
        if(Watching&&heardBaseline&&(!ContractNavigating||Legs.Planned||eventKind=="start"||Legs.InLeg)){
            object rawOrbit;
            var orbit=data.TryGetValue("orbitalMarker",out rawOrbit)?rawOrbit as Dictionary<string,object>:null;
            string marker=orbit==null?null:Convert.ToString(orbit["name"]);
            DateTime orbitAt=orbit==null?DateTime.MinValue:DateTimeOffset.FromUnixTimeMilliseconds(Convert.ToInt64(orbit["at"])).UtcDateTime;
            string hop=Legs.InLeg?Legs.To:MissionOrGameHop();
            object rawCourse;
            var course=data.TryGetValue("course",out rawCourse)?rawCourse as Dictionary<string,object>:null;
            if(eventKind=="start"&&String.IsNullOrEmpty(hop)&&course!=null&&Convert.ToInt64(course["at"])==stampMs)
                hop=Convert.ToString(course["name"]);
            object localJump;
            long jump=orbit!=null&&orbit.TryGetValue("jumpAt",out localJump)?Convert.ToInt64(localJump):0;
            if(jump>lastOrbitalJump){
                lastOrbitalJump=jump;
                var jumpTime=DateTimeOffset.FromUnixTimeMilliseconds(jump).UtcDateTime;
                if(jumpTime>lastEnd&&jumpTime>=Legs.Departed&&arrivalTime==DateTime.MinValue)arrivalTime=orbitAt;
            }
            // A named physical station also identifies a direct jump with no plotted route.
            object rawStation;
            var reachedStation=data.TryGetValue("station",out rawStation)?rawStation as Dictionary<string,object>:null;
            if(marker==null&&reachedStation!=null&&Convert.ToDouble(reachedStation["km"])<=25){
                string name=Convert.ToString(reachedStation["name"]);
                var stationAt=DateTimeOffset.FromUnixTimeMilliseconds(Convert.ToInt64(reachedStation["at"])).UtcDateTime;
                if(!String.IsNullOrEmpty(name)&&stationAt>=Legs.Departed&&
                   (!Legs.InLeg||String.IsNullOrEmpty(hop)||!String.Equals(Place(hop,true),name,StringComparison.OrdinalIgnoreCase))){
                    marker=name;orbitAt=stationAt;
                }
            }
            string labelEn=Place(hop,true);
            bool nearHop=NearbyHop(hop,now,data)||(labelEn=="Terminus"&&inVicinity&&!ruinStation)||(labelEn=="Ruin Station"&&ruinStation);
            object fixTarget;string arrivalTarget=data.TryGetValue("arrivalTarget",out fixTarget)?Convert.ToString(fixTarget):null;
            bool match=String.Equals(arrivalTarget,labelEn,StringComparison.OrdinalIgnoreCase)&&!String.IsNullOrEmpty(labelEn);
            if(marker==null&&!Legs.InLeg&&!Legs.Planned&&arrivalTime!=DateTime.MinValue&&!String.IsNullOrEmpty(arrivalTarget)&&
               (routeVia==null||passedVia)){
                marker=arrivalTarget;orbitAt=arrivalTime;
            }
            var signal=Legs.ObserveLeg(eventKind,eventTime,arrivalTime,now,hop,nearHop,match||(!Legs.Planned&&String.IsNullOrEmpty(hop)&&String.IsNullOrEmpty(arrivalTarget)),marker,orbitAt);
            if(signal==null&&!ContractNavigating&&!Legs.Planned&&!Legs.InLeg&&arrivalTime!=DateTime.MinValue&&(now-arrivalTime).TotalSeconds>=0&&(now-arrivalTime).TotalSeconds<=8)
                QuantumEnd(arrivalTime);
            LegSignal(signal,now);
        }
        motionAt=Math.Max(motionAt,stampMs);
        heardBaseline=Watching;
        arrival=next;
        ReadStation(data,session);
        if(manualStops!=null&&Active||ContractNavigating){Offset=null;LastFix=DateTime.MinValue;return;}
        var xyz=data["offset"] as System.Collections.ArrayList;
        object stamp=data["at"];
        object offsetsValue,destinationOffset;
        var offsets=data.TryGetValue("offsets",out offsetsValue)?offsetsValue as Dictionary<string,object>:null;
        var global=offsets!=null&&offsets.TryGetValue(Ruin?"Ruin Station":Tressler?"Port Tressler":"Gaslight",out destinationOffset)?destinationOffset as System.Collections.ArrayList:null;
        if(Ruin)xyz=null;
        if(global!=null&&(Ruin||Tressler||xyz==null))xyz=global;
        else if(Tressler){
            object value;
            var st=data.TryGetValue("station",out value)?value as Dictionary<string,object>:null;
            if(st==null||Convert.ToString(st["id"])!=TresslerId||!st.TryGetValue("offset",out value)){
                if(stamp!=null||st!=null)LastFix=DateTime.MinValue;
                return;
            }
            xyz=value as System.Collections.ArrayList;stamp=st["at"];
        }
        if(xyz==null){if(data["at"]!=null){LastFix=DateTime.MinValue;if(data.ContainsKey("otherFrame")&&Convert.ToBoolean(data["otherFrame"])){Offset=null;LastFix=DateTime.MinValue;}}return;}
        if(xyz.Count!=3||stamp==null)return;
        Offset=new[]{Convert.ToDouble(xyz[0]),Convert.ToDouble(xyz[1]),Convert.ToDouble(xyz[2])};
        LastFix=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(stamp));
        if(Active&&Fresh&&AtcStation==null&&Range<=25&&(!Ruin||Legs.Index>=1)){
            string id=Ruin?"1c585a2e-73c4-4bc5-8922-e0b434b8c8ea":Tressler?TresslerId:"beaadc7f-9f3c-4a2d-8dd6-f56d57de1c60";
            ObserveNotice(id,Destination,LastFix,Range);
        }
    }
    void ReadStation(Dictionary<string,object> data,string session){
        object value;
        var st=data.TryGetValue("station",out value)?value as Dictionary<string,object>:null;
        if(!Watching||String.IsNullOrEmpty(session)){BreakStationTrack();AtcStation=AtcEnglish=null;return;}
        // A solar-only update can precede the frame OCR from the same capture.
        // Missing samples never send input. Observe expires the previous track after eight seconds.
        if(st==null){AtcStation=AtcEnglish=null;return;}
        var seen=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(Convert.ToInt64(st["at"]));
        double age=(DateTime.UtcNow-seen).TotalSeconds;
        if(age<0||age>4){BreakStationTrack();AtcStation=AtcEnglish=null;return;}
        AtcStation=Convert.ToString(st["ko"]);AtcEnglish=Convert.ToString(st["name"]);
        string id=Convert.ToString(st["id"]);
        if(String.IsNullOrEmpty(id))return;
        double km=Convert.ToDouble(st["km"]);
        int band=km>20?3:km>7?2:km>=0.8?1:0;
        string bandKey=id+"/"+band;
        if(bandKey!=lastStationBand&&StationEvent!=null)StationEvent("range",id,km);
        lastStationBand=bandKey;
        ObserveNotice(id,English||Mixed?AtcEnglish:AtcStation,seen,km);
        Landing.Observe(session+"/"+id,seen,km,()=>RequestHangar(id,km));
    }
    LandingResult RequestHangar(string id,double km){
        var result=SendLanding();
        string attempt=id+"/"+result;
        if(StationEvent!=null&&(result!=LandingResult.Waiting||attempt!=lastAtcAttempt))StationEvent("atc-"+result.ToString().ToLowerInvariant(),id,km);
        if(result==LandingResult.Sent){lastAutomaticCall=DateTime.UtcNow;QueueFlightNotice("landing-call-sent");}
        lastAtcAttempt=attempt;
        return result;
    }
    internal LandingResult RetryHangar(){
        if(Rehearsal||String.IsNullOrEmpty(AtcStation))return LandingResult.Waiting;
        return Landing.Retry(DateTime.UtcNow,()=>RequestHangar(AtcEnglish,Double.NaN));
    }
    void QuantumEnd(DateTime moment){
        if(Math.Abs((moment-lastEnd).TotalSeconds)<15)return;
        lastEnd=moment;Cue(true);
    }
    void Cue(bool quantum){if(!quantum&&CueIsQuantum&&((DateTime.UtcNow-CueAt).TotalSeconds<3.0||DateTime.UtcNow<nextClip||phaseClips.Count>0)){pendingApproach=true;return;}CueAt=DateTime.UtcNow;CueIsStart=false;CueIsQuantum=quantum;Play(quantum?(English?"quantum-arrival":"quantum"):"approach-20");}
    Dictionary<string,string> nameClips;
    internal string AnswerDestination(){
        if(!Watching||String.IsNullOrEmpty(CockpitChannel))return null;
        return Legs.InLeg?LegTarget:(!String.IsNullOrWhiteSpace(GameTarget)?GameTarget:Legs.Current);
    }
    internal string AnswerPlaceClip(string name){
        string canonical=Place(name,true);
        return CatalogRecording("place",canonical);
    }
    internal string CatalogRecording(string kind,string name){
        string clip=NameClip(kind,name);
        return clip==null?null:Path.Combine("names",clip);
    }
    string NameClip(string kind,string name){
        if(String.IsNullOrWhiteSpace(name))return null;
        if(nameClips==null){
            nameClips=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            var file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data","navigation-names.json");
            var list=new System.Web.Script.Serialization.JavaScriptSerializer{MaxJsonLength=8*1024*1024}.Deserialize<NameList>(File.ReadAllText(file));
            foreach(var item in list.entries){
                if(!System.Text.RegularExpressions.Regex.IsMatch(item.clip,"^[a-f0-9]{16}$"))continue;
                foreach(string alias in new[]{item.en,item.ko}){
                    if(String.IsNullOrWhiteSpace(alias))continue;
                    var key=item.kind+"/"+alias;
                    string old;
                    nameClips[key]=nameClips.TryGetValue(key,out old)&&old!=item.clip?null:item.clip;
                }
            }
        }
        string clip;
        return nameClips.TryGetValue(kind+"/"+name,out clip)?clip:null;
    }
    sealed class NameList {public NameEntry[] entries {get;set;}}
    sealed class NameEntry {public string kind {get;set;} public string en {get;set;} public string ko {get;set;} public string clip {get;set;}}
    static bool IsOrbitalMarker(string name){return name!=null&&System.Text.RegularExpressions.Regex.IsMatch(name,"^OM-[1-6]$",System.Text.RegularExpressions.RegexOptions.IgnoreCase);}
    static void NumberParts(List<string> parts,int number){
        if(number==0){parts.Add("number-0");return;}
        foreach(int unit in new[]{1000,100,10,1}){
            int n=number/unit;number%=unit;
            if(n==0)continue;
            if(unit==1){parts.Add("number-"+n);continue;}
            if(unit==10&&n<=5){parts.Add("number-"+(n*10));continue;}
            if(n>1)parts.Add("number-"+n);
            parts.Add("number-"+unit);
        }
    }
    internal byte[] NamedFlightCue(string dir,string cue,string target,int seconds){
        var parts=new List<string>();
        bool depart=cue=="quantum-start"||cue=="ruin-depart"||cue=="terminus-depart";
        bool arrive=cue=="quantum"||cue=="quantum-arrival";
        bool etaOnly=cue=="eta-intro"&&!English&&seconds>0;
        if(!depart&&!arrive&&cue!="approach-20"&&!etaOnly)return null;
        string id=String.IsNullOrEmpty(target)?null:NameClip("place",target);
        string named=id==null?null:"names/"+id;
        if(cue=="approach-20"){
            bool hasName=named!=null&&File.Exists(Path.Combine(dir,named+".wav"));
            return GreetingAudio.Join(dir,hasName?(English?new[]{"approach-prefix",named,"approach-fifteen"}:new[]{named,"approach-fifteen-named"}):new[]{"approach-fifteen"});
        }
        if(English){
            if(named==null||!(arrive||cue=="quantum-start"))return null;
            return GreetingAudio.Join(dir,new[]{arrive?"arrived-place":"depart-place",named});
        }
        if(named!=null&&File.Exists(Path.Combine(dir,named+".wav"))&&(cue=="quantum-start"||!depart)){
            parts.Add(named);
            string ko=Place(target,false)??target;
            int tail=(ko[ko.Length-1]-0xac00)%28;
            parts.Add(depart?(tail==0||tail==8?"qt-ro":"qt-euro"):arrive?"arrived-place":"approach-named");
        }else if(!etaOnly)parts.Add(cue);
        if((depart||etaOnly)&&seconds>0&&seconds<86400){
            parts.Add("eta-intro");NumberParts(parts,seconds/60);parts.Add("eta-minutes");
            NumberParts(parts,seconds%60);parts.Add("eta-seconds");
        }
        return parts.Count>1?GreetingAudio.Join(dir,parts):null;
    }
    string VoiceDirectory(){return Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",English?"en":"ko");}
    readonly NumericVoice temporarySpeech=new NumericVoice();
    System.Threading.CancellationTokenSource sequence;
    void CancelSequence(){var active=sequence;sequence=null;if(active!=null){active.Cancel();voice.Stop();nextClip=DateTime.MinValue;}}
    async void PlaySequence(string dir,string[] parts){
        CancelSequence();
        var current=new System.Threading.CancellationTokenSource();sequence=current;
        bool useEnglish=English;nextClip=DateTime.MaxValue;
        try{
            foreach(var id in parts){
                current.Token.ThrowIfCancellationRequested();
                byte[] wav=id.StartsWith("@")?await temporarySpeech.Render(id,useEnglish,current.Token):File.ReadAllBytes(Path.Combine(dir,id+".wav"));
                current.Token.ThrowIfCancellationRequested();
                using(var stream=new MemoryStream(wav,false)){
                    voice.Stream=stream;voice.Load();voice.Play();
                    await System.Threading.Tasks.Task.Delay(CompanionOverlay.WaveMilliseconds(wav)+55,current.Token);
                }
            }
        }catch(OperationCanceledException){}catch(Exception ex){Trace.WriteLine("STAM flight voice: "+ex.Message);}
        finally{if(sequence==current){sequence=null;nextClip=DateTime.MinValue;playingChatter=false;}current.Dispose();}
    }
    internal void Play(string name,string targetName=null,int seconds=0){
        CancelSequence();
        if(name!="next-stop"&&name!="current-ship"&&!name.StartsWith("names/"))detailClips.Clear();
        if(playingChatter){voice.Stop();playingChatter=false;}
        if(Muted)return;
        if(BeforeFlightVoice!=null)BeforeFlightVoice();
        var voices=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices");
        var f=Path.Combine(voices,"free-flight",English?"en":"ko",name+".wav");
        string shipClip=name=="welcome"?NameClip("ship",targetName):null;
        var recorded=GreetingAudio.Recording(Path.GetDirectoryName(f),shipClip);
        if(recorded!=null)f=recorded;
        var dirPath=Path.GetDirectoryName(f);
        if(English&&seconds>0&&seconds<86400&&(name=="quantum-start"||name=="terminus-depart"||name=="ruin-depart"||name=="eta-intro")){
            var parts=new List<string>();
            if(name=="quantum-start"&&!String.IsNullOrWhiteSpace(targetName)){
                var slot=CatalogRecording("place",targetName);
                parts.Add("depart-place");
                parts.Add(slot!=null&&File.Exists(Path.Combine(dirPath,slot+".wav"))?slot:NumericVoice.TextSlot(targetName));
            }else if(name!="eta-intro")parts.Add(name);
            parts.Add(NumericVoice.TextSlot("Estimated travel time, "+seconds/60+" minutes and "+seconds%60+" seconds."));
            if(ReviewPlayback==null)PlaySequence(dirPath,parts.ToArray());else ReviewPlayback(name);
            return;
        }
        bool boarding=name=="welcome",depart=name=="quantum-start",arrivalCue=name=="quantum"||name=="quantum-arrival";
        if(recorded==null&&!String.IsNullOrWhiteSpace(targetName)&&(boarding||depart||arrivalCue||name=="approach-20")){
            var id=boarding?shipClip:NameClip("place",targetName);
            if(id==null||!File.Exists(Path.Combine(dirPath,"names",id+".wav"))){
                string label=boarding?(!English&&!String.IsNullOrEmpty(CockpitKo)?CockpitKo:targetName):Place(targetName,English);
                var dynamicName=NumericVoice.TextSlot(label??targetName);
                var pieces=new List<string>();
                if(boarding){
                    pieces.Add("welcome-prefix");pieces.Add(dynamicName);if(!English)pieces.Add("welcome-suffix");
                }else if(name=="approach-20"){
                    if(English)pieces.Add("approach-prefix");pieces.Add(dynamicName);pieces.Add(English?"approach-fifteen":"approach-fifteen-named");
                }else if(English){
                    pieces.Add(depart?"depart-place":"arrived-place");pieces.Add(dynamicName);
                }else{
                    pieces.Add(dynamicName);
                    int tail=(label[label.Length-1]-0xac00)%28;
                    pieces.Add(arrivalCue?"arrived-place":tail==0||tail==8?"qt-ro":"qt-euro");
                }
                if(depart&&seconds>0&&seconds<86400){
                    pieces.Add(NumericVoice.TextSlot(English?"Estimated travel time, "+seconds/60+" minutes and "+seconds%60+" seconds.":"예상 소요 시간은 "+seconds/60+"분 "+seconds%60+"초입니다."));
                }
                if(ReviewPlayback==null)PlaySequence(dirPath,pieces.ToArray());
                else{ReviewPlayback(name);if(File.Exists(f))nextClip=DateTime.UtcNow.AddMilliseconds(CompanionOverlay.WaveMilliseconds(File.ReadAllBytes(f)));}
                if(boarding&&CockpitPlayback!=null)CockpitPlayback(name,targetName);
                return;
            }
        }
        if(File.Exists(f))try{
            byte[] greeting=recorded==null&&shipClip!=null?GreetingAudio.Assemble(Path.GetDirectoryName(f),shipClip,English):null;
            if(greeting==null)greeting=NamedFlightCue(Path.GetDirectoryName(f),name,targetName,seconds);
            if(greeting==null)voice.SoundLocation=f;else voice.Stream=new MemoryStream(greeting,false);
            voice.Load();if(ReviewPlayback==null)voice.Play();else ReviewPlayback(name);
            if(CockpitPlayback!=null&&(name.StartsWith("jump-",StringComparison.Ordinal)||name=="welcome"||name=="farewell"||name=="liftoff"||name=="landed"||name=="depart-tressler"||name=="depart-gaslight"))
                CockpitPlayback(name,targetName);
            // The full cue is always playable. Add the complete named follow-up only when both takes exist.
            if(name=="quantum-start"&&greeting==null){
                var clip=NameClip("place",targetName??LegTarget);
                var label="next-stop";
                var dir=Path.GetDirectoryName(f);
                if(clip!=null&&File.Exists(Path.Combine(dir,label+".wav"))&&File.Exists(Path.Combine(dir,"names",clip+".wav"))){
                    detailEnglish=English;detailClips.Enqueue(label);detailClips.Enqueue("names/"+clip);
                }
            }
            using(var reader=new BinaryReader(File.OpenRead(f))){
                reader.BaseStream.Position=28;var bytesPerSecond=reader.ReadUInt32();
                if(bytesPerSecond>0)nextClip=DateTime.UtcNow.AddSeconds((greeting==null?reader.BaseStream.Length:greeting.Length)/(double)bytesPerSecond+.12);
            }
        }catch(IOException){}
    }
    public void Dispose(){CancelSequence();temporarySpeech.Dispose();voice.Stop();voice.Dispose();}
}

internal static class NavKeys {
    [DllImport("user32.dll")] internal static extern bool RegisterHotKey(IntPtr hwnd,int id,uint mods,uint key);
    [DllImport("user32.dll")] internal static extern bool UnregisterHotKey(IntPtr hwnd,int id);
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    internal static bool IsGame(IntPtr hwnd){
        uint pid;GetWindowThreadProcessId(hwnd,out pid);
        try{using(var p=Process.GetProcessById((int)pid))return p.ProcessName.Equals("StarCitizen",StringComparison.OrdinalIgnoreCase);}catch(ArgumentException){return false;}
    }
    internal static bool SendHudCommand(IntPtr game){
        return IsGame(game)&&GameKeyboard.SendConsoleText(game,"r_DisplayInfo 3");
    }
}

