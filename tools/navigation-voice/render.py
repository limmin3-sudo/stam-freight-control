"""Render the navigation catalog with STAM's existing local reference voices; resume from completed WAVs."""
import argparse
import hashlib
import itertools
import json
import os
import re
import tempfile
import ctypes
from ctypes import wintypes
from contextlib import contextmanager
import wave
from io import BytesIO
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parents[1]
VOICES = PROJECT / "desktop/voices/free-flight"
REFERENCES = (
    ("ko", "Korean", "ko.mp3", "퀀텀 이동을 마쳤습니다."),
    ("en", "English", "en.wav",
     "Your flight path is ready. Follow the route to the station."),
)
PRIORITY = {
    "RSI Galaxy", "RSI Constellation Phoenix", "Drake Cutlass Black", "Origin M80",
    "Gaslight", "Terminus", "Ruin Station", "Stanton Gateway", "Endgame",
    "Titanium", "Gold", "Beryl", "Iron", "Copper", "Aluminum", "Agricium", "Laranite", "Bexalite",
}

def read_json(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))

def valid(file, rate):
    try:
        with wave.open(str(file), "rb") as wav:
            return (wav.getnchannels() == 1 and wav.getsampwidth() == 2 and wav.getframerate() == rate
                    and .12 * rate < wav.getnframes() < 22 * rate
                    and len(wav.readframes(wav.getnframes())) == 2 * wav.getnframes())
    except (FileNotFoundError, EOFError, wave.Error):
        return False

def queue():
    entries = read_json(PROJECT / "data/navigation-names.json")["entries"]
    translations = read_json(PROJECT / "data/ai-korean.json")
    groups = [[row for row in entries if row["kind"] == kind] for kind in ("ship", "place", "goods")]
    ordered = [row for group in itertools.zip_longest(*groups) for row in group if row]
    ordered.sort(key=lambda row: row["en"] not in PRIORITY)
    for row in ordered:
        if not re.fullmatch("[0-9a-f]{16}", row["clip"]):
            raise ValueError("Invalid catalog clip ID")
        ko = row["ko"]
        if not re.search("[가-힣]", ko):
            table = translations.get({"place": "places", "goods": "goods"}.get(row["kind"], ""), {})
            ko = table.get(row["en"], ko)
        yield row, (ko, row["en"])

def replace(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=file.parent, prefix=".voice-", suffix=".tmp", delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(data)
            out.flush()
        except BaseException:
            out.close()
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp, file)
    finally:
        tmp.unlink(missing_ok=True)

@contextmanager
def named_mutex(name, timeout=60000):
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    kernel.WaitForSingleObject.restype = wintypes.DWORD
    kernel.ReleaseMutex.argtypes = kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    handle = kernel.CreateMutexW(None, False, name)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if kernel.WaitForSingleObject(handle, timeout) not in (0, 128):
            raise TimeoutError(f"STAM voice job is busy: {name}")
        try:
            yield
        finally:
            kernel.ReleaseMutex(handle)
    finally:
        kernel.CloseHandle(handle)

def publish(review, files):
    with named_mutex("Local\\STAMNavigationVoicePublisher"):
        publish_locked(review, files)

def publish_locked(review, files):
    if not files:
        return
    manifest = review / "APP-FILES.json"
    doc = read_json(manifest)
    rows = {row["path"]: row for row in doc["files"]}
    changed = False
    for file in files:
        name = "app/" + file.relative_to(PROJECT).as_posix()
        target = review / name
        data = file.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            replace(target, data)
        record = {"path": name, "bytes": len(data), "sha256": digest}
        if rows.get(name) != record:
            rows[name] = record
            changed = True
    if changed:
        doc["files"] = sorted(rows.values(), key=lambda r: r["path"])
        replace(manifest, (json.dumps(doc, ensure_ascii=False, separators=(",", ":"))+"\n").encode())

