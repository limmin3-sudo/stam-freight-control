using System;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;

internal sealed class GameAnswerToast : Form {
    readonly Label title=new Label();
    readonly Label answer=new Label();
    readonly Timer timer=new Timer{Interval=250};
    DateTime expires;
    IntPtr game;

    [StructLayout(LayoutKind.Sequential)]
    struct ClientRect {internal int left,top,right,bottom;}
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd,out ClientRect bounds);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd,ref Point point);

    internal GameAnswerToast(){
        AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;
        ShowInTaskbar=false;Opacity=.97;BackColor=DeckTheme.Housing;
        title.Font=HoloFonts.At(11,true);title.ForeColor=FlightChart.Gold;
        answer.Font=HoloFonts.At(14);answer.ForeColor=DeckTheme.Ink;
        answer.UseMnemonic=false;title.UseMnemonic=false;answer.AutoEllipsis=true;
        Controls.Add(title);Controls.Add(answer);
        timer.Tick+=(s,e)=>{if(DateTime.UtcNow>=expires||NavKeys.GetForegroundWindow()!=game)Hide();};
        VisibleChanged+=(s,e)=>{if(!Disposing&&!IsDisposed)timer.Enabled=Visible;};
    }
    protected override bool ShowWithoutActivation {get{return true;}}
    protected override CreateParams CreateParams {get{
        var p=base.CreateParams;
        // Tool window, layered, click-through and never the keyboard target.
        p.ExStyle|=0x8|0x80|0x80000|0x20|0x08000000;
        return p;
    }}
    internal void Present(IntPtr window,string text,bool english,Rectangle dock){
        ClientRect client;Point origin=Point.Empty;
        if(!GetClientRect(window,out client)||!ClientToScreen(window,ref origin))return;
        var bounds=Rectangle.Intersect(new Rectangle(origin,new Size(client.right-client.left,client.bottom-client.top)),Screen.FromHandle(window).Bounds);
        if(bounds.Width<160||bounds.Height<100)return;
        game=window;title.Text=english?"STAM  /  ANSWER":"STAM  /  답변";answer.Text=text;
        int gap=Math.Max(8,answer.Font.Height/2);
        int width=Math.Min(bounds.Width-2*gap,Math.Max(360,Math.Min(bounds.Width/2,answer.Font.Height*36)));
        int contentWidth=width-4*gap;
        int measured=TextRenderer.MeasureText(text,answer.Font,new Size(contentWidth,Int32.MaxValue),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix|TextFormatFlags.TextBoxControl).Height;
        int height=Math.Min(bounds.Height/2,Math.Max(1,measured)+title.Font.Height+4*gap);
        int left=bounds.Left+(bounds.Width-width)/2,top=bounds.Top+bounds.Height/6;
        if(bounds.IntersectsWith(dock)){
            left=Math.Max(bounds.Left+gap,Math.Min(dock.Right-width,bounds.Right-width-gap));
            top=dock.Top-height-gap>=bounds.Top+gap?dock.Top-height-gap:dock.Bottom+gap;
        }
        Bounds=new Rectangle(left,Math.Max(bounds.Top+gap,Math.Min(top,bounds.Bottom-height-gap)),width,height);
        title.SetBounds(2*gap,gap,contentWidth,title.Font.Height+gap/2);
        int y=title.Bottom+gap/2;
        answer.SetBounds(2*gap,y,contentWidth,height-y-gap);
        expires=DateTime.UtcNow.AddSeconds(Math.Min(30,Math.Max(8,4+text.Length/(english?12.0:7.0))));
        if(!Visible)Show();
        Invalidate();
    }
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);
        using(var edge=new Pen(Color.FromArgb(121,105,73)))e.Graphics.DrawRectangle(edge,0,0,ClientSize.Width-1,ClientSize.Height-1);
        using(var brush=new SolidBrush(FlightChart.Gold))e.Graphics.FillRectangle(brush,0,0,3,ClientSize.Height);
    }
    protected override void Dispose(bool disposing){if(disposing)timer.Dispose();base.Dispose(disposing);}
}

