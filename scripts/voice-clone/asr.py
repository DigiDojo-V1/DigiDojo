"""Whisper large-v3 for the metrics venv: mlx-whisper on Apple Silicon, faster-whisper elsewhere.

    from asr import transcribe
    text = transcribe("clip.wav", "hi")
"""

import os
import platform
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

MLX_REPO = "mlx-community/whisper-large-v3-mlx"
FW_MODEL = "large-v3"
_backend = None


def load_16k(path: str | Path) -> np.ndarray:
    """Mono float32 at 16 kHz (what Whisper and ECAPA expect).

    WAVs are read directly; anything else (the recorder's MP3/M4A) is decoded by ffmpeg,
    because libsndfile chokes on some recorders' trailing tags."""
    path = Path(path)
    if path.suffix.lower() == ".wav":
        audio, sr = sf.read(str(path), dtype="float32", always_2d=True)
        audio = audio.mean(axis=1)
    else:
        import shutil
        import subprocess

        sr = 48000
        raw = subprocess.run(
            [shutil.which("ffmpeg") or "ffmpeg", "-v", "error", "-i", str(path), "-ac", "1",
             "-ar", str(sr), "-f", "f32le", "-"],
            capture_output=True, check=True,
        ).stdout
        audio = np.frombuffer(raw, dtype=np.float32)
    if sr != 16000:
        import soxr

        audio = soxr.resample(audio, sr, 16000, quality="VHQ")
    return np.ascontiguousarray(audio, dtype=np.float32)


def _add_cuda_dlls() -> None:
    """On Windows, ctranslate2 needs cuBLAS / cuDNN DLLs: use the nvidia-* pip wheels if present."""
    if sys.platform != "win32":
        return
    import site

    for base in site.getsitepackages():
        for sub in ("nvidia/cublas/bin", "nvidia/cudnn/bin", "nvidia/cuda_nvrtc/bin"):
            d = Path(base) / sub
            if d.is_dir():
                os.add_dll_directory(str(d))
                os.environ["PATH"] = str(d) + os.pathsep + os.environ.get("PATH", "")


def backend() -> str:
    global _backend
    if _backend is None:
        if sys.platform == "darwin" and platform.machine() == "arm64":
            _backend = "mlx"
        else:
            _add_cuda_dlls()
            from faster_whisper import WhisperModel

            try:
                model = WhisperModel(FW_MODEL, device="cuda", compute_type="float16")
                _backend = ("faster-whisper-cuda", model)
            except Exception as e:  # no CUDA libs: slow, but it still works
                print(f"[asr] CUDA Whisper failed ({e}); using CPU int8", file=sys.stderr)
                _backend = ("faster-whisper-cpu", WhisperModel(FW_MODEL, device="cpu", compute_type="int8"))
    return _backend if isinstance(_backend, str) else _backend[0]


def transcribe(path: str | Path, lang: str) -> str:
    audio = load_16k(path)
    if backend() == "mlx":
        import mlx_whisper

        out = mlx_whisper.transcribe(
            audio,
            path_or_hf_repo=MLX_REPO,
            language=lang,
            task="transcribe",
            condition_on_previous_text=False,
            verbose=None,
        )
        return out["text"].strip()
    model = _backend[1]
    segments, _ = model.transcribe(
        audio, language=lang, task="transcribe", beam_size=5, condition_on_previous_text=False
    )
    return " ".join(s.text.strip() for s in segments).strip()
