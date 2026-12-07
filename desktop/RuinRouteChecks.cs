using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

internal sealed partial class BridgeWindow {
    static void CheckGatewayCues(){
        var voices=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight");
        foreach(bool english in new[]{false,true})using(var run=new FreeFlightRun()){
            run.English=english;
            string dir=Path.Combine(voices,english?"en":"ko");
            foreach(string name in new[]{"Stanton Gateway","Endgame"}){
                byte[] start=run.NamedFlightCue(dir,"quantum-start",name,0);
                byte[] arrival=run.NamedFlightCue(dir,english?"quantum-arrival":"quantum",name,0);
                Verify(start!=null&&arrival!=null&&start.Length>44&&arrival.Length>44,"packaged name, departure and arrival: "+name);
                if(!english)Verify(run.NamedFlightCue(dir,"quantum-start",name,307).Length>start.Length,"spoken five minutes seven seconds");
            }
            var spoken=new List<string>();run.ReviewPlayback=spoken.Add;
            var p=new Dictionary<string,object>{{"watching",true},{"session","gateway-flight"},{"at",null},{"offset",null},{"arrival",null}};
            run.Read(p);
            long at=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-2000;
            p["selectedTarget"]="OM-6";p["quantumMotion"]=new Dictionary<string,object>{{"kind","start"},{"at",at}};
            run.Read(p);run.Read(p);
            p["orbitalMarker"]=new Dictionary<string,object>{{"at",at+100},{"name","OM-6"}};
            p["quantumMotion"]=new Dictionary<string,object>{{"kind","end"},{"at",at+100}};
            run.Read(p);run.Read(p);Verify(spoken.Count==0&&run.LegTarget=="OM-6"&&!run.Legs.InLeg,"OM hop tracked silently");
            p["jump"]=new Dictionary<string,object>{{"from","pyro"},{"to","stanton"},{"at",at+500}};
            run.Read(p);run.Read(p);
            Verify(spoken.SequenceEqual(new[]{"jump-stanton"}),"play confirmed system arrival only once");
        }
    }
    static void CheckMissionRoute(){
        using(var run=new FreeFlightRun()){
            var market=NavigationPlaces.Find("Area18");var hurston=NavigationPlaces.Find("Hurston");var port=NavigationPlaces.Find("Port Tressler");
            Verify(market!=null&&hurston!=null&&port!=null,"resolve actual atlas IDs");
            var nav=new Dictionary<string,object>{{"destinationId",market.Key},{"routeIds",new System.Collections.ArrayList{market.Key,hurston.Key,port.Key}}};
            run.MissionDestination=market.name;run.ContractNavigating=true;run.SyncMission(nav);
            var events=new List<string>();run.ReviewCue=(k,n)=>events.Add(k+" "+n);
            var clips=new List<string>();run.ReviewPlayback=k=>clips.Add(k);
            var packet=new Dictionary<string,object>{{"watching",true},{"session","console-test"},{"arrival",null},{"offset",null},{"at",null}};
            run.Read(packet);
            var epoch=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
            long t=(long)(DateTime.UtcNow-epoch).TotalMilliseconds-3500;
            Action<string> hop=name=>{
                packet["selectedTarget"]=name;
                packet["quantumMotion"]=new Dictionary<string,object>{{"kind","start"},{"at",++t}};
                run.Read(packet);run.Read(packet);run.SyncMission(nav);
                packet["arrivalTarget"]=name;packet["arrival"]=epoch.AddMilliseconds(++t).ToString("o");
                packet["quantumMotion"]=new Dictionary<string,object>{{"kind","end"},{"at",t}};
                run.Read(packet);run.Read(packet);run.SyncMission(nav);
            };
            hop("ArcCorp");Verify(run.Legs.Index==0,"unplanned intermediate never completes the mission visit");
            hop(market.name);hop(hurston.name);hop(port.name);
            Verify(run.Legs.Complete&&events.SequenceEqual(new[]{"start ArcCorp","arrive ArcCorp","start Area18","arrive Area18","start Hurston","arrive Hurston","start Port Tressler","arrive Port Tressler"}),"arbitrary console route order");
            Verify(clips.Count>0&&clips[0]=="quantum-start","packaged generic departure audio");
            nav["routeIds"]=new System.Collections.ArrayList{hurston.Key};nav["destinationId"]=hurston.Key;
            run.SyncMission(nav);hop(hurston.name);
            Verify(run.Legs.Complete&&events.Count==10,"replacement direct route once");
        }
    }
    internal static int CheckRuinRoute(string path){
        try{
            var events=new List<string>();var lines=new List<string>();
            using(var run=new FreeFlightRun()){
                run.Muted=true;
                Verify(run.SelectStops(new[]{"Terminus","Ruin Station"}),"select waypoints");run.Start(false);
                run.ReviewCue=(kind,target)=>{events.Add(kind+" "+target);lines.Add(run.LegNotice);};
                var packet=new Dictionary<string,object>{{"session","route-check"},{"watching",true},{"arrival",null},{"offset",null},{"at",null},{"selectedTarget","Ruin Station"},{"cockpitName","Origin M80"}};
                var epoch=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
                long t=(long)(DateTime.UtcNow-epoch).TotalMilliseconds-2900;
                run.Read(packet);
                Action<string,int,double?> step=(kind,ms,km)=>{
                    packet["quantumMotion"]=new Dictionary<string,object>{{"kind",kind},{"at",t+ms}};
                    packet["terminusFix"]=km.HasValue?new Dictionary<string,object>{{"stationKm",km.Value},{"at",t+ms}}:null;
                    run.Read(packet);run.Read(packet);run.Read(packet);
                };
                step("start",100,null);step("end",600,null);
                Verify(run.Legs.Index==0,"no early advance with no physical evidence");
                packet["terminusFix"]=new Dictionary<string,object>{{"stationKm",600},{"at",t+660}};
                run.Read(packet);run.Read(packet);
                Verify(run.Legs.Index==1,"intermediate arrival with final target still selected");
                step("start",1200,600);step("end",2100,7.5);
                packet["arrival"]=epoch.AddMilliseconds(t+2300).ToString("o");
                run.Read(packet);run.Read(packet);
                Verify(run.Legs.Complete&&events.SequenceEqual(new[]{"start Terminus","arrive Terminus","start Ruin Station","arrive Ruin Station"}),"four distinct route announcements");
                Verify(run.Journal.Recent.Length==4,"journal deduplicated");
                Verify(lines[0]=="터미너스로 퀀텀 이동을 시작합니다."&&lines[1]=="터미너스에 도착했습니다. 다음 목적지는 루인 스테이션입니다."&&lines[2]=="루인 스테이션으로 퀀텀 이동을 시작합니다."&&lines[3]=="루인 스테이션에 도착했습니다.","Korean script matches");
                run.Stop();run.Start(false);run.Disconnect();
                step("start",2400,null);step("end",2600,500);
                Verify(run.Legs.Index==0&&events.Count==4,"reconnect ignores history");
            }
            using(var live=new FreeFlightRun()){
                var spoken=new List<string>();live.ReviewPlayback=spoken.Add;
                long stamp=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-2600;
                var packet=new Dictionary<string,object>{{"session","galaxy"},{"watching",true},{"at",null},{"offset",null},{"arrival",null},
                    {"selectedTarget","Ruin Station"},{"cockpitName","RSI Galaxy"},{"calculatedApproach",new Dictionary<string,object>{{"selectedAt","first"},{"via","Terminus"},{"final","Ruin Station"}}}};
                live.Read(packet);
                Action<string,long> motion=(kind,at)=>{packet["quantumMotion"]=new Dictionary<string,object>{{"kind",kind},{"at",at}};live.Read(packet);live.Read(packet);};
                motion("start",stamp);
                Verify(live.LegTarget=="Terminus"&&String.Join(",",spoken)=="terminus-depart","final marker alone cannot name first hop to Ruin");
                packet["terminusFix"]=new Dictionary<string,object>{{"at",stamp+500},{"stationKm",600.0}};
                motion("end",stamp+500);
                Verify(live.LegNotice.Contains("루인 스테이션"),"announce onward stop after physical arrival");
                motion("start",stamp+1200);
                Verify(live.LegTarget=="Ruin Station","second Galaxy hop uses final stop");
            }
            var legs=new QuantumItinerary();legs.Configure(true);
            var now=DateTime.UtcNow;
            legs.Observe("start",now,DateTime.MinValue,now,null,false,false);
            legs.Observe("end",now.AddSeconds(2),DateTime.MinValue,now.AddSeconds(2),null,false,false);
            Verify(legs.Observe(null,now,DateTime.MinValue,now.AddSeconds(11),null,false,false)=="interrupted"&&legs.Index==0,"interrupted quantum retains waypoint");
            Verify(legs.Observe("start",now.AddSeconds(14),DateTime.MinValue,now.AddSeconds(14),null,false,false)=="start","retry rearmed");
            var j=new PassageJournal(null);foreach(double s in new[]{50,51,52})j.Add("arrive","M80","Gaslight","Terminus",now,s);
            Verify(j.Estimate("M80","Gaslight","Terminus")==51&&j.Estimate("Galaxy","Gaslight","Terminus")==0,"ship and leg scoped estimate");
            Verify(FreeFlightRun.ParseLocation("Coordinates: x:-9.2e5 y:42 z:0")[0]==-920000&&FreeFlightRun.ParseLocation("some chat")==null,"manual location grammar");
            CheckMissionRoute();CheckLandingAndStandby();CheckGatewayCues();
            foreach(var lang in new[]{"ko","en"})foreach(var cue in new[]{"terminus-depart","terminus-arrive","ruin-depart","ruin-arrive","approach-20"}){
                string wav=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",lang,cue+".wav");
                using(var f=File.OpenRead(wav))using(var reader=new BinaryReader(f)){
                    Verify(new string(reader.ReadChars(4))=="RIFF"&&f.Length>8192,"packaged audio "+lang+"/"+cue);
                }
            }
            File.WriteAllLines(path,lines.Concat(new[]{"PASS · console route IDs; direct flight; three stops; intermediate detour; reroute; repeated telemetry, delayed local evidence, duplicate arrival log, interruption/retry, reconnect, ETA, 20 km approach, 7 km ATC, acknowledged landing request, boarding and disembarking, recorded name slots, clipboard, bilingual navigation audio."}).ToArray());
            return 0;
        }catch(Exception e){File.WriteAllText(path,e.ToString());return 1;}
    }
}
