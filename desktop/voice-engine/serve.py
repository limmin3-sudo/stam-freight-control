"""Local speech for the STAM navigator and its web client."""
import io
import json
import os
import time
from pathlib import Path
import sys
import faulthandler
import threading
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer

ORIGIN = "https://limmin3-sudo.github.io"
MODEL_DIR = Path(__file__).resolve().parent / "model"


class SpeechServer(HTTPServer):
    # One inference at a time. Bind before loading the model, including on cold starts.
    allow_reuse_address = False
    engine = None

    def render(self, text, lang, voice, speed):
        from supertonic import TTS
        if self.engine is None:
            self.engine = TTS(model_dir=MODEL_DIR, model="supertonic-3", auto_download=False,
                              intra_op_num_threads=2, inter_op_num_threads=1)
        style = self.engine.get_voice_style(voice)
        audio, _ = self.engine.synthesize(text, style, speed=speed, lang=lang)
        pcm = (audio.clip(-1, 1) * 32767).astype("<i2")
        output = io.BytesIO()
        with wave.open(output, "wb") as wav:
            wav.setparams((1, 2, self.engine.sample_rate, 0, "NONE", ""))
            wav.writeframes(pcm.tobytes())
        return output.getvalue()


class SpeechRequest(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, fmt, *args):
        # The desktop launcher can start without a console or stderr.
        if sys.stderr is not None:
            super().log_message(fmt, *args)

    def allowed(self):
        return (self.headers.get("Host") in ("127.0.0.1:7788", "localhost:7788") and
                self.headers.get("Origin") in (None, ORIGIN))

    def respond(self, status, body=b"", content_type="text/plain"):
        self.send_response(status)
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.respond(204 if self.allowed() and self.path == "/v1/tts" else 403)

    def do_GET(self):
        if self.allowed() and self.path == "/health":
            self.respond(200, b"STAM Navigator voice")
        else:
            self.respond(404)

    def do_POST(self):
        if not self.allowed() or self.path != "/v1/tts":
            return self.respond(403)
        if self.headers.get_content_type() != "application/json":
            return self.respond(415)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 64000:
                return self.respond(413)
            data = json.loads(self.rfile.read(length))
            text, lang, voice = data["text"], data["lang"], data["voice"]
            speed = float(data.get("speed", 1.05))
            if (not isinstance(text, str) or not text.strip() or len(text) > 8000 or
                    lang not in ("ko", "en") or voice not in {"M1","M2","M3","M4","M5","F1","F2","F3","F4","F5"} or
                    not 0.7 <= speed <= 2):
                return self.respond(400)
        except (TypeError, ValueError, KeyError):
            return self.respond(400)
        try:
            audio = self.server.render(text, lang, voice, speed)
        except Exception as error:
            print(f"Voice synthesis failed: {type(error).__name__}: {error}", file=sys.stderr)
            return self.respond(503)
        self.respond(200, audio, "audio/wav")


def stop_with_navigator():
    # A normal quit writes to the pipe. An abrupt exit closes it.
    if os.name == "nt":
        # A blocking CRT read on stdin holds its descriptor lock. Native libraries
        # loaded on the first request can need that lock during DLL initialization.
        import ctypes
        import msvcrt
        from ctypes import wintypes
        peek = ctypes.WinDLL("kernel32", use_last_error=True).PeekNamedPipe
        peek.argtypes = [wintypes.HANDLE, wintypes.LPVOID, wintypes.DWORD,
                         wintypes.LPVOID, ctypes.POINTER(wintypes.DWORD), wintypes.LPVOID]
        peek.restype = wintypes.BOOL
        handle = msvcrt.get_osfhandle(0)
        available = wintypes.DWORD()
        while peek(handle, None, 0, None, ctypes.byref(available), None) and not available.value:
            time.sleep(0.2)
    else:
        os.read(0, 1)
    os._exit(0)


def numeric_phrase(value, lang, kind):
    import re
    if lang not in ("ko","en") or kind not in ("price","scu") or not re.fullmatch(r"[0-9]{1,10}(?:\.[0-9]{1,2})?",value):
        raise ValueError("invalid numeric phrase")
    integer, _, fraction = value.partition(".")
    if lang=="en":
        return value + (" credits per S C U." if kind=="price" else " S C U.")
    digits="영일이삼사오육칠팔구"
    def group(n):
        parts=[]
        for power,unit in [(1000,"천"),(100,"백"),(10,"십"),(1,"")]:
            digit,n=divmod(n,power)
            if digit: parts.append(("" if digit==1 and power>1 else digits[digit])+unit)
        return "".join(parts)
    n=int(integer)
    whole="".join(group(v)+label for v,label in [(n//100000000,"억"),(n//10000%10000,"만"),(n%10000,"")] if v) or "영"
    if fraction: whole+=" 점 "+" ".join(digits[int(d)] for d in fraction)
    return whole+(" 에이 유 이 씨입니다." if kind=="price" else " 에스 씨 유입니다.")

def numeric_worker():
    import base64
    import contextlib
    # Native messages and model progress must not mix on the output pipe.
    class Engine:
        engine = None
        render = SpeechServer.render
    wrapper=Engine()
    for line in sys.stdin:
        try:
            request=json.loads(line)
            if request["kind"] == "speech":
                phrase = base64.b64decode(request["value"], validate=True).decode("utf-8").strip()
                if not phrase or len(phrase) > 480 or request["lang"] not in ("ko", "en"):
                    raise ValueError("Invalid speech request")
            else:
                phrase = numeric_phrase(request["value"], request["lang"], request["kind"])
            with contextlib.redirect_stdout(sys.stderr):
                result=wrapper.render(phrase,request["lang"],"F2",1.05)
            print("STAM-WAV "+base64.b64encode(result).decode("ascii"),flush=True)
        except Exception as error:
            print("STAM-ERROR "+type(error).__name__,flush=True)

if __name__ == "__main__":
    if sys.argv[1:] == ["--numbers"]:
        os.environ["OPENBLAS_NUM_THREADS"]="1"
        numeric_worker()
        sys.exit(0)
    if os.environ.get("STAM_VOICE_TEST_TRACE") and sys.stderr is not None:
        faulthandler.dump_traceback_later(20, repeat=True)
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    threading.Thread(target=stop_with_navigator, daemon=True).start()
    with SpeechServer(("127.0.0.1", 7788), SpeechRequest) as server:
        server.serve_forever()
