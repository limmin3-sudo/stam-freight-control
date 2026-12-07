using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

// A stop in motion only opens the arrival evidence window. It never advances the route.
internal sealed class QuantumItinerary {
    internal string[] Stops=new string[0];
    internal int Index {get;private set;}
    internal bool Planned {get;private set;}
    internal bool Complete {get{return Planned&&Index==Stops.Length;}}
    internal string Current {get{return Planned&&!Complete?Stops[Index]:null;}}
    internal string From,To;
    internal DateTime Departed,Ended;
    DateTime lastMotion,lastArrival;
    bool inLeg;
    internal bool InLeg {get{return inLeg;}}
    internal void Configure(bool plan){
        Configure(plan?new[]{"Terminus","Ruin Station"}:new string[0],plan?"Gaslight":null);
    }
    internal void Configure(string[] stops,string origin){
        Stops=(string[])stops.Clone();Planned=Stops.Length>0;Index=0;From=origin;ResetSignals();
    }
    internal void ResetSignals(){
        inLeg=false;Departed=Ended=lastMotion=lastArrival=DateTime.MinValue;To=null;
    }
    internal string Observe(string motion,DateTime stamp,DateTime arrival,DateTime now,string selected,bool atTerminus,bool atRuin){
        return ObserveLeg(motion,stamp,arrival,now,selected,Current=="Terminus"?atTerminus&&!atRuin:Current=="Ruin Station"&&atRuin,!Planned);
    }
    internal string ObserveLeg(string motion,DateTime stamp,DateTime arrival,DateTime now,string target,bool atTarget,bool matchedLog,string observedStop=null,DateTime observedAt=default(DateTime)){
        if(Complete){
            if(motion!="start"||stamp<=Ended||stamp<=lastMotion||stamp>now||(now-stamp).TotalSeconds>=5)return null;
            Configure(new string[0],From);
        }
        if(motion!=null&&stamp>lastMotion&&stamp<=now&&(now-stamp).TotalSeconds<5){
            lastMotion=stamp;
            if(motion=="start"){
                inLeg=true;Ended=DateTime.MinValue;Departed=stamp;To=target??Current;
                return "start";
            }
            if(motion=="end"&&inLeg&&Ended==DateTime.MinValue)Ended=stamp;
        }
        bool logArrival=arrival>lastArrival&&arrival>=Departed&&arrival<=now&&(now-arrival).TotalSeconds<8;
        if(logArrival)lastArrival=arrival;
        var endProof=inLeg&&Ended!=DateTime.MinValue?Ended:logArrival?arrival:DateTime.MinValue;
        if(observedStop!=null&&endProof!=DateTime.MinValue&&(inLeg||endProof>Ended)&&observedAt>=endProof.AddSeconds(-2)&&
            observedAt<=now&&(now-observedAt).TotalSeconds<=4&&(now-endProof).TotalSeconds<=8&&(inLeg||logArrival)){
            To=observedStop;Ended=endProof;
            if(!inLeg)Departed=endProof;
            inLeg=false;
            if(Planned&&To==Current)Index++;
            return "arrive";
        }
        if(!inLeg){
            if(Planned&&matchedLog&&logArrival){
                To=target??Current;Ended=arrival;Departed=arrival;
                if(To==Current)Index++;
                return "arrive";
            }
            return null;
        }
        if(logArrival&&Ended==DateTime.MinValue&&(matchedLog||atTarget))Ended=arrival;
        if(Ended==DateTime.MinValue)return null;
        bool reached=atTarget||(matchedLog&&logArrival);
        if(reached&&(now-Ended).TotalSeconds<=8){
            inLeg=false;if(Planned&&To==Current)Index++;
            return "arrive";
        }
        if((now-Ended).TotalSeconds>8){
            inLeg=false;
            return "interrupted";
        }
        return null;
    }
    internal void RememberArrival(){From=To;}
}

internal sealed class PassageJournal {
    internal sealed class Row {
        public string kind {get;set;} public string ship {get;set;} public string from {get;set;} public string to {get;set;}
        public long at {get;set;} public double seconds {get;set;}
    }
    readonly List<Row> rows=new List<Row>();
    readonly string file;
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    internal PassageJournal(string directory){
        if(directory==null)return;
        file=Path.Combine(directory,"passages.jsonl");
        try{if(File.Exists(file))foreach(string line in File.ReadLines(file)){
            try{var row=json.Deserialize<Row>(line);if(row!=null)Keep(row);}catch(ArgumentException){}
        }}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    void Keep(Row row){if(rows.Count>=1024)rows.RemoveAt(0);rows.Add(row);}
    internal void Add(string kind,string model,string from,string to,DateTime at,double seconds){
        var row=new Row{kind=kind,ship=model,from=from,to=to,at=(long)(at-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds,seconds=Math.Max(0,seconds)};
        Keep(row);if(file==null)return;
        try{Directory.CreateDirectory(Path.GetDirectoryName(file));File.AppendAllText(file,json.Serialize(row)+Environment.NewLine);}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    internal int Estimate(string model,string from,string to){
        if(String.IsNullOrEmpty(model)||String.IsNullOrEmpty(from)||String.IsNullOrEmpty(to))return 0;
        var times=rows.Where(r=>r.kind=="arrive"&&r.ship==model&&r.from==from&&r.to==to&&r.seconds>0).Reverse().Take(5).Select(r=>r.seconds).OrderBy(x=>x).ToArray();
        if(times.Length<3)return 0;double median=times[times.Length/2];
        return times.Last()-times.First()<=median*.2?(int)Math.Round(median):0;
    }
    internal Row[] Recent {get{return rows.Skip(Math.Max(0,rows.Count-8)).Reverse().ToArray();}}
}
