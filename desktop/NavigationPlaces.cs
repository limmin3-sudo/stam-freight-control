using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

internal sealed class NavigationPlace {
    public string id {get;set;}
    public string name {get;set;}
    public string system {get;set;}
    public string type {get;set;}
    public double[] position {get;set;}
    internal string Ko,Key;
}
internal static class NavigationPlaces {
    sealed class Catalog {public NavigationPlace[] locations {get;set;}}
    sealed class Label {public string en {get;set;} public string ko {get;set;} public string kind {get;set;} public string detail {get;set;}}
    sealed class Labels {public Label[] entries {get;set;}}
    static readonly Dictionary<string,NavigationPlace> lookup=new Dictionary<string,NavigationPlace>(StringComparer.OrdinalIgnoreCase);
    static void Alias(string value,NavigationPlace point){
        if(String.IsNullOrWhiteSpace(value))return;
        NavigationPlace prior;
        lookup[value]=lookup.TryGetValue(value,out prior)&&prior!=point?null:point;
    }
    static NavigationPlaces(){
        var json=new JavaScriptSerializer{MaxJsonLength=16*1024*1024};
        var folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data");
        var labels=json.Deserialize<Labels>(File.ReadAllText(Path.Combine(folder,"navigation-names.json"))).entries.Where(n=>n.kind=="place").ToArray();
        var names=labels.ToLookup(n=>n.detail+"/"+n.en);
        var spoken=labels.ToLookup(n=>n.en);
        foreach(var p in json.Deserialize<Catalog>(File.ReadAllText(Path.Combine(folder,"log-location-index.json"))).locations){
            if(String.IsNullOrEmpty(p.id)||String.IsNullOrEmpty(p.name))continue;
            p.Key=p.system+":"+p.id;
            var n=names[p.system+"/"+p.name].FirstOrDefault();p.Ko=n!=null?n.ko:spoken[p.name].Select(label=>label.ko).Distinct().Count()==1?spoken[p.name].First().ko:p.name;
            Alias(p.Key,p);Alias(p.name,p);Alias(p.Ko,p);Alias(p.system+"/"+p.name,p);
        }
    }
    internal static NavigationPlace Find(string value,string system){
        return Find(system+"/"+value)??Find(value);
    }
    internal static NavigationPlace Find(string value){
        NavigationPlace p;return value!=null&&lookup.TryGetValue(value.Trim(),out p)?p:null;
    }
}
