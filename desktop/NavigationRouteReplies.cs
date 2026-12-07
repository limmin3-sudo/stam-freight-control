using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal sealed partial class CompanionOverlay {
    internal Action<string> SearchCockpit;
    internal void SubmitCockpitQuestion(string phrase){
        if(String.IsNullOrWhiteSpace(phrase)||phrase.Length>160)return;
        Heard(phrase);DispatchSpeech(phrase.Trim(),1,stepId,proposalId,true,true,receiptView);
    }
    static string SearchTerm(string phrase){
        var match=Regex.Match(phrase.Trim(),@"^(?:find|search(?: for)?|look up)\s+(.+?)\s*[?.!]*$|^(.+?)(?:을|를)?\s*(?:검색|찾아)(?:해|해\s*줘|해\s*주세요|\s*줘|\s*주세요)?[?.!]*$",RegexOptions.IgnoreCase);
        if(!match.Success)return null;
        return (match.Groups[1].Success?match.Groups[1].Value:match.Groups[2].Value).Trim();
    }
    string FreightAdvice(string phrase){
        string q=Normal(phrase);
        bool guidance=ContainsAny(q,"팁","노하우","요령","어떻게","주의할","순서","조언","하는법","하는방법","how","tips","advice","bestway","whatorder");
        if(!guidance)return null;
        if(ContainsAny(q,"적재","싣","실어","상자","loadcargo","loading","stack","packcargo"))
            return T("나중에 내릴 화물부터 안쪽에 싣고, 첫 배송지 화물은 출입구 가까이에 두세요. 계약이 여러 개면 목적지별로 나눠 두면 하역할 때 찾기 쉽습니다.","Load later deliveries first. Keep the first stop’s cargo near the exit and group boxes by destination so you can find them during unloading.");
        if(ContainsAny(q,"판매처","거래처","무역","판매","buyer","trading","selling"))
            return T("판매처를 고를 때는 품목의 SCU당 가격과 남은 항로를 함께 보세요. 시세를 물을 때 품목을 말하고, 경유지를 추가하기 전에 목적지와 순서를 확인하세요.","Compare the price per SCU with the detour from your remaining route. Ask for a quote by commodity, then review the stop and its order before adding it.");
        if(ContainsAny(q,"배송","하역","내려","delivery","deliver","unload"))
            return T("내리기 전에 계약의 배송지와 남은 수량을 확인하세요. 같은 품목을 여러 곳에 보낼 때는 이번 거점 몫만 내리고 인계 후 완료를 기록하세요.","Check the delivery location and outstanding quantity before unloading. If several stops need the same commodity, unload only this stop’s share and mark it complete after handoff.");
        if(ContainsAny(q,"픽업","수거","운송","화물","pickup","collect","hauling","freight","cargo"))
            return T("수락한 계약에서 픽업지, 배송지, 품목과 수량을 먼저 확인하세요. 같은 거점의 작업은 모으고, 다음 픽업 전에 함선에 남을 적재 공간을 확인하세요.","Check the pickup, destination, commodity and quantity on each accepted contract. Group work at the same stop and check your remaining capacity before the next pickup.");
        return null;
    }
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
