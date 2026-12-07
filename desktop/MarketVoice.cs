using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;

internal sealed partial class CompanionOverlay {
    static void AddMarketNumber(List<string> parts,long value,bool en){
        if(value<10||(en&&value<20)){parts.Add("number-"+value);return;}
        long[] units=en?new long[]{1000000000,1000000,1000,100,10}:new long[]{100000000,10000,1000,100,10};
        foreach(long unit in units){
            if(value<unit)continue;
            long count=value/unit;
            if(en&&unit==10)parts.Add("number-"+(count*10));
            else{
                if(en||count>1||unit>=10000)AddMarketNumber(parts,count,en);
                parts.Add("number-"+unit);
            }
            if(value%unit!=0)AddMarketNumber(parts,value%unit,en);
            return;
        }
    }
    byte[] RecordedNumberFallback(string slot){
        string[] fields=slot.Substring(1).Split('/');
        if(fields.Length!=2)return null;
        string folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",english?"en":"ko");
        if(fields[0]!="price")return null;
        decimal price=Decimal.Parse(fields[1],CultureInfo.InvariantCulture);
        var parts=new List<string>();AddMarketNumber(parts,(long)price,english);
        var num=fields[1].Split('.');
        if(num.Length>1){parts.Add("quote-decimal");foreach(char digit in num[1])parts.Add("number-"+digit);}
        parts.Add("quote-unit");
        return GreetingAudio.Join(folder,parts);
    }
    internal string[] MarketRecordings(IList quotes){
        var parts=new List<string>();
        if(quotes==null||quotes.Count<1||quotes.Count>2||CatalogRecording==null)return parts.ToArray();
        string folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",english?"en":"ko");
        foreach(var item in quotes){
            var quote=item as Dictionary<string,object>;
            object price,terminal,location,side;
            if(quote==null||!quote.TryGetValue("price",out price)||!quote.TryGetValue("terminal",out terminal)||
                !quote.TryGetValue("location",out location)||!quote.TryGetValue("side",out side))return new string[0];
            decimal unitPrice;
            if(!Decimal.TryParse(Convert.ToString(price,CultureInfo.InvariantCulture),NumberStyles.Number,CultureInfo.InvariantCulture,out unitPrice)||
                unitPrice<=0||unitPrice>9999999999.99m||(Convert.ToString(side)!="buy"&&Convert.ToString(side)!="sell"))return new string[0];
            string name=CatalogRecording("place",Convert.ToString(terminal));
            if(name==null||!File.Exists(Path.Combine(folder,name+".wav")))name=CatalogRecording("place",Convert.ToString(location));
            if(name==null||!File.Exists(Path.Combine(folder,name+".wav"))){
                var label=Convert.ToString(location);
                if(String.IsNullOrWhiteSpace(label))label=Convert.ToString(terminal);
                if(String.IsNullOrWhiteSpace(label))return new string[0];
                var place=NavigationPlaces.Find(label,null);
                name=NumericVoice.TextSlot(!english&&place!=null?place.Ko:label);
            }
            if(quotes.Count>1)parts.Add("quote-"+Convert.ToString(side));
            parts.Add(name);
            if(!english)parts.Add("quote-per");
            parts.Add(NumericVoice.Slot("price",unitPrice));
        }
        return parts.ToArray();
    }
}
