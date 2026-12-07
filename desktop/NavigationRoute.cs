using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;

internal sealed partial class FreeFlightRun {
    string missionKey;
    string[] manualStops;
    internal string[] DisplayStops {get{return Legs.Stops.Select(n=>Place(n,English||Mixed)).ToArray();}}
    internal string CurrentId {get{var p=NavigationPlaces.Find(Legs.Current);return p==null?null:p.Key;}}
    internal string PlanName {get{return Legs.Planned?Place(Legs.Stops.Last(),English||Mixed):Destination;}}
    internal bool SelectStops(IEnumerable<string> values){
        if(Active||ContractNavigating)return false;
        var places=values.Select(NavigationPlaces.Find).ToArray();
        if(places.Length==0||places.Length>256||places.Any(p=>p==null))return false;
        manualStops=places.Select(p=>p.Key).ToArray();
        Ruin=false;Tressler=false;Offset=null;LastFix=DateTime.MinValue;
        return true;
    }
    internal void SyncMission(Dictionary<string,object> nav){
        if(Rehearsal)return;
        if(nav==null){
            if(missionKey!=null&&Legs.InLeg&&Legs.Ended!=DateTime.MinValue&&(DateTime.UtcNow-Legs.Ended).TotalSeconds<=8)return;
            if(missionKey!=null){Legs.Configure(false);missionKey=null;LegNotice=LegNoticeEn=null;}
            return;
        }
        var target=Convert.ToString(nav["destinationId"]);
        object value;var route=new List<string>();
        bool ids=nav.TryGetValue("routeIds",out value)&&value is IEnumerable&&!(value is string);
        if(!ids)nav.TryGetValue("route",out value);
        var rows=value as IEnumerable;
        if(rows!=null&&!(rows is string))foreach(var row in rows){
            string v=Convert.ToString(row);
            var p=NavigationPlaces.Find(v);
            if(!String.IsNullOrWhiteSpace(v))route.Add(p==null?v:p.Key);
        }
        var dest=NavigationPlaces.Find(target)??NavigationPlaces.Find(MissionDestination);
        string first=dest==null?MissionDestination:dest.Key;
        if(String.IsNullOrWhiteSpace(first))return;
        int i=route.IndexOf(first);
        if(i>=0)route.RemoveRange(0,i);
        else{
            if(nav.TryGetValue("departureId",out value)&&route.Count>0&&route[0]==Convert.ToString(value))route.RemoveAt(0);
            route.Insert(0,first);
        }
        string key=String.Join("|",route);
        if(key==missionKey)return;
        if(missionKey!=null&&Legs.InLeg&&Legs.Stops.Skip(Legs.Index+1).SequenceEqual(route))return;
        if(Active)Stop();
        // Repeated snapshots, including dropping completed visits, retain in-flight state.
        if(missionKey==null||!Legs.Stops.Skip(Legs.Index).SequenceEqual(route)){
            Legs.Configure(route.ToArray(),Legs.From);LegNotice=LegNoticeEn=null;
        }
        missionKey=key;
    }
    string MissionOrGameHop(){
        if(mapTarget!=null&&(DateTime.UtcNow-mapReadAt).TotalSeconds<=90)return Legs.Current!=null&&Place(Legs.Current,true)==mapTarget?Legs.Current:mapTarget;
        string expected=Legs.Current;
        if(routeVia!=null&&!passedVia&&(expected==null||Place(expected,true)==routeFinal||Place(expected,true)==routeVia))
            return expected!=null&&Place(expected,true)==routeVia?expected:routeVia;
        if(String.IsNullOrEmpty(expected))return passedVia&&routeFinal!=null?routeFinal:GameTarget;
        var aimed=NavigationPlaces.Find(GameTarget);
        if(aimed==null||Legs.Stops.Skip(Legs.Index).Any(s=>Place(s,true)==aimed.name))return expected;
        return aimed.Key;
    }
    bool NearbyHop(string key,DateTime now,Dictionary<string,object> data){
        var p=NavigationPlaces.Find(key);
        if(p==null)return false;
        object v;var st=data.TryGetValue("station",out v)?v as Dictionary<string,object>:null;
        if(st!=null&&Convert.ToString(st["id"])==p.id&&Convert.ToDouble(st["km"])<=25){
            var seen=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(st["at"]));
            if(seen>=Legs.Departed&&seen<=now&&(now-seen).TotalSeconds<=4)return true;
        }
        if(!ShipFresh||ShipSystem!=p.system||ShipAt<Legs.Departed||p.position==null||p.position.Length!=3||ShipTrail.Length==0)return false;
        var xyz=ShipTrail[ShipTrail.Length-1];
        // Rotating surface sites use their identified arrival log or local station fix.
        if(p.type=="Outpost"||p.type=="LandingZone"||p.type=="PointOfInterest")return false;
        double radius=p.type=="Planet"?2000000:p.type=="Moon"?600000:25000;
        return xyz.Zip(p.position,(a,b)=>(a-b)*(a-b)).Sum()<=radius*radius;
    }
}
