using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

internal static class CockpitHints {
    static readonly Hint Power = new Hint(170,26,"Gg5ICEkUFwk7FQUQNRAhCzsUIhQICDYRSAkHCkcONRRNDCIQBhMiCkgUSglOEyEVFwcaEB0NNQ8YEkgYBQQgFA8LTQohB00PHAoZDkUIOgweFCIJChI5CBcUIg4MCBYMCAocCQYQFwgPBzYPCRMHCEsIMAkxDzgPTBkaDU0VTA45B0AKJAQLAlEBLxAuEzMNDRIFDUISQRkjGkUPJgUXFhANFQpADC4ESwAfA1MHChRABR8SMBURESUWKwcMCjEYShAPAQYALg8pFDsCAQEtBUQNCBAZAygEPA5LBzQBOgk+ChoYOxoLAwABVBoTFRwDCQwVF0sDJBE4EggZIAYBBQ==");
    static readonly Hint Rise = new Hint(131,69,"SgwGCEcSHQggDRwPRw9DCTMSThFKFzIQOghFFU4XEBIQDDsPGBEZCTwSQwgxETsTIAU2DzcMCQ5LEEgXCQJOFjEJHQkEBgkPEAlIDEYHDwxLETIIRxBEBzURCA07BgQLSQghCDEPCwcdBR0OHREyBgkIMAhNDRwONhEcDDsWHg05CD0LSgQbAgsCURFHFDQOKRMRDhYUQBogGwERUgUGFxoOFgs9DQEFTgA7AxIJJhUgBj0TKxY2EhYXKggCCzMZERIWAQYANBA4FUwCMxsIBkwOEhE1A04EUA8GCTwBPQo8CxwZABEnAwYBUhsUFjgDEg0UGCQEUBILFAIaUgY6BQ==");
    static readonly Hint EnginesOff = new Hint(104,110,"ehAbC34YYgs3EXcSNhMJDpIXTxcsCW0TTwwIDYgQdxhQDzcTWRUxDZIYWQxrFmsaMQiTEnwPTRIkFRoMBwV7HAoOfRwKCWISMA14EAkLTw+NFh8MIhVKCloWfxAxCV4ODQ0bDGwSCQotCCwSfBwtCR0LMgw3Ek4SkhV6D3gbXBEzCS4MRwVgAkMCDhNNFlQPdhQVDwMWjx04HkISaQYaGQ8PcgtfDlQFDQGLHnAJPxcBBy4VYBh6E2YZGwljCxUcPBNHAQ4AAxJnFzADch52BocPVxIRBEkFJRFfCQICLQs6DJEbIhKHAyYBAQkpGBcEKA5xGoEEBBRTFWMcawcsBg==");
    static readonly Hint Request = new Hint(30,191,"Dg4OCUoUMgk4DkgPMRBDC0MUSxNEGUUQFwo5FiEOLxQYDRgQRhEaC0cULgo/EjIVHwYWEEMNLw8wEUsYBQRKEz8LHQsIB0MPGAsJDgMJFg01EwMKHRE0CEsSGA4DCB8MSgo1CUoPFggcBjEPHBIfBxgJQwkeDzIPRhouDToWNw4pCDILPQQYAgoCJBIhFU0OTBMiDjkUOBscHDcRSgVMFysOTQo/DUgESgAyA0cIFhYkBg4UIhcIEwsYIQhECioaOBIWAQYAJBEoFkcCLhwFBhQPSREsA0IEKRA/CDsBKAowCxIaNBwfAwcBTRwMFzADIQ0FGRoEGxMnFE0aAQczBQ==");
    static readonly Hint AutoLand = new Hint(170,70,"Pg4wCk4USQpLFUYQGREzDDwUGRQZCEsRGAsiCw8PNhQODk4QIhNPC00UGgtIEyIVHQdLEB4OCxBHEkoXBgUPFB8MCAwgBzgQTQs9DhgKCg5REwcLQxIICkoTTg40CDQNMwtNCkcQDwkbBwwQNBMYCDMKCAsDEA8QOxkbDkUWIA82BwUKGgQLAlEBGxAgEwENUxEuDDkSQxkiGi4PFwULFjoMLgkLDCQESwAeA1AHFRQxBRASLxUGERkWLQcnCT0YLRAPAQYAGQ8sFDsCAQEeBRkNQw8YAx4ELA5IBzQBDQkDCiQYOhoLAwABVBoSFRsDPQscF0oDGBEvEgkZEgZMBA==");
    static readonly Hint AirRise = new Hint(132,158,"OA0KCTQTIgkfDjgPERAFCyETSBIhBwoRSAkbChsOThI9DE0PCRIyCiUTSgkiEjwUHwZKDxsNTg5GEU0YCQNOF0wKPQohBiMPIwo3DQcJOAw8Ek8ZPRE8CDISRg0jBzgLHAozCT0PCAgcBkUXGBIRBxEJNwlLDgoPTRkQDUYWHg4JCCgLOAQTAgQCJRE/FBgOKBNCDREUPxogGz4QQAUGF08NQAokDUMETAAwAywIIxUJBkATKxYWEhQXUAc0Ci0ZOhEUAQYAKxA2FUMCBQFHBTkOTRAqAz0ERQ8kCDkBDwomCxUZOBsdAwQBUQcVFi4DTQwNGBQEOxIHFAQaQwYoBQ==");
    // Each hint samples both ink and background in a small HUD label. Require two
    // agreeing labels, with a small tolerance for the cockpit projection.
    sealed class Hint {
        readonly int x,y;
        readonly byte[] points;
        readonly int bottom;
        internal Hint(int x,int y,string encoded){this.x=x;this.y=y;points=Convert.FromBase64String(encoded);for(int i=1;i<points.Length;i+=2)bottom=Math.Max(bottom,points[i]);}
        internal bool Matches(byte[] pixels,int rowOffset){
            for(int dy=-5;dy<=5;dy++)for(int dx=-5;dx<=5;dx++){
                int top=y+rowOffset+dy;
                if(top<0||top+bottom>=Height)continue;
                int start=top*Width+x+dx,errors=0;
                for(int i=0;i<points.Length;i+=2){
                    bool lit=pixels[start+points[i+1]*Width+points[i]]>=158;
                    if(lit!=(i<128)&&++errors>18)break;
                }
                if(errors<=18)return true;
            }
            return false;
        }
    }
    internal const int Width=330,Height=260;
    internal static string Classify(Bitmap strip){
        var bits=strip.LockBits(new Rectangle(0,0,Width,Height),ImageLockMode.ReadOnly,PixelFormat.Format24bppRgb);
        var green=new byte[Width*Height];
        try{
            var rgb=new byte[bits.Stride*Height];Marshal.Copy(bits.Scan0,rgb,0,rgb.Length);
            for(int y=0;y<Height;y++)for(int x=0;x<Width;x++)green[y*Width+x]=rgb[y*bits.Stride+x*3+1];
        }finally{strip.UnlockBits(bits);}
        if(AutoLand.Matches(green,0)&&AirRise.Matches(green,0))return "air";
        bool onPad=Request.Matches(green,0);
        foreach(int offset in new[]{0,44,-44,88,-88}){
            if(EnginesOff.Matches(green,offset)&&Power.Matches(green,offset+44))
                return onPad?"ground-idle":"idle-controls";
            if(Power.Matches(green,offset)&&Rise.Matches(green,offset))
                return onPad?"ground-ready":"powered-controls";
        }
        return null;
    }
    internal static Rectangle Region(int width,int height){
        double scale=height/1440.0;
        return new Rectangle((int)Math.Round(width/2.0+890*scale),(int)Math.Round(1120*scale),
            (int)Math.Round(Width*scale),(int)Math.Round(Height*scale));
    }
}
internal sealed class CockpitSequence {
    string channel,confirmed,candidate;
    bool welcomed,sawCockpit;
    internal bool Boarded {get{return sawCockpit;}}
    internal string Contact(DateTime now){
        if(candidate!=confirmed||matches<3||(now-last).TotalSeconds>2||confirmed==null)return null;
        return confirmed.StartsWith("ground-")?"pad":confirmed=="air"?"air":null;
    }
    int matches,risingSamples,descentSamples;
    bool? airborne;
    string frame,seatId;
    double[] seat;
    double lastZ;
    double? padZ;
    DateTime poseAt,departureAt,approachAt;
    bool seatWasStill;
    void FlightState(bool flying,Action<string> cue){
        if(airborne==flying)return;
        bool announce=airborne.HasValue;
        airborne=flying;
        if(flying)departureAt=DateTime.MinValue;else approachAt=DateTime.MinValue;
        padZ=null;risingSamples=0;
        if(announce)cue(flying?"liftoff":"landed");
    }
    internal void Request(string direction,DateTime at){
        if(direction=="landing"){Inbound(at);return;}
        if(direction!="departure"||airborne==true)return;
        departureAt=at;
        if(seatWasStill&&Math.Abs((at-poseAt).TotalSeconds)<=5){airborne=false;padZ=lastZ;}
    }
    internal void Inbound(DateTime at){
        approachAt=at;departureAt=DateTime.MinValue;padZ=null;risingSamples=0;
    }
    internal void Position(string ship,string hangar,string seatInstance,double[] seatPosition,double z,DateTime at,Action<string> cue){
        SelectShip(ship);
        if(String.IsNullOrEmpty(ship)||seatPosition==null||seatPosition.Length!=3||at<=poseAt)return;
        double dt=(at-poseAt).TotalSeconds;
        bool continuous=dt<=6&&frame==hangar&&seatId==seatInstance&&seat!=null;
        if(continuous){
            double displacement=0;
            for(int i=0;i<3;i++)displacement+=Math.Pow(seatPosition[i]-seat[i],2);
            continuous=displacement<=0.36;
        }
        seatWasStill=continuous&&Math.Abs(z-lastZ)<=0.5;
        if(!continuous){padZ=null;risingSamples=descentSamples=0;}
        else if(airborne!=true){
            if(approachAt!=DateTime.MinValue&&at>=approachAt&&(at-approachAt).TotalMinutes<=10&&z<lastZ-0.6)descentSamples++;
            else descentSamples=0;
            if(descentSamples>=2&&airborne==null)FlightState(true,cue);
            bool departure=departureAt!=DateTime.MinValue&&Math.Abs((at-departureAt).TotalSeconds)<=10;
            bool padHint=Contact(at)=="pad"&&approachAt==DateTime.MinValue;
            if(!padZ.HasValue&&Math.Abs(z-lastZ)<=0.5&&(departure||padHint)){
                FlightState(false,cue);padZ=Math.Min(z,lastZ);
            }
            if(padZ.HasValue){
                if(z-padZ.Value>=2&&z>=lastZ-0.35)risingSamples++;else risingSamples=0;
                if(risingSamples>=2){sawCockpit=true;FlightState(true,cue);}
            }
        }
        frame=hangar;seatId=seatInstance;seat=seatPosition;lastZ=z;poseAt=at;
    }
    DateTime last;
    void SelectShip(string ship){
        if(channel==ship)return;
        channel=ship;confirmed=candidate=null;welcomed=sawCockpit=false;matches=0;
        frame=seatId=null;seat=null;padZ=null;airborne=null;risingSamples=0;
        poseAt=departureAt=approachAt=DateTime.MinValue;seatWasStill=false;descentSamples=0;
    }
    internal void Welcome(string ship,Action<string> cue){
        SelectShip(ship);
        if(welcomed||String.IsNullOrEmpty(ship))return;
        welcomed=true;cue("welcome");
    }
    internal void Observe(string ship,string view,DateTime now,Action<string> cue){
        SelectShip(ship);
        if((now-last).TotalSeconds>4){candidate=null;matches=0;confirmed=null;}
        if(String.IsNullOrEmpty(ship)||view==null){candidate=null;matches=0;return;}
        last=now;
        if(view!=candidate){candidate=view;matches=0;}
        if(++matches<3||confirmed==view)return;
        confirmed=view;
        sawCockpit=true;
        // Flight controls reappear during landing manoeuvres on external pads.
        // Only measured movement away from a pad can announce liftoff.
        if(view=="air"&&airborne==null)airborne=true;
        else if(view.StartsWith("ground-"))FlightState(false,cue);
    }
}