def render(args):
    # No model download or microphone capture is required.
    os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
    import psutil
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    import numpy as np
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel
    from scipy.signal import resample_poly
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    rate = sf.info(VOICES / "ko/start-any.wav").samplerate
    rows = list(queue())
    jobs = {lang: [] for lang, *_ in REFERENCES}
    existing = []
    for i, (lang, *_) in enumerate(REFERENCES):
        for row, names in rows:
            f = VOICES / lang / "names" / (row["clip"] + ".wav")
            if valid(f, rate):
                existing.append(f)
            else:
                jobs[lang].append((row["kind"], names[i], f))
    for lang, *_ in REFERENCES:
        for joke in read_json(PROJECT / "desktop/voices" / f"navigation-chatter-{lang}.json"):
            if not re.fullmatch(lang + r"-dad-\d{3}", joke["id"]):
                raise ValueError("Invalid joke ID")
            f = VOICES / lang / "chatter" / (joke["id"] + ".wav")
            if valid(f, rate):
                existing.append(f)
            else:
                jobs[lang].append(("joke", joke["text"], f))
    phrases = {
        "ko": {"destination-prefix": "다음 목적지는", "destination-suffix": "입니다.", "destination-ruin": "다음 목적지는 루인 정거장입니다."},
        "en": {"approach-prefix": "Approaching", "destination-prefix": "Your next destination is", "destination-ruin": "Your next destination is Ruin Station."},
    }
    for lang, lines in phrases.items():
        for cue, text in lines.items():
            file = VOICES / lang / (cue + ".wav")
            if not valid(file, rate):
                jobs[lang].append(("line", text, file))
    if args.device == "cuda":
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA unavailable")
        print("GPU:", torch.cuda.get_device_name(0), flush=True)
        for batch in jobs.values():
            batch.reverse()
    if args.review:
        publish(args.review, existing)
    print("Pending", {lang: len(items) for lang, items in jobs.items()}, flush=True)
    if not any(jobs.values()):
        return
    model = Qwen3TTSModel.from_pretrained(str(args.model), device_map=args.device,
        dtype=torch.bfloat16, attn_implementation="sdpa", local_files_only=True)
    prompts = {}
    for lang, language, ref, transcript in REFERENCES:
        signal, sr = sf.read(ROOT / "references" / ref, dtype="float32")
        prompts[lang] = model.create_voice_clone_prompt(ref_audio=(signal,sr), ref_text=transcript)
    failures = []
    with torch.inference_mode():
        for offset in range(0, max(map(len,jobs.values())), args.batch):
            for lang, language, *_ in REFERENCES:
                batch = [item for item in jobs[lang][offset:offset+args.batch] if not valid(item[2], rate)]
                for attempt in range(3):
                    if not batch:
                        break
                    torch.manual_seed(72431 + offset + 1039*attempt)
                    audio, sr = model.generate_voice_clone(text=[name for _, name, _ in batch], language=language,
                        voice_clone_prompt=prompts[lang], temperature=.60, top_p=.88, max_new_tokens=360 if any(j[0]=="joke" for j in batch) else 180)
                    if len(audio) != len(batch):
                        raise RuntimeError("Voice generator returned an incomplete batch")
                    retry, ready = [], []
                    for job, signal in zip(batch,audio):
                        kind, name, file = job
                        v = np.asarray(signal).flatten()
                        hop = sr // 100
                        rms = np.sqrt(np.mean(v[:len(v)//hop*hop].reshape(-1,hop)**2,axis=1))
                        active = np.flatnonzero(rms > max(.002,rms.max(initial=0)*.028))
                        if len(active) < 7 or not np.isfinite(v).all():
                            retry.append(job)
                            continue
                        v = v[max(0,(active[0]-5)*hop):(active[-1]+16)*hop]
                        if not .12 < len(v)/sr < (21 if kind=="joke" else 14.5):
                            retry.append(job)
                            continue
                        v *= min(.87/np.max(np.abs(v)),.12/np.sqrt(np.mean(v*v)))
                        ratio = Fraction(rate,sr)
                        clip = resample_poly(v,ratio.numerator,ratio.denominator)
                        buf = BytesIO()
                        sf.write(buf,clip,rate,format="WAV",subtype="PCM_16")
                        replace(file,buf.getvalue())
                        ready.append(file)
                        print(lang,kind,file.stem,name,round(len(clip)/rate,2),flush=True)
                    if args.review:
                        publish(args.review,ready)
                    batch = retry
                failures.extend((lang, name, str(file)) for _,name,file in batch)
    if failures:
        raise RuntimeError("Unrendered names: "+repr(failures))

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True, help="Local Qwen3-TTS-12Hz-1.7B-Base directory")
    parser.add_argument("--device",choices=("cpu","cuda"),default="cpu")
    parser.add_argument("--review",type=Path)
    parser.add_argument("--batch",type=int,choices=range(1,9),default=4)
    parser.add_argument("--threads",type=int,choices=range(1,9),default=4)
    args=parser.parse_args()
    if args.review and not (args.review/"APP-FILES.json").is_file():
        parser.error("expected an existing local review package")
    with named_mutex("Local\\STAMNavigationNameRenderer"+("GPU" if args.device=="cuda" else ""), 0):
        render(args)

