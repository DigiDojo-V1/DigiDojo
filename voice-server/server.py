"""DigiDojo live voice-clone server, for the "Bhai, bohot urgent" demo.

Runs on the presenting computer (an Apple Silicon Mac, or Windows with an NVIDIA GPU). The site
sends a 10-second recording; this turns the fixed scam script (a real person's performance of it)
into that voice with Seed-VC and sends the audio back. Nothing is kept: every file is deleted
after the reply.

    ./setup.sh          # once (Mac)        | .\setup.ps1 (Windows)
    ./run.sh            # before each demo  | .\run.ps1   (Windows); listens on http://localhost:8765
"""

import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

HERE = Path(__file__).resolve().parent
SEED_VC = HERE / "seed-vc"
# The scam line, spoken by a teammate who agreed to this. Its words, timing and emotion stay;
# only the voice changes.
SCRIPT = HERE.parent / "scripts" / "voice-clone" / "bohot-urgent-performance.wav"
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
DIFFUSION_STEPS = os.environ.get("VOICE_STEPS", "30")
# Off by default: nothing is kept. Set to a folder to keep a copy of every clone.
SAVE_DIR = os.environ.get("VOICE_SAVE_DIR", "")


def find_ffmpeg() -> str:
    """A system ffmpeg if there is one (the Mac setup installs it), else the one bundled with
    the imageio-ffmpeg package (the Windows setup installs that)."""
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found: install it, or pip install imageio-ffmpeg")


FFMPEG = find_ffmpeg()

app = FastAPI(title="DigiDojo voice clone")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def private_network_access(request: Request, call_next):
    """Chrome asks before a public https page may call localhost. Say yes."""
    response = await call_next(request)
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


@app.get("/health")
def health():
    ok = SCRIPT.exists() and (SEED_VC / "inference.py").exists() and Path(FFMPEG).exists()
    return {"ok": ok}


def run(cmd, cwd=None):
    result = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if result.returncode != 0:
        print(result.stdout[-2000:], result.stderr[-4000:], file=sys.stderr)
        raise HTTPException(500, "voice conversion failed")


@app.post("/clone")
async def clone(audio: UploadFile = File(...)):
    data = await audio.read()
    if not data or len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(400, "send one short recording")
    work = Path(tempfile.mkdtemp(prefix="digidojo-vc-"))
    try:
        raw = work / "upload.bin"
        raw.write_bytes(data)
        del data
        # The browser sends webm/ogg/mp4. Seed-VC wants a plain wav.
        voice = work / "voice.wav"
        run([FFMPEG, "-loglevel", "error", "-y", "-i", str(raw), "-ac", "1", "-ar", "22050", str(voice)])
        raw.unlink()
        out_dir = work / "out"
        started = time.time()
        run(
            [
                sys.executable, "inference.py",
                "--source", str(SCRIPT),
                "--target", str(voice),
                "--output", str(out_dir),
                "--diffusion-steps", DIFFUSION_STEPS,
                "--length-adjust", "1.0",
                "--inference-cfg-rate", "0.7",
                "--f0-condition", "False",
                "--fp16", "False",
            ],
            cwd=SEED_VC,  # Seed-VC keeps its model files in ./checkpoints
        )
        print(f"clone took {time.time() - started:.1f} s", file=sys.stderr)
        result = next(out_dir.glob("*.wav"), None)
        if result is None:
            raise HTTPException(500, "no audio came out")
        if SAVE_DIR:
            # Opt-in only (VOICE_SAVE_DIR): keep a copy so the presenter can replay a clone later.
            Path(SAVE_DIR).mkdir(parents=True, exist_ok=True)
            kept = Path(SAVE_DIR) / time.strftime("clone-%Y%m%d-%H%M%S.wav")
            shutil.copyfile(result, kept)
            print(f"saved a copy to {kept}", file=sys.stderr)
        return FileResponse(
            result,
            media_type="audio/wav",
            background=BackgroundTask(shutil.rmtree, work, ignore_errors=True),
        )
    except Exception:
        shutil.rmtree(work, ignore_errors=True)
        raise
