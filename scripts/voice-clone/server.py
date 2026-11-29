"""Local voice-clone server for the app: VoxCPM2 hifi, the lab's winner. Runs in the voxcpm2 venv.

    python run.py serve [--device auto|mps|cuda|cpu] [--port 8765]

Listens on 127.0.0.1 only, for the Next.js dev server on the same machine (`/api/voice-clone`
forwards to it; the browser never talks to it directly).

    GET  /health  -> {"ready": true, "device": "mps"}
    POST /clone   {"audio": <base64 recording>, "prompt_text": <script>, "text": <line>,
                   "seed": 1234} -> audio/wav (16-bit, 48 kHz)

Settings come from the lab's two listening rounds: cfg 2.0 and 10 steps (cfg 1.5 sounded
worse, 25 steps no better at twice the time), and the *script* as prompt_text (as good as the
exact transcript, so no speech recognition). Under MIN_HIFI_S of speech the script can't match
what was said, so the clip is cloned from the audio alone.

Privacy: the player's recording and every clip live in memory and in a temp dir that is deleted
when the request ends. Nothing is written under recordings/ or out/; the log has timings only.
"""

import base64
import binascii
import io
import json
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import soundfile as sf

os.environ.setdefault("TQDM_DISABLE", "1")  # no per-step progress bars in the server log
VC = Path(__file__).resolve().parent
sys.path.insert(0, str(VC / "engines"))
sys.path.insert(0, str(VC))

import voxcpm2  # noqa: E402
from common import seed_everything  # noqa: E402
from prepare import decode, normalise, probe_rate, resample, trim  # noqa: E402

MAX_AUDIO_BYTES = 6 * 1024 * 1024
MAX_TEXT_CHARS = 600
MIN_SPEECH_S = 3.0
MIN_HIFI_S = 8.0
MAX_SPEECH_S = 40.0
REF_RATE = 16_000  # what the lab fed VoxCPM2 (matrix.py ref_file "16k")

_lock = threading.Lock()  # one model, one generation at a time
_ready = {"device": None}


class BadRequest(Exception):
    pass


def prepare_reference(raw: bytes, workdir: Path) -> tuple[Path, float]:
    """The recording as the lab's prepare.py makes it: mono, trimmed, -1 dBFS peak, 16 kHz."""
    src = workdir / "recording"
    src.write_bytes(raw)
    try:
        rate = probe_rate(src)
        audio = decode(src, rate)
    except Exception as e:  # ffmpeg can't read it
        raise BadRequest("could not decode the recording") from e
    audio, _, _ = trim(audio, rate)
    seconds = len(audio) / rate
    if seconds < MIN_SPEECH_S:
        raise BadRequest(f"only {seconds:.1f} s of speech")
    if seconds > MAX_SPEECH_S:
        raise BadRequest(f"{seconds:.0f} s is too long")
    audio, _ = normalise(audio)
    ref = workdir / "ref.wav"
    sf.write(str(ref), np.clip(resample(audio, rate, REF_RATE), -1, 1), REF_RATE, subtype="PCM_16")
    src.unlink()
    return ref, seconds


def clone(body: dict) -> tuple[bytes, dict]:
    try:
        raw = base64.b64decode(body.get("audio") or "", validate=True)
    except (binascii.Error, ValueError) as e:
        raise BadRequest("audio must be base64") from e
    text, prompt = body.get("text"), body.get("prompt_text")
    if not raw or len(raw) > MAX_AUDIO_BYTES:
        raise BadRequest("audio missing or too large")
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
        raise BadRequest("text missing or too long")
    if prompt is not None and (not isinstance(prompt, str) or len(prompt) > MAX_TEXT_CHARS):
        raise BadRequest("prompt_text too long")
    seed = body.get("seed", 1234)
    seed = seed if isinstance(seed, int) else 1234

    with tempfile.TemporaryDirectory(prefix="digidojo-clone-") as tmp:
        ref, seconds = prepare_reference(raw, Path(tmp))
        hifi = bool(prompt) and seconds >= MIN_HIFI_S
        with _lock:
            started = time.perf_counter()
            seed_everything(seed)
            audio, rate, extra = voxcpm2.clone(str(ref), prompt if hifi else None, text, "hi")
            took = time.perf_counter() - started
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0 or not np.isfinite(audio).all():
        raise RuntimeError("the model returned no audio")
    out = io.BytesIO()
    sf.write(out, np.clip(audio, -1, 1), rate, subtype="PCM_16", format="WAV")
    info = {"mode": "hifi" if hifi else "ref-only", "speech_s": round(seconds, 1),
            "gen_s": round(took, 1), "clip_s": round(audio.size / rate, 1), "device": extra["device"]}
    return out.getvalue(), info


class Handler(BaseHTTPRequestHandler):
    server_version = "digidojo-voice-clone"

    def log_message(self, *_):  # the default log line is enough noise; we print our own
        pass

    def _json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self._json(200, {"ready": _ready["device"] is not None, "device": _ready["device"]})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/clone":
            self._json(404, {"error": "not found"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_AUDIO_BYTES * 2:
            self._json(413, {"error": "body missing or too large"})
            return
        try:
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise BadRequest("body must be a JSON object")
            wav, info = clone(body)
        except (BadRequest, json.JSONDecodeError) as e:
            print(f"[clone] rejected: {e}", flush=True)
            self._json(400, {"error": str(e)})
            return
        except Exception as e:  # keep serving after a model error
            print(f"[clone] failed: {type(e).__name__}: {str(e)[:200]}", flush=True)
            self._json(500, {"error": "cloning failed"})
            return
        print("[clone] " + " ".join(f"{k}={v}" for k, v in info.items()), flush=True)
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(wav)))
        self.send_header("X-Clone-Mode", info["mode"])
        self.end_headers()
        self.wfile.write(wav)


def main(argv: list[str]) -> int:
    device, port = "auto", int(os.environ.get("VOICE_CLONE_PORT") or 8765)
    args = iter(argv)
    for a in args:
        if a == "--device":
            device = next(args)
        elif a == "--port":
            port = int(next(args))
    if device == "auto":
        import torch

        device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Loading VoxCPM2 on {device}…", flush=True)
    _ready["device"] = voxcpm2.load(device)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"Voice clone server ready on http://127.0.0.1:{port} ({_ready['device']}). Ctrl+C to stop.", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
