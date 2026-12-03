"""Smoke-test the assembled Windows runtime before compressing the installer."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
import wave


def check(directory):
    origin = "https://limmin3-sudo.github.io"
    url = "http://127.0.0.1:7788"
    with subprocess.Popen([directory / "runtime/python.exe", "-I", "-B", "-u", directory / "serve.py"],
                          stdin=subprocess.PIPE, env={**os.environ, "STAM_VOICE_TEST_TRACE": "1"}) as child:
        try:
            for attempt in range(100):
                try:
                    with urllib.request.urlopen(url + "/health", timeout=2) as response:
                        if response.read() == b"STAM Navigator voice":
                            break
                except OSError:
                    if child.poll() is not None:
                        raise RuntimeError("Voice process exited during startup")
                    time.sleep(0.1)
            else:
                raise RuntimeError("Voice service did not start")
            for lang, text in (("ko", "오리슨에 도착했습니다."), ("en", "Arriving at Orison.")):
                data = json.dumps(dict(text=text, voice="F2", lang=lang)).encode()
                req = urllib.request.Request(url + "/v1/tts", data=data,
                                             headers={"Content-Type": "application/json", "Origin": origin})
                with urllib.request.urlopen(req, timeout=45) as response:
                    assert response.headers.get("Access-Control-Allow-Origin") == origin
                    with wave.open(io.BytesIO(response.read())) as audio:
                        assert audio.getnframes() > 4000 and audio.getnchannels() == 1
                    print(f"Rendered {lang} with the bundled Windows runtime", flush=True)
        finally:
            child.stdin.close()
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                child.kill()
                raise


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve())
