using System;
using System.IO;
using System.Runtime.InteropServices;

// System.Speech pulls PCM from this stream when an explicit input is selected.
internal sealed class LiveSpeechStream : Stream {
    readonly object gate=new object();
    HeldMicrophone capture;
    byte[] chunk=new byte[0];
    int offset;
    internal LiveSpeechStream(string name){capture=new HeldMicrophone(name);}
    public override int Read(byte[] buffer,int index,int count){
        if(count==0)return 0;
        while(true){
            lock(gate){
                if(capture==null)return 0;
                if(offset==chunk.Length){chunk=capture.TakeChunk();offset=0;}
                int size=Math.Min(count,chunk.Length-offset);
                if(size>0){Array.Copy(chunk,offset,buffer,index,size);offset+=size;return size;}
            }
            System.Threading.Thread.Sleep(20);
        }
    }
    protected override void Dispose(bool disposing){
        lock(gate){if(capture!=null){capture.Dispose();capture=null;}}
        base.Dispose(disposing);
    }
    public override bool CanRead{get{return true;}}
    public override bool CanSeek{get{return false;}}
    public override bool CanWrite{get{return false;}}
    public override long Length{get{throw new NotSupportedException();}}
    public override long Position{get{throw new NotSupportedException();}set{throw new NotSupportedException();}}
    public override void Flush(){}
    public override long Seek(long value,SeekOrigin origin){throw new NotSupportedException();}
    public override void SetLength(long value){throw new NotSupportedException();}
    public override void Write(byte[] b,int offset,int count){throw new NotSupportedException();}
}

