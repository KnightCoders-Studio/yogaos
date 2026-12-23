"""One-time setup of camera attendance: `python face/setup.py` from apps/api.

Creates face-venv, installs face/requirements.txt and downloads the AdaFace IR-50 face matching model
(MIT, ~166 MB, https://github.com/yakhyo/adaface-onnx) into face-models after checking its SHA-256.
"""
import hashlib
import os
import subprocess
import sys
import urllib.request
import venv
from pathlib import Path

API = Path(__file__).resolve().parent.parent
MODELS = Path(os.environ.get("FACE_MODEL_DIR") or API / "face-models")
NAME = "adaface_ir_50.onnx"
URL = f"https://github.com/yakhyo/adaface-onnx/releases/download/weights/{NAME}"
SHA256 = "9c0ae385d7362323c92d218de598d32e52a9130b78faac6a8a924091aca62c0b"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    env = API / "face-venv"
    python = env / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.exists():
        venv.create(env, with_pip=True)
    subprocess.run([str(python), "-m", "pip", "install", "--no-cache-dir", "-q", "-r", str(API / "face" / "requirements.txt")], check=True)
    MODELS.mkdir(parents=True, exist_ok=True)
    target = MODELS / NAME
    if not target.exists() or sha256(target) != SHA256:
        part = target.with_suffix(".part")
        urllib.request.urlretrieve(URL, part)
        if sha256(part) != SHA256:
            part.unlink()
            sys.exit("The downloaded face model failed its checksum and was removed. Try again.")
        os.replace(part, target)
    print("Face attendance is ready.")


if __name__ == "__main__":
    main()
