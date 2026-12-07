using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal enum HudView { Unknown, Gameplay, Coordinates, EmptyConsole, BusyConsole }
internal enum HudStep { None, Open, Type, Close }
internal sealed class HudSequence {
    int missing,phase;
    DateTime since;
    internal void Reset(){missing=phase=0;}
    internal bool NeedsScreenCheck(bool recentFix){
        // The HUD can already be readable behind the console we are about to close.
        if(!recentFix||phase==1||phase==2)return true;
        Reset();return false;
    }
    internal void Interrupt(){missing=0;if(phase==1||phase==2)phase=3;}
    internal HudStep Observe(HudView view,DateTime now,bool idle){
        if(view==HudView.Coordinates){Reset();return HudStep.None;}
        if(phase==3)return HudStep.None;
        if(phase==0){
            if(view!=HudView.Gameplay||!idle){missing=0;return HudStep.None;}
            if(++missing<3)return HudStep.None;
            phase=1;since=now;return HudStep.Open;
        }
        if((now-since).TotalSeconds>5||view==HudView.BusyConsole){Interrupt();return HudStep.None;}
        if(view!=HudView.EmptyConsole||!idle)return HudStep.None;
        if(phase==1){phase=2;since=now;return HudStep.Type;}
        if((now-since).TotalSeconds<1)return HudStep.None;
        phase=3;return HudStep.Close;
    }
}