// The held-key path consumes the recording on release. Continuous listening drains chunks in memory.
internal interface IHoldCapture : IDisposable {
    bool HeardVoice {get;}
    bool SpeechEnded {get;}
    void Drain();
    MemoryStream Finish();
}
internal sealed class SpeechEndpoint {
    int samples,voiced,quiet; double energy,noise=100;
    internal bool HeardVoice {get{return voiced>=6;}}
    internal bool Ended {get{return HeardVoice&&quiet>=55;}}
    internal void Observe(byte[] buffer,int length){
        for(int i=0;i+1<length;i+=2){
            double value=(short)(buffer[i]|buffer[i+1]<<8);
            energy+=value*value;
            if(++samples<320)continue;
            double rms=Math.Sqrt(energy/samples);samples=0;energy=0;
            if(rms>Math.Max(260,noise*2.6)){voiced++;quiet=0;}
            else{quiet++;if(!HeardVoice&&quiet>2)voiced=0;noise=.96*noise+.04*Math.Min(rms,600);}
        }
    }
}
internal sealed class HeldMicrophone : IHoldCapture {
    readonly SpeechEndpoint endpoint=new SpeechEndpoint();
    public bool HeardVoice {get{return endpoint.HeardVoice;}}
    public bool SpeechEnded {get{return endpoint.Ended;}}
    [StructLayout(LayoutKind.Sequential,Pack=2)]
    struct Format { public ushort tag,channels;public uint rate,bytesPerSecond;public ushort alignment,bits,extra; }
    [StructLayout(LayoutKind.Sequential)]
    struct Header { public IntPtr data;public uint size,recorded;public UIntPtr user;public uint flags,loops;public IntPtr next;public UIntPtr reserved; }
    [DllImport("winmm.dll")] static extern uint waveInOpen(out IntPtr device,uint id,ref Format format,IntPtr callback,IntPtr instance,uint flags);
    [DllImport("winmm.dll")] static extern uint waveInPrepareHeader(IntPtr device,IntPtr header,uint size);
    [DllImport("winmm.dll")] static extern uint waveInAddBuffer(IntPtr device,IntPtr header,uint size);
    [DllImport("winmm.dll")] static extern uint waveInStart(IntPtr device);
    [DllImport("winmm.dll")] static extern uint waveInReset(IntPtr device);
    [DllImport("winmm.dll")] static extern uint waveInUnprepareHeader(IntPtr device,IntPtr header,uint size);
    [DllImport("winmm.dll")] static extern uint waveInClose(IntPtr device);
    static readonly uint headerSize=(uint)Marshal.SizeOf(typeof(Header));
    readonly byte[] transfer=new byte[8192];
    readonly IntPtr[] headers=new IntPtr[8],buffers=new IntPtr[8];
    readonly bool[] prepared=new bool[8];
    IntPtr device;
    MemoryStream audio=new MemoryStream();
    int next;
    static void Check(uint code){if(code!=0)throw new InvalidOperationException("Windows microphone (MMRESULT "+code+")");}
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct Caps {
        public ushort manufacturer,product;
        public uint version;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string name;
        public uint formats;
        public ushort channels,reserved;
    }
    [DllImport("winmm.dll")] static extern uint waveInGetNumDevs();
    [DllImport("winmm.dll",CharSet=CharSet.Unicode)] static extern uint waveInGetDevCaps(UIntPtr id,out Caps caps,uint size);
    internal static string[] Devices(){
        var names=new string[waveInGetNumDevs()];
        for(uint i=0;i<names.Length;i++){
            Caps caps;
            if(waveInGetDevCaps((UIntPtr)i,out caps,(uint)Marshal.SizeOf(typeof(Caps)))==0)names[i]=caps.name;
        }
        return names;
    }
    internal HeldMicrophone(string name=null){
        try{
            var format=new Format{tag=1,channels=1,rate=16000,bytesPerSecond=32000,alignment=2,bits=16};
            uint id=UInt32.MaxValue;
            if(!String.IsNullOrEmpty(name)){
                var names=Devices();
                int index=Array.IndexOf(names,name);
                if(index<0||index!=Array.LastIndexOf(names,name))throw new InvalidOperationException("입력 장치를 다시 선택하세요 / Select an available input: "+name);
                id=(uint)index;
            }
            Check(waveInOpen(out device,id,ref format,IntPtr.Zero,IntPtr.Zero,0));
            for(int i=0;i<headers.Length;i++){
                buffers[i]=Marshal.AllocHGlobal(transfer.Length);
                headers[i]=Marshal.AllocHGlobal((int)headerSize);
                Marshal.StructureToPtr(new Header{data=buffers[i],size=(uint)transfer.Length},headers[i],false);
                Check(waveInPrepareHeader(device,headers[i],headerSize));prepared[i]=true;
                Check(waveInAddBuffer(device,headers[i],headerSize));
            }
            Check(waveInStart(device));
        }catch{Dispose();throw;}
    }
    internal byte[] TakeChunk(){
        Drain();var chunk=audio.ToArray();audio.SetLength(0);audio.Position=0;return chunk;
    }
    public void Drain(){ReadBuffers(true);}
    void ReadBuffers(bool requeue){
        for(int count=0;count<headers.Length;count++){
            var header=(Header)Marshal.PtrToStructure(headers[next],typeof(Header));
            if((header.flags&1)==0)break;
            int length=checked((int)header.recorded);
            Marshal.Copy(buffers[next],transfer,0,length);audio.Write(transfer,0,length);endpoint.Observe(transfer,length);
            if(requeue)Check(waveInAddBuffer(device,headers[next],headerSize));
            next=(next+1)%headers.Length;
        }
    }
    public MemoryStream Finish(){
        Check(waveInReset(device));ReadBuffers(false);
        MemoryStream result=audio;result.Position=0;audio=null;Dispose();return result;
    }
    public void Dispose(){
        if(device!=IntPtr.Zero){
            waveInReset(device);
            for(int i=0;i<headers.Length;i++)if(prepared[i])waveInUnprepareHeader(device,headers[i],headerSize);
            waveInClose(device);device=IntPtr.Zero;
        }
        for(int i=0;i<headers.Length;i++){
            if(headers[i]!=IntPtr.Zero){Marshal.FreeHGlobal(headers[i]);headers[i]=IntPtr.Zero;}
            if(buffers[i]!=IntPtr.Zero){Marshal.FreeHGlobal(buffers[i]);buffers[i]=IntPtr.Zero;}
        }
        if(audio!=null){audio.Dispose();audio=null;}
    }
}
