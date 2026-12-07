using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;

internal sealed class NavigationMast : TableLayoutPanel {
    Bitmap material;int widthClass;
    public NavigationMast(){DoubleBuffered=true;SetStyle(ControlStyles.ResizeRedraw,true);}
    protected override void OnPaintBackground(PaintEventArgs e){
        int width=Width<=760?620:Width<=1350?960:1920;
        if(material==null||widthClass!=width){
            var path=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","theme","web-mast-"+width+".png");
            using(var src=Image.FromFile(path)){
                if(material!=null)material.Dispose();material=new Bitmap(src);widthClass=width;
            }
        }
        int cap=Math.Min(220,Width);
        e.Graphics.DrawImage(material,new Rectangle(0,0,cap,Height),new Rectangle(0,0,cap,64),GraphicsUnit.Pixel);
        if(Width>cap)e.Graphics.DrawImage(material,new Rectangle(cap,0,Width-cap,Height),new Rectangle(cap,0,material.Width-cap,64),GraphicsUnit.Pixel);
    }
    protected override void Dispose(bool disposing){if(disposing&&material!=null)material.Dispose();base.Dispose(disposing);}
}
internal static class NavigationButtonSkin {
    static readonly Bitmap graphite=Read("graphite"), gold=Read("selected");
    static Bitmap Read(string name){
        using(var source=Image.FromFile(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","theme","web-key-"+name+".png")))return new Bitmap(source);
    }
    internal static GraphicsPath Outline(Size size){
        int w=size.Width,h=size.Height,cut=Math.Min(9,Math.Min(w,h)/3);
        var shape=new GraphicsPath();shape.AddPolygon(new[]{new Point(0,0),new Point(w-cut,0),new Point(w,cut),new Point(w,h),new Point(cut,h),new Point(0,h-cut)});
        return shape;
    }
    internal static Bitmap Frame(Size size,bool selected){
        var src=selected?gold:graphite;
        var image=new Bitmap(size.Width,size.Height);
        // Stretch the face while keeping the web's 9px cuts and bevels at native size.
        int x=Math.Min(10,size.Width/3),y=Math.Min(10,size.Height/3);
        int[] sx={0,10,src.Width-10,src.Width},sy={0,10,src.Height-10,src.Height};
        int[] dx={0,x,size.Width-x,size.Width},dy={0,y,size.Height-y,size.Height};
        using(var g=Graphics.FromImage(image)){
            using(var outline=Outline(size)){
                g.SetClip(outline);
            }
            g.InterpolationMode=InterpolationMode.NearestNeighbor;g.PixelOffsetMode=PixelOffsetMode.Half;
            for(int j=0;j<3;j++)for(int i=0;i<3;i++)
                g.DrawImage(src,Rectangle.FromLTRB(dx[i],dy[j],dx[i+1],dy[j+1]),Rectangle.FromLTRB(sx[i],sy[j],sx[i+1],sy[j+1]),GraphicsUnit.Pixel);
        }
        return image;
    }
    internal static void Paint(Graphics g,Bitmap frame,Rectangle r,float hover,bool down,bool selected){
        // The same raised graphite and latched gold materials used by the web console.
        float brightness=down?.96f:1f+.16f*hover;
        if(down)r.Offset(0,1);
        using(var image=new ImageAttributes()){
            var matrix=new ColorMatrix();
            matrix.Matrix00=matrix.Matrix11=matrix.Matrix22=brightness;
            image.SetColorMatrix(matrix);
            g.DrawImage(frame,r,0,0,frame.Width,frame.Height,GraphicsUnit.Pixel,image);
        }
        if(!down&&hover<=0)return;
        var state=g.Save();g.TranslateTransform(r.X,r.Y);
        using(var outline=Outline(r.Size)){
            g.SetClip(outline);
            if(down){
                using(var inset=new LinearGradientBrush(new Rectangle(0,0,r.Width,8),Color.FromArgb(180,7,9,10),Color.Transparent,90f))
                    g.FillRectangle(inset,0,0,r.Width,8);
                using(var edge=new Pen(Color.FromArgb(164,132,102,58),2))g.DrawLine(edge,2,r.Height-3,r.Width-3,r.Height-3);
            }else{
                using(var warm=new SolidBrush(Color.FromArgb((int)(40*hover),220,175,100)))g.FillPath(warm,outline);
                using(var rim=new Pen(Color.FromArgb((int)(240*hover),230,199,129),3))g.DrawPath(rim,outline);
            }
        }
        g.Restore(state);
    }
}
