"""Produce missing localized partner lines in an isolated, resumable recording pack."""
import csv
from mixed import mixed_line
import hashlib
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / "tools/voiceover/recordings"
ROLES = {"guide":"8UOAblmq3FdiH8DnPhBZ", "operator":"XH0FaarCb1WYW3Hvt5lv",
         "navigator":"k3flLXtrn1B0p6HGXBRK", "professor":"xlipU42cvjuzjgNJqjPq",
         "desk":"EXAVITQu4vr4xnSDxMaL"}
DESIGNS = {
    "broker": ("STAM Ling Broker", "A Korean woman around thirty with a clear, lightly textured mid-register speaking voice. A composed, perceptive market broker who speaks standard Seoul Korean fluently. Crisp numbers, quick conversational pacing, warm dry wit. Close studio microphone.",
               "함장님, 어느 행성계로 가실 생각이세요? 사겠다는 연락은 아침에 받았어요. 다만 그쪽 창고에 아직 자리가 있는지부터 확인하죠. 잠깐만요, 방금 답이 왔네요. 이번에는 절반만 싣는 편이 낫겠어요. 돌아올 때 실을 짐도 있거든요."),
    "senior": ("STAM Senior Trade Officer", "A Korean man in his early fifties, experienced and approachable. Warm resonant lower register, easy conversational Seoul Korean, a small smile audible in his voice. He explains a trade calmly to a younger colleague. Natural pacing, clean studio recording.",
               "어서 와요, 함장님. 이번 장사는 가까운 데부터 시작해 봅시다. 배에 얼마나 실을 수 있는지 보고, 돌아오는 길에 들를 항구도 하나 골라 두죠. 나도 첫날엔 빈 배로 돌아왔어요. 자, 여기 앉아서 시세를 같이 봅시다. 커피도 한 잔 드릴까요?"),
}

class ServiceError(Exception):
    pass

def api(path, body=None):
    request = Request("https://api.elevenlabs.io" + path,
                      data=None if body is None else json.dumps(body).encode(),
                      headers={"xi-api-key":os.environ["ELEVENLABS_API_KEY"],"Content-Type":"application/json"})
    try:
        with urlopen(request, timeout=90) as response:
            if response.headers.get_content_type()=="application/json":
                return json.load(response)
            audio=response.read()
            if response.headers.get_content_type()!="audio/mpeg" or len(audio)<1000:
                raise ServiceError("Invalid synthesis response")
            return audio
    except HTTPError as error:
        try:
            detail=json.load(error).get("detail")
            message=detail.get("status","") if isinstance(detail,dict) else ""
        except ValueError:
            message=""
        raise ServiceError(f"{path.split('?')[0]} HTTP {error.code} {message}") from None

def record_id(role, text):
    return hashlib.sha256((role+"\n"+text).encode()).hexdigest()[:16]

def write_json(path,data):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n")
    tmp.replace(path)

def assign_voice(role, saved):
    name,description,text=DESIGNS[role]
    if role in saved:
        return saved[role]
    try:
        search=api("/v2/voices?"+urlencode({"search":name,"page_size":20}))
    except ServiceError as error:
        if "missing_permissions" not in str(error):
            raise
        # Some recording keys can design voices but cannot browse the library.
        search={"voices":[]}

    existing=next((v for v in search["voices"] if v["name"]==name),None)
    if existing:
        return existing["voice_id"]
    preview=api("/v1/text-to-voice/design",{"voice_description":description,"text":text,"seed":826350})
    sample=preview["previews"][0]["generated_voice_id"]
    return api("/v1/text-to-voice",{"voice_name":name,"voice_description":description,
                                    "generated_voice_id":sample})["voice_id"]

def main():
    PACK.mkdir(exist_ok=True)
    config=PACK/"roles.json"
    saved=json.loads(config.read_text()) if config.exists() else {}
    failures=[]
    for role in DESIGNS:
        try:
            saved[role]=assign_voice(role,saved)
            write_json(config,saved)
        except ServiceError as error:
            failures.append(f"{role}: {error}")
    voices={**ROLES,**saved}
    rows=list(csv.reader((ROOT/"tools/voiceover/preview/대사목록.tsv").open(),delimiter="\t"))[1:]
    lines={}
    for section,role,ko,en,status in rows:
        lines["en",role,en]=None
        mixed=mixed_line(ko)
        if mixed!=ko:
            lines["mix",role,mixed]=None
        if status=="필요":
            lines["ko",role,ko]=None
    extras=ROOT/"tools/voiceover/film-lines.tsv"
    if extras.is_file():
        for row in csv.DictReader(extras.open(),delimiter="\t"):
            lines["en",row["role"],row["en"]]=None
            # The trailer already contains its approved Korean ElevenLabs narration.
            if row["scene"]!="intro":
                lines["ko",row["role"],row["ko"]]=None
    if sum(len(text) for lang,role,text in lines)>24000:
        raise SystemExit("Recording batch exceeds its planned text budget")
    unavailable=set()
    for lang,role,text in lines:
        if role not in voices or role in unavailable:
            continue
        folder=PACK/lang
        folder.mkdir(exist_ok=True)
        path=folder/(record_id(role,text)+".mp3")
        if path.exists():
            continue
        try:
            audio=api("/v1/text-to-speech/"+voices[role]+"?output_format=mp3_44100_128",
                      {"text":text,"language_code":"ko" if lang=="mix" else lang,"model_id":"eleven_multilingual_v2"})
        except ServiceError as error:
            failures.append(f"{lang}/{role}: {error}")
            if "quota" in str(error) or "payment" in str(error): break
            unavailable.add(role)
            continue
        path.write_bytes(audio)
    print("Recorded files:", sum(1 for _ in PACK.glob("*/*.mp3")),flush=True)
    if failures: raise SystemExit("\n".join(failures))

if __name__=="__main__":
    main()
