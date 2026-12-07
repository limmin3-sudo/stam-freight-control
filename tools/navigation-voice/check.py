"""Verify both voice catalogs using only the Python standard library."""
import json
import sys
import wave
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VOICES = ROOT / "desktop" / "voices"
names = json.loads((ROOT / "data/navigation-names.json").read_text(encoding="utf-8"))["entries"]


def check_audio(file, rate):
    with wave.open(str(file), "rb") as sound:
        frames = sound.getnframes()
        if (sound.getnchannels(), sound.getsampwidth(), sound.getframerate()) != (1, 2, rate):
            raise ValueError("unexpected PCM format")
        pcm = array("h", sound.readframes(frames))
        if sys.byteorder != "little":
            pcm.byteswap()
        if len(pcm) != frames or not rate * 0.1 < frames < rate * 25 or max(map(abs, pcm)) < 256:
            raise ValueError("truncated, silent or unexpected duration")


def main():
    failed = []
    for lang in ("ko", "en"):
        base = VOICES / "free-flight" / lang
        with wave.open(str(base / "start-any.wav")) as reference:
            rate = reference.getframerate()
        jokes = json.loads((VOICES / f"navigation-chatter-{lang}.json").read_text(encoding="utf-8"))
        if len(jokes) != 100 or len({j["id"] for j in jokes}) != 100 or len({j["text"] for j in jokes}) != 100:
            raise ValueError("Expected 100 distinct jokes per language")
        for category, files in [
            ("names", [base / "names" / (n["clip"] + ".wav") for n in names]),
            ("jokes", [base / "chatter" / (j["id"] + ".wav") for j in jokes]),
        ]:
            good = 0
            for file in files:
                try:
                    check_audio(file, rate)
                    good += 1
                except (ValueError, OSError, EOFError, wave.Error) as error:
                    failed.append(f"{file.relative_to(ROOT)}: {error}")
            print(lang, category, f"{good}/{len(files)}")
    for problem in failed[:12]:
        print(problem, file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
