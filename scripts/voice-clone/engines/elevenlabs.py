"""ElevenLabs instant voice clone (hosted benchmark). Plain HTTP with requests, no SDK.

This is the only step that sends the friend's voice off the machine, so it refuses to run
unless run.py passes --allow-upload (VOICE_CLONE_ALLOW_UPLOAD=1), which needs the owner's yes.

Per reference: POST /v1/voices/add (one clone, generic name, no labels), every line and model
through POST /v1/text-to-speech/{voice_id}, then DELETE /v1/voices/{voice_id} straight away,
before the next reference is uploaded. The deletion is checked (GET must return 404 afterwards;
if the key can't read voices, it's logged as deleted-unverified) and
every voice id created or deleted is logged to out/<machine>/elevenlabs/voices.jsonl, so a
leftover clone is never silent. finish() deletes anything still alive, even after a crash.

Uploads: the original recording for full/short takes (no re-encode); for 3 s / 5 s cuts, the
cut WAV at the recording's own sample rate. Output: mp3_44100_128, decoded by ffmpeg into a
16-bit 44.1 kHz WAV (the .mp3 is kept next to it).
"""

import json
import os
import secrets
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import requests

from common import VC, log, main

API = "https://api.elevenlabs.io/v1"
OUTPUT_FORMAT = "mp3_44100_128"
SAMPLE_RATE = 44100
VOICE_SETTINGS = {"stability": 0.5, "similarity_boost": 0.75, "style": 0, "use_speaker_boost": True}
TIMEOUT = 120
_state = {"key": None, "models": None, "voice": None, "voice_ref": None, "blocked": None,
          "ledger": None, "created": [], "deleted": []}


def _headers() -> dict:
    return {"xi-api-key": _state["key"]}


def _ledger(event: str, voice_id: str, **extra) -> None:
    row = {"ts": datetime.now(timezone.utc).isoformat(timespec="seconds"), "event": event,
           "voice_id": voice_id, **extra}
    with _state["ledger"].open("a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")


def _fail(resp: requests.Response, what: str) -> None:
    detail = resp.text[:300].replace(_state["key"] or "\0", "***")
    raise RuntimeError(f"{what}: HTTP {resp.status_code}: {detail}")


def load(device: str, jobs=(), **_) -> str:
    if os.environ.get("VOICE_CLONE_ALLOW_UPLOAD") != "1":
        raise RuntimeError("uploads not allowed: run.py needs --allow-upload (and the owner's yes)")
    key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if not key:
        raise RuntimeError("ELEVENLABS_API_KEY not set")
    _state["key"] = key
    machine = jobs[0]["out"].split("/")[1] if jobs else "machine"
    _state["ledger"] = VC / "out" / machine / "elevenlabs" / "voices.jsonl"
    _state["ledger"].parent.mkdir(parents=True, exist_ok=True)
    r = requests.get(f"{API}/models", headers=_headers(), timeout=TIMEOUT)
    if r.status_code == 200:
        _state["models"] = {m["model_id"] for m in r.json() if m.get("can_do_text_to_speech", True)}
        for wanted in sorted({j["opts"]["model_id"] for j in jobs}):
            log(f"[elevenlabs] model {wanted}: {'available' if wanted in _state['models'] else 'NOT available, its jobs will fail'}")
    else:  # a scoped key may lack models_read: just try each model
        _state["models"] = None
        log(f"[elevenlabs] can't list models (HTTP {r.status_code}); trying each model directly")
    return "api"


def _upload_file(job: dict) -> Path:
    ref = job["ref"]
    if ref.get("kind") in ("3s", "5s") or not ref.get("source"):
        return VC / ref["files"]["native"]
    return VC / ref["source"]


