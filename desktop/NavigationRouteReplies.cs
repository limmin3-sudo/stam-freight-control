using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal sealed partial class CompanionOverlay {
    static string RouteData(string file){return File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data",file));}
    static readonly Lazy<Dictionary<string,string>> replyPatterns=new Lazy<Dictionary<string,string>>(()=>new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(RouteData("navigation-route-replies.json")));
    internal static bool? RouteReply(string text){
        string q=Regex.Replace((text??"").Trim().ToLowerInvariant().TrimEnd('.','!','。','！'),@"[\s,，]+","");
        var patterns=replyPatterns.Value;
        if(Regex.IsMatch(q,patterns["no"]))return false;
        if(Regex.IsMatch(q,patterns["yes"]))return true;
        return null;
    }
    static readonly Lazy<HashSet<string>> routeNames=new Lazy<HashSet<string>>(()=>{
        var names=new HashSet<string>{"루인"};
        var catalog=new JavaScriptSerializer().Deserialize<Dictionary<string,List<Dictionary<string,object>>>>(RouteData("navigation-names.json"));
        foreach(var row in catalog["entries"]){
            if(Convert.ToString(row["kind"])!="place")continue;
            foreach(var key in new[]{"ko","en"}){
                string name=Normal(Convert.ToString(row[key]));
                if(name.Length>0){names.Add(name);names.Add(name.Replace("정거장","스테이션"));}
            }
        }
        return names;
    });
    internal static bool IsNamedRouteList(string phrase){
        string q=Normal(Regex.Replace(phrase??"",@"(?:에서\s*(?:끝내|마쳐)|(?:을|를)\s*마지막으로)(?:\s*줘)?$|\s+(?:and|ending at)\s+|(?:하고|이랑|랑)\s+"," ",RegexOptions.IgnoreCase));
        if(q.Length<3||q.Length>160)return false;
        var counts=new int[q.Length+1];counts[0]=1;
        for(int i=0;i<q.Length;i++)if(counts[i]>0)
            for(int j=i+1;j<=q.Length;j++)if(routeNames.Value.Contains(q.Substring(i,j-i)))counts[j]=Math.Max(counts[j],counts[i]+1);
        return counts[q.Length]>=3;
    }
}
