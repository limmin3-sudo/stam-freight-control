"""Stage an offline Windows x64 voice runtime in the navigator package."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
MODEL_REV = "724fb5abbf5502583fb520898d45929e62f02c0b"
PYTHON_URL = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip"
PYTHON_SHA = "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"


def download(url, target, expected):
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location",
                    "--retry", "4", "--output", str(target), url], check=True)
    with target.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != expected:
        raise ValueError(f"Checksum mismatch for {target.name}")


def prepare(out):
    runtime = out / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / "python.zip"
        download(PYTHON_URL, archive, PYTHON_SHA)
        with zipfile.ZipFile(archive) as package:
            package.extractall(runtime)
    (runtime / "python312._pth").write_text("python312.zip\n.\npackages\n", encoding="ascii")
    subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                    "--only-binary=:all:", "--no-deps", "--require-hashes", "--no-compile",
                    "--platform", "win_amd64", "--implementation", "cp", "--python-version", "3.12",
                    "--abi", "cp312", "--target", str(runtime / "packages"), "-r",
                    str(HERE / "windows-wheels.txt")], check=True)
    shutil.copy2(HERE / "serve.py", out / "serve.py")
    files = json.loads((HERE / "model-sha256.json").read_text())
    base = f"https://huggingface.co/Supertone/supertonic-3/resolve/{MODEL_REV}/"
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(download, base + name, out / "model" / name, sha)
                for name, sha in files.items()]
        for job in jobs:
            job.result()


if __name__ == "__main__":
    prepare(Path(sys.argv[1]).resolve())
