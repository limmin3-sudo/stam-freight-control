"""Install the recording pack into the web dialogue catalogue and Windows WAV bank."""
import csv
import json
import shutil
import subprocess
from locale_batch import ROOT,PACK,record_id,write_json
from mixed import mixed_line

def install():
    src=ROOT/"apps/control-room/src"
    native=ROOT/"desktop/voices/flight-ko"
    fixed=json.loads((ROOT/"tools/voiceover/overlay-ko.json").read_text())
    cue_keys={(role,text):cue for cue,roles in fixed["cues"].items() for role,text in roles.items()}
    ko_idx=json.loads((native/"index.json").read_text())
    indices={"ko":ko_idx,"en":{},"mix":{}}
    web=[]
    with (ROOT/"tools/voiceover/preview/대사목록.tsv").open() as data:
        for section,role,ko,en,status in list(csv.reader(data,delimiter="\t"))[1:]:
            for lang,text in (("en",en),("ko",ko),("mix",mixed_line(ko))):
                if lang=="mix" and text==ko or lang=="ko" and status!="필요":continue
                source=PACK/lang/(record_id(role,text)+".mp3")
                if not source.is_file():raise FileNotFoundError(source)
                if section.startswith("오버레이"):
                    key=cue_keys.get((role,ko),en if lang=="en" else ko)
                    wav=source.with_suffix(".wav").name
                    dest=native/wav
                    if not dest.exists():
                        subprocess.run(["ffmpeg","-v","error","-y","-i",str(source),"-ar","24000","-ac","1","-c:a","pcm_s16le",str(dest)],check=True)
                    indices[lang].setdefault(key,{})[role]=wav
                elif section!="소개영상 내레이션":
                    folder=src/"assets/voiceover-localized";folder.mkdir(exist_ok=True)
                    shutil.copyfile(source,folder/source.name)
                    web.append(dict(locale=lang,speaker=role,text=en if lang=="en" else ko,file=source.name))
    # The web partner can answer these same help questions without an API call.
    for section,role,ko,en,status in list(csv.reader((ROOT/"tools/voiceover/preview/대사목록.tsv").open(),delimiter="\t"))[1:]:
        if section!="오버레이 기본 도움말":continue
        for lang,text in (("en",en),("ko",ko)):
            name=record_id(role,text)+".mp3"
            dest=src/"assets/voiceover-localized"/name
            original=PACK/lang/name
            if original.exists():
                shutil.copyfile(original,dest)
            elif not dest.exists():
                wav=native/ko_idx[ko][role]
                subprocess.run(["ffmpeg","-v","error","-y","-i",str(wav),"-c:a","libmp3lame","-q:a","2",str(dest)],check=True)
            web.append(dict(locale=lang,speaker=role,text=text,file=name))
    write_json(src/"voiceover-localized.json",web)
    write_json(native/"index.json",ko_idx)
    write_json(native/"index-en.json",indices["en"])
    write_json(native/"index-mix.json",{k:{**v,**indices["mix"].get(k,{})} for k,v in ko_idx.items()})

if __name__=="__main__":install()
