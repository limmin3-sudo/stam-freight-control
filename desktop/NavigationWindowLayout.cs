using System;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Windows.Forms;

internal sealed partial class BridgeWindow {
    string PlacementFile {get{return Path.Combine(Path.GetDirectoryName(settings),"navigation-window.txt");}}
    internal static Rectangle HalfWindow(Rectangle work,int minWidth,bool right){
        int width=Math.Min(work.Width,Math.Max(minWidth,work.Width/2));
        return new Rectangle(right?work.Right-width:work.Left,work.Top,width,work.Height);
    }
    void SetHalf(bool right){
        var screen=Screen.FromControl(this);
        WindowState=FormWindowState.Normal;Bounds=HalfWindow(screen.WorkingArea,MinimumSize.Width,right);
        SavePlacement();
    }
    void ToggleDeckSize(){
        if(WindowState==FormWindowState.Maximized)WindowState=FormWindowState.Normal;
        else WindowState=FormWindowState.Maximized;
        SavePlacement();
    }
    void InitialPlacement(){
        StartPosition=FormStartPosition.Manual;
        var screen=Screen.AllScreens.FirstOrDefault(s=>!s.Primary)??Screen.PrimaryScreen;
        var work=screen.WorkingArea;
        if(!preview&&File.Exists(PlacementFile))try{
            var lines=File.ReadAllLines(PlacementFile);
            var saved=lines.Length==6?Screen.AllScreens.FirstOrDefault(s=>s.DeviceName==lines[0]):null;
            if(saved!=null){
                work=saved.WorkingArea;
                var v=lines.Skip(1).Take(4).Select(x=>Int32.Parse(x,CultureInfo.InvariantCulture)).ToArray();
                int width=Math.Min(work.Width,Math.Max(MinimumSize.Width,v[2])),height=Math.Min(work.Height,Math.Max(MinimumSize.Height,v[3]));
                Bounds=new Rectangle(work.Left+Math.Max(0,Math.Min(v[0],work.Width-width)),work.Top+Math.Max(0,Math.Min(v[1],work.Height-height)),width,height);
                if(lines[5]=="max")WindowState=FormWindowState.Maximized;
                return;
            }
        }catch(IOException){}catch(UnauthorizedAccessException){}catch(FormatException){}catch(OverflowException){}
        Bounds=HalfWindow(work,MinimumSize.Width,true);
    }
    void SavePlacement(){
        if(preview||WindowState==FormWindowState.Minimized)return;
        var box=WindowState==FormWindowState.Maximized?RestoreBounds:Bounds;
        if(box.IsEmpty)return;
        var screen=Screen.FromRectangle(box);var work=screen.WorkingArea;
        try{Directory.CreateDirectory(Path.GetDirectoryName(settings));
            File.WriteAllLines(PlacementFile,new[]{screen.DeviceName,(box.Left-work.Left).ToString(),(box.Top-work.Top).ToString(),box.Width.ToString(),box.Height.ToString(),WindowState==FormWindowState.Maximized?"max":"normal"});
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    void PlacementMenu(Button anchor){
        var menu=new ContextMenuStrip();
        menu.Items.Add(T("오른쪽 절반","Right half"),null,(s,e)=>SetHalf(true));
        menu.Items.Add(T("왼쪽 절반","Left half"),null,(s,e)=>SetHalf(false));
        menu.Items.Add(T("최대화","Maximize"),null,(s,e)=>{WindowState=FormWindowState.Maximized;SavePlacement();});
        menu.Closed+=(s,e)=>BeginInvoke((Action)(()=>menu.Dispose()));menu.Show(anchor,new Point(0,anchor.Height));
    }
}
