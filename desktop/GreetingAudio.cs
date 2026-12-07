using System;
using System.IO;
using System.Text;

// Join pre-recorded PCM clips into a single playback so another cue cannot split the greeting.
internal static class GreetingAudio {
    internal static string Recording(string directory,string nameClip){
        if(String.IsNullOrEmpty(nameClip))return null;
        var file=Path.Combine(directory,"greetings",nameClip+".wav");
        return File.Exists(file)?file:null;
    }
    internal static byte[] Assemble(string directory,string nameClip,bool english){
        if(String.IsNullOrEmpty(nameClip))return null;
        string[] parts=english?new[]{"welcome-prefix","names/"+nameClip}:new[]{"welcome-prefix","names/"+nameClip,"welcome-suffix"};
        return Join(directory,parts);
    }
    internal static byte[] Join(string directory,System.Collections.Generic.IEnumerable<string> parts){
        using(var samples=new MemoryStream()){
            int sampleRate=0;
            foreach(string part in parts){
                var file=Path.Combine(directory,part+".wav");
                if(!File.Exists(file))return null;
                using(var reader=new BinaryReader(File.OpenRead(file))){
                    if(reader.BaseStream.Length<44||reader.BaseStream.Length>4000000||reader.ReadUInt32()!=0x46464952)return null;
                    reader.ReadUInt32();
                    if(reader.ReadUInt32()!=0x45564157)return null;
                    bool format=false,added=false;
                    while(reader.BaseStream.Position+8<=reader.BaseStream.Length){
                        uint type=reader.ReadUInt32(),size=reader.ReadUInt32();
                        long end=reader.BaseStream.Position+size;
                        if(end>reader.BaseStream.Length)return null;
                        if(type==0x20746d66){
                            if(size<16||reader.ReadUInt16()!=1||reader.ReadUInt16()!=1)return null;
                            int rate=reader.ReadInt32();
                            if(rate<8000||rate>96000||(sampleRate!=0&&rate!=sampleRate)||reader.ReadInt32()!=rate*2||
                                reader.ReadUInt16()!=2||reader.ReadUInt16()!=16)return null;
                            sampleRate=rate;format=true;
                        }else if(type==0x61746164){
                            if(!format||size==0||size%2!=0)return null;
                            if(samples.Length>0){byte[] gap=new byte[(sampleRate/14)*2];samples.Write(gap,0,gap.Length);}
                            byte[] data=reader.ReadBytes((int)size);samples.Write(data,0,data.Length);added=true;break;
                        }
                        reader.BaseStream.Position=end+(size%2);
                    }
                    if(!added)return null;
                }
            }
            using(var output=new MemoryStream())
            using(var writer=new BinaryWriter(output,Encoding.ASCII)){
                writer.Write(0x46464952);writer.Write(36+(int)samples.Length);writer.Write(0x45564157);
                writer.Write(0x20746d66);writer.Write(16);writer.Write((short)1);writer.Write((short)1);
                writer.Write(sampleRate);writer.Write(sampleRate*2);writer.Write((short)2);writer.Write((short)16);
                writer.Write(0x61746164);writer.Write((int)samples.Length);samples.WriteTo(output);return output.ToArray();
            }
        }
    }
}