def _delete(voice_id: str) -> None:
    r = requests.delete(f"{API}/voices/{voice_id}", headers=_headers(), timeout=TIMEOUT)
    check = requests.get(f"{API}/voices/{voice_id}", headers=_headers(), timeout=TIMEOUT).status_code
    if check in (400, 404):
        status = "deleted"  # verified: the voice is gone
    elif check in (401, 403) and r.status_code == 200:
        status = "deleted-unverified"  # DELETE said ok; the key can't read voices to confirm
    else:
        status = "DELETE_FAILED"
    _ledger(status, voice_id, http_delete=r.status_code, http_check=check)
    if status != "DELETE_FAILED":
        _state["deleted"].append(voice_id)
        log(f"[elevenlabs] {status} clone {voice_id} (DELETE {r.status_code}, check {check})")
    else:
        log(f"[elevenlabs] WARNING: clone {voice_id} may still exist (DELETE {r.status_code}, check {check}); delete it by hand")


def _clone_for(job: dict) -> str:
    ref = job["ref"]["name"]
    if _state["voice_ref"] == ref and _state["voice"]:
        return _state["voice"]
    if _state["voice"]:
        _delete(_state["voice"])
        _state["voice"] = _state["voice_ref"] = None
    if _state["blocked"]:
        raise RuntimeError(_state["blocked"])
    path = _upload_file(job)
    mime = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4"}.get(path.suffix.lower(), "application/octet-stream")
    with path.open("rb") as fh:
        r = requests.post(
            f"{API}/voices/add", headers=_headers(), timeout=TIMEOUT,
            data={"name": f"voice-clone-lab-{secrets.token_hex(3)}",
                  "remove_background_noise": "true" if job["ref"].get("noisy") else "false"},
            files=[("files", (path.name, fh, mime))],
        )
    if r.status_code in (401, 402, 403):
        _state["blocked"] = f"voice cloning refused (HTTP {r.status_code}): {r.text[:200]}"
        raise RuntimeError(_state["blocked"])
    if r.status_code != 200:
        _fail(r, "creating the clone")
    body = r.json()
    voice_id = body["voice_id"]
    _state["created"].append(voice_id)
    _ledger("created", voice_id, ref=ref)
    log(f"[elevenlabs] created clone {voice_id} from {ref}")
    if body.get("requires_verification"):
        _delete(voice_id)
        _state["blocked"] = "the clone requires verification; skipped"
        raise RuntimeError(_state["blocked"])
    _state["voice"], _state["voice_ref"] = voice_id, ref
    return voice_id


def _decode_mp3(data: bytes) -> np.ndarray:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is needed to decode the MP3 ElevenLabs returns")
    raw = subprocess.run([ffmpeg, "-v", "error", "-i", "-", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"],
                         input=data, capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def clone(ref_wav, ref_text, text, lang, **opts):
    """ElevenLabs takes no transcript and no language tag for multilingual_v2."""
    job = opts.pop("job")
    model_id = opts["model_id"]
    if _state["models"] is not None and model_id not in _state["models"]:
        raise RuntimeError(f"model {model_id} is not available to this account")
    voice_id = _clone_for(job)
    body = {"text": text, "model_id": model_id, "voice_settings": VOICE_SETTINGS}
    if job.get("seed") is not None:
        body["seed"] = job["seed"]
    r = requests.post(f"{API}/text-to-speech/{voice_id}", params={"output_format": OUTPUT_FORMAT},
                      headers={**_headers(), "accept": "audio/mpeg"}, json=body, timeout=TIMEOUT)
    if r.status_code != 200:
        _fail(r, f"text-to-speech with {model_id}")
    (VC / job["out"]).with_suffix(".mp3").parent.mkdir(parents=True, exist_ok=True)
    (VC / job["out"]).with_suffix(".mp3").write_bytes(r.content)
    return _decode_mp3(r.content), SAMPLE_RATE, {"model_id": model_id, "uploaded": _upload_file(job).name}


def finish():
    if not _state["key"]:
        return
    for voice_id in [v for v in _state["created"] if v not in _state["deleted"]]:
        try:
            _delete(voice_id)
        except Exception as e:
            log(f"[elevenlabs] WARNING: could not delete {voice_id}: {e}")
    _state["voice"] = _state["voice_ref"] = None
    left = [v for v in _state["created"] if v not in _state["deleted"]]
    log(f"[elevenlabs] clones created {len(_state['created'])}, deleted {len(_state['deleted'])}"
        + (f", STILL ALIVE: {left}" if left else ", none left on ElevenLabs"))


if __name__ == "__main__":
    main("elevenlabs", load, clone, finish=finish)