internal static class HudPixels {
    // The actual LIVE console has an empty > prompt immediately above the panel edge.
    // The debug HUD instead prints the same small "Zone:" glyphs on several rows.
    static readonly string[] zone={"#####............................","...##............................","...#....####...####....####.....#","..#....##..##..#..#...#...#.....#","..#....#....#..#..#...#####......",".#.....#....#..#..#...#..........","#......##..#...#..#...#.........#","#####...####...#..#....####.....#"};
    static int Light(Color c){return Math.Min(c.R,Math.Min(c.G,c.B));}
    static HudView ConsoleView(Bitmap left){
        for(int y=12;y<left.Height-12;y++)for(int x=7;x<19;x++){
            // Bright tips separated by a dark middle on the left; the arrow points right.
            if(Light(left.GetPixel(x,y))<155||Light(left.GetPixel(x,y+6))<145||
               Light(left.GetPixel(x+6,y+3))<130||Light(left.GetPixel(x,y+3))>95)continue;
            int leading=0;
            for(int k=1;k<=4;k++)if(Light(left.GetPixel(x-k,y+2))<90)leading++;
            if(leading<3)continue;
            // A separate line of console output must be visible directly above the prompt.
            int letters=0;
            for(int j=y-12;j<y-6;j++)for(int i=21;i<150;i++)if(Light(left.GetPixel(i,j))>155)letters++;
            if(letters<15)continue;
            // Inspect the input line after the prompt, including the first character.
            for(int j=y-3;j<=y+8;j++)for(int i=x+9;i<left.Width;i++){
                if(Light(left.GetPixel(i,j))>142)return HudView.BusyConsole;
            }
            return HudView.EmptyConsole;
        }
        return HudView.Unknown;
    }
    internal static HudView Read(Bitmap upper,Bitmap prompt,Bitmap hud,bool basic=false){
        var console=ConsoleView(prompt);
        if(console!=HudView.Unknown)return console;
        int matches=0,bands=0;
        bool prevBand=false;
        for(int y=0;y<upper.Height-8;y++){
            int count=0;
            for(int x=upper.Width-220;x<upper.Width-6;x+=2)if(Light(upper.GetPixel(x,y))>150)count++;
            bool band=count>13;
            if(band&&!prevBand)bands++;
            prevBand=band;
            if(band)for(int x=2;x<upper.Width-34;x++){
                if(Light(upper.GetPixel(x,y))<145||Light(upper.GetPixel(x+4,y))<145||Light(upper.GetPixel(x+2,y+3))<115)continue;
                int err=0;
                for(int j=0;j<8&&err<23;j++)for(int i=0;i<33;i++){
                    if((zone[j][i]=='#')!=(Light(upper.GetPixel(x+i,y+j))>=145))err++;
                }
                if(err<23){matches++;y+=7;break;}
            }
            if(matches>=2)return HudView.Coordinates;
        }
        if(matches!=0||bands>=5&&!basic)return HudView.Unknown;
        // A lit HUD and a rendered scene are required before treating the upper corner as empty.
        int color=0,dark=0,lit=0;
        for(int y=0;y<hud.Height;y+=3)for(int x=0;x<hud.Width;x+=3){
            var c=hud.GetPixel(x,y);
            if(c.B>155&&c.G>125&&c.B-c.R>35)color++;
            if(c.R+c.G+c.B<145)dark++;
            if(c.R+c.G+c.B>245)lit++;
        }
        return color>=25&&dark>=50&&lit>=100?HudView.Gameplay:HudView.Unknown;
    }
    internal static Rectangle[] Regions(int w,int h){
        return new[]{new Rectangle(w-720,0,720,84),new Rectangle(0,(int)(h*.4)-39,520,52),
            new Rectangle(w/2-Math.Min(w/2,1350),h*4/5,Math.Min(w,2700),h/5)};
    }
    [StructLayout(LayoutKind.Sequential)] struct R { public int x,y,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct LastInput {public uint size,tick;}
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput last);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd,out R rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd,ref Point p);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    internal static bool IsLive(IntPtr w,string log){
        if(w==IntPtr.Zero||!Path.IsPathRooted(log)||!String.Equals(Path.GetFileName(log),"Game.log",StringComparison.OrdinalIgnoreCase))return false;
        var root=Path.GetDirectoryName(log);
        if(!String.Equals(Path.GetFileName(root),"LIVE",StringComparison.OrdinalIgnoreCase))return false;
        int pid;GetWindowThreadProcessId(w,out pid);
        var handle=OpenProcess(0x1000,false,pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if(handle==IntPtr.Zero)return false;
        try{
            var path=new System.Text.StringBuilder(2048);int size=path.Capacity;
            return QueryFullProcessImageName(handle,0,path,ref size)&&String.Equals(path.ToString(),Path.Combine(root,"Bin64","StarCitizen.exe"),StringComparison.OrdinalIgnoreCase);
        }finally{CloseHandle(handle);}
    }
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process,int flags,System.Text.StringBuilder path,ref int size);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    internal static bool Idle(int ms){
        var last=new LastInput{size=8};
        if(!GetLastInputInfo(ref last)||unchecked((uint)Environment.TickCount-last.tick)<=ms)return false;
        for(int key=1;key<255;key++)if(GetAsyncKeyState(key)<0)return false;
        return true;
    }
    internal static string CockpitView(IntPtr hwnd){
        var old=SetThreadDpiAwarenessContext(new IntPtr(-4));
        try{
            R rect;Point origin=Point.Empty;
            if(!GetClientRect(hwnd,out rect)||!ClientToScreen(hwnd,ref origin)||rect.bottom<600)return null;
            var r=CockpitHints.Region(rect.right,rect.bottom);
            if(r.Left<0||r.Right>rect.right||r.Bottom>rect.bottom)return null;
            r.Offset(origin);
            foreach(int x in new[]{r.Left+1,r.Right-2})foreach(int y in new[]{r.Top+1,r.Bottom-2})
                if(GetAncestor(WindowFromPoint(new Point(x,y)),2)!=hwnd)return null;
            using(var raw=new Bitmap(r.Width,r.Height)){
                using(var g=Graphics.FromImage(raw))g.CopyFromScreen(r.Location,Point.Empty,r.Size);
                if(NavKeys.GetForegroundWindow()!=hwnd)return null;
                using(var strip=new Bitmap(CockpitHints.Width,CockpitHints.Height,System.Drawing.Imaging.PixelFormat.Format24bppRgb)){
                    using(var g=Graphics.FromImage(strip))g.DrawImage(raw,new Rectangle(Point.Empty,strip.Size));
                    return CockpitHints.Classify(strip);
                }
            }
        }finally{if(old!=IntPtr.Zero)SetThreadDpiAwarenessContext(old);}
    }
    internal static byte[] CoordinatePixels(IntPtr hwnd,bool full,out byte[] planetRows){
        planetRows=null;
        const int width=720;
        int height=full?294:64;
        var old=SetThreadDpiAwarenessContext(new IntPtr(-4));
        try{
            R rect;Point source=Point.Empty;
            if(!GetClientRect(hwnd,out rect)||rect.right<900||rect.bottom<600||!ClientToScreen(hwnd,ref source))return null;
            source.X+=rect.right-width;
            if(!full)source.Y+=6;
            foreach(int x in new[]{1,width/2,width-2})foreach(int y in new[]{1,height/2,height-2})
                if(GetAncestor(WindowFromPoint(new Point(source.X+x,source.Y+y)),2)!=hwnd)return null;
            var format=System.Drawing.Imaging.PixelFormat.Format24bppRgb;
            using(var image=new Bitmap(width,height,format)){
                using(var g=Graphics.FromImage(image))g.CopyFromScreen(source,Point.Empty,image.Size);
                if(NavKeys.GetForegroundWindow()!=hwnd)return null;
                var data=image.LockBits(new Rectangle(0,0,width,height),System.Drawing.Imaging.ImageLockMode.ReadOnly,format);
                try{
                    var rgb=new byte[data.Stride*height];Marshal.Copy(data.Scan0,rgb,0,rgb.Length);
                    var gray=new byte[width*height];int light=0;
                    for(int y=0;y<height;y++)for(int x=0;x<width;x++){
                        int i=y*data.Stride+3*x;
                        byte v=Math.Min(rgb[i],Math.Min(rgb[i+1],rgb[i+2]));gray[y*width+x]=v;
                        if(v>145)light++;
                    }
                    if(light<100)return null;
                    if(!full)return gray;
                    var coordinates=new byte[96*width];
                    planetRows=new byte[(height-144)*width];
                    Buffer.BlockCopy(gray,0,coordinates,0,coordinates.Length);
                    Buffer.BlockCopy(gray,144*width,planetRows,0,planetRows.Length);
                    return coordinates;
                }finally{image.UnlockBits(data);}
            }
        }finally{if(old!=IntPtr.Zero)SetThreadDpiAwarenessContext(old);}
    }
    internal static byte[] MapLegPixels(IntPtr hwnd){
        var old=SetThreadDpiAwarenessContext(new IntPtr(-4));
        try{
            R rect;Point origin=Point.Empty;
            if(!GetClientRect(hwnd,out rect)||!ClientToScreen(hwnd,ref origin))return null;
            double scale=Math.Min(rect.bottom/1440.0,rect.right/2560.0);
            if(scale<.45)return null;
            var pos=new Point(origin.X+rect.right/2+(int)Math.Round(558*scale),origin.Y+rect.bottom/2-(int)Math.Round(78*scale));
            var size=new Size((int)Math.Round(330*scale),(int)Math.Round(60*scale));
            if(GetAncestor(WindowFromPoint(pos),2)!=hwnd||GetAncestor(WindowFromPoint(new Point(pos.X+size.Width-1,pos.Y+size.Height-1)),2)!=hwnd)return null;
            using(var crop=new Bitmap(size.Width,size.Height)){
                using(var g=Graphics.FromImage(crop))g.CopyFromScreen(pos,Point.Empty,size);
                using(var row=new Bitmap(crop,330,60)){
                    foreach(var point in new[]{new Point(4,8),new Point(322,7),new Point(202,28)}){
                        var c=row.GetPixel(point.X,point.Y);
                        if(c.B<40||c.B>130||c.B-c.R<20||c.G<=c.R)return null;
                    }
                    byte[] pixels=new byte[330*60];
                    for(int y=0;y<60;y++)for(int x=0;x<330;x++)pixels[y*330+x]=row.GetPixel(x,y).B;
                    return NavKeys.GetForegroundWindow()==hwnd?pixels:null;
                }
            }
        }finally{if(old!=IntPtr.Zero)SetThreadDpiAwarenessContext(old);}
    }
    internal static HudView Capture(IntPtr hwnd,bool basic=false){
        R r;Point origin=Point.Empty;var old=SetThreadDpiAwarenessContext(new IntPtr(-4));
        var pieces=new Bitmap[3];
        try{
            if(!GetClientRect(hwnd,out r)||!ClientToScreen(hwnd,ref origin)||r.right<900||r.bottom<600)return HudView.Unknown;
            var regions=Regions(r.right,r.bottom);
            for(int i=0;i<regions.Length;i++){
                var region=regions[i];var source=new Point(origin.X+region.X,origin.Y+region.Y);
                if(GetAncestor(WindowFromPoint(new Point(source.X+region.Width/2,source.Y+region.Height/2)),2)!=hwnd)return HudView.Unknown;
                pieces[i]=new Bitmap(region.Width,region.Height);
                using(var g=Graphics.FromImage(pieces[i]))g.CopyFromScreen(source,Point.Empty,region.Size);
            }
            return NavKeys.GetForegroundWindow()==hwnd?Read(pieces[0],pieces[1],pieces[2],basic):HudView.Unknown;
        }finally{foreach(var b in pieces)if(b!=null)b.Dispose();if(old!=IntPtr.Zero)SetThreadDpiAwarenessContext(old);}
    }
}
