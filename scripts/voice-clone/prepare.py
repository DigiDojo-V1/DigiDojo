"""Turn the friend's recordings into clean reference clips (metrics venv + ffmpeg).

    python run.py prepare             # or: .venvs/metrics/bin/python prepare.py

For every recording in recordings/ (any extension the recorder gave) it writes, under
recordings/prepared/:

    <ref>.native.wav   mono, the recording's own sample rate (never resampled upward)
    <ref>.24k.wav      mono 24 kHz (IndicF5, Maya), resampled with soxr
    <ref>.16k.wav      mono 16 kHz (VoxCPM2)

after trimming leading/trailing silence (keeping ~0.2 s of padding) and a gentle peak
normalisation to -1 dBFS (one linear gain, no compression; the speech itself is untouched).
It also cuts 3 s and 5 s references from the start of each short take, ending each cut at the
quietest moment near the target (-0.2 s to +0.35 s) so it doesn't stop mid-syllable. A cut's transcript no longer
matches, so cuts only feed transcript-free modes.

recordings/prepared/manifest.json lists every reference with its duration, sample rates, peak,
clipping, and its confirmed transcript (recordings/<name>.txt) when there is one.
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

VC = Path(__file__).resolve().parent
REC = VC / "recordings"
PREP = REC / "prepared"
AUDIO_EXT = {".m4a", ".mp3", ".wav", ".aac", ".ogg", ".opus", ".flac", ".webm", ".caf"}

PAD_S = 0.2
FRAME_S = 0.02
TARGET_PEAK_DB = -1.0
MAX_GAIN_DB = 12.0
CUTS = (3.0, 5.0)
CUT_BEFORE_S = 0.2  # a cut ends at the quietest frame in [target - 0.2 s, target + 0.35 s]
CUT_AFTER_S = 0.35
MIN_OK_S = 5.0


def ffmpeg(tool: str = "ffmpeg") -> str:
    exe = shutil.which(tool)
    if not exe:
        sys.exit(f"{tool} not found. Mac: brew install ffmpeg. Windows: winget install Gyan.FFmpeg")
    return exe


def probe_rate(path: Path) -> int:
    out = subprocess.run(
        [ffmpeg("ffprobe"), "-v", "error", "-select_streams", "a:0",
         "-show_entries", "stream=sample_rate", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout.strip()
    return int(out.splitlines()[0])


def decode(path: Path, rate: int) -> np.ndarray:
    """Decode to mono float32 at the recording's own rate (ffmpeg only decodes, never resamples)."""
    raw = subprocess.run(
        [ffmpeg(), "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def resample(audio: np.ndarray, src: int, dst: int) -> np.ndarray:
    """soxr "VHQ" in Python, so every machine resamples identically whatever its ffmpeg build."""
    if src == dst:
        return audio
    import soxr

    return soxr.resample(audio, src, dst, quality="VHQ").astype(np.float32)


def frame_db(audio: np.ndarray, rate: int) -> np.ndarray:
    n = max(1, int(FRAME_S * rate))
    frames = len(audio) // n
    rms = np.sqrt(np.mean(audio[: frames * n].reshape(frames, n) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(rms)


def trim(audio: np.ndarray, rate: int) -> tuple[np.ndarray, float, float]:
    """Cut silence before the first and after the last speech frame, keeping PAD_S each side."""
    db = frame_db(audio, rate)
    # Above the room's noise floor (quietest 5% of frames, digital silence excluded) by 8 dB,
    # held for 3 frames (60 ms) so a tap or click never counts as speech.
    floor = np.percentile(db[db > -100], 5) if (db > -100).any() else -90.0
    threshold = max(db.max() - 40.0, floor + 8.0, -60.0)
    held = np.convolve((db > threshold).astype(int), np.ones(3, dtype=int), mode="same") == 3
    loud = np.flatnonzero(held)
    if len(loud) == 0:
        return audio, 0.0, 0.0
    n = int(FRAME_S * rate)
    start = max(0, loud[0] * n - int(PAD_S * rate))
    end = min(len(audio), (loud[-1] + 1) * n + int(PAD_S * rate))
    return audio[start:end], start / rate, (len(audio) - end) / rate


def clipping(audio: np.ndarray) -> int:
    """Runs of 3+ consecutive samples at full scale: a sign the recorder clipped."""
    hot = np.abs(audio) >= 0.999
    if not hot.any():
        return 0
    edges = np.diff(np.concatenate(([0], hot.astype(np.int8), [0])))
    runs = np.flatnonzero(edges == -1) - np.flatnonzero(edges == 1)
    return int((runs >= 3).sum())


def normalise(audio: np.ndarray) -> tuple[np.ndarray, float]:
    peak = float(np.abs(audio).max()) or 1.0
    gain_db = min(TARGET_PEAK_DB - 20 * np.log10(peak), MAX_GAIN_DB)
    return audio * (10 ** (gain_db / 20)), gain_db


def cut(audio: np.ndarray, rate: int, seconds: float) -> np.ndarray:
    """First `seconds` of a trimmed take, ending at the quietest frame near the target."""
    n = int(FRAME_S * rate)
    db = frame_db(audio, rate)
    lo = int((seconds - CUT_BEFORE_S) / FRAME_S)
    hi = min(len(db), int((seconds + CUT_AFTER_S) / FRAME_S))
    end = (lo + int(np.argmin(db[lo:hi]))) * n + n if hi > lo else int(seconds * rate)
    piece = audio[:end].copy()
    fade = min(len(piece), int(0.01 * rate))  # 10 ms fade so the cut doesn't click
    piece[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
    return piece


def write(path: Path, audio: np.ndarray, rate: int) -> None:
    sf.write(str(path), np.clip(audio, -1, 1), rate, subtype="PCM_16")


def main() -> int:
    scripts = json.loads((VC / "scripts.json").read_text(encoding="utf-8"))
    PREP.mkdir(parents=True, exist_ok=True)
    manifest = {"refs": {}}
    warnings = []

    def save(name: str, audio: np.ndarray, rate: int, meta: dict) -> None:
        files = {"native": f"{name}.native.wav"}
        write(PREP / files["native"], audio, rate)
        for tag, sr in (("24k", 24000), ("16k", 16000)):
            if sr > rate:
                warnings.append(f"{name}: recording is {rate} Hz, so the {tag} copy is upsampled")
            files[tag] = f"{name}.{tag}.wav"
            write(PREP / files[tag], resample(audio, rate, sr), sr)
        dur = len(audio) / rate
        entry = {**meta, "seconds": round(dur, 3), "native_rate": rate,
                 "files": {k: f"recordings/prepared/{v}" for k, v in files.items()}}
        manifest["refs"][name] = entry
        flag = "  <-- under 5 s" if dur < MIN_OK_S else ""
        print(f"  {name:<18} {dur:6.2f} s  {rate} Hz{flag}")

    print("Prepared references (recordings/prepared/):")
    for name, meta in scripts["recordings"].items():
        hits = sorted(p for p in REC.glob(f"{name}.*") if p.suffix.lower() in AUDIO_EXT)
        if not hits:
            if not meta.get("optional"):
                warnings.append(f"{name}: no recording found")
            continue
        src = hits[0]
        rate = probe_rate(src)
        raw = decode(src, rate)
        clipped = clipping(raw)
        trimmed, cut_head, cut_tail = trim(raw, rate)
        audio, gain_db = normalise(trimmed)
        tfile = REC / f"{name}.txt"
        transcript = tfile.read_text(encoding="utf-8").strip() if tfile.exists() else None
        if clipped:
            warnings.append(f"{name}: {clipped} clipped run(s) in the original recording")
        save(name, audio, rate, {
            "source": f"recordings/{src.name}", "lang": meta["lang"], "kind": meta["kind"],
            "noisy": bool(meta.get("noisy")), "transcript": transcript,
            "original_seconds": round(len(raw) / rate, 3), "trimmed_head_s": round(cut_head, 2),
            "trimmed_tail_s": round(cut_tail, 2), "gain_db": round(gain_db, 2),
            "clipped_runs": clipped, "parent": None,
        })
        if meta["kind"] == "short" and not meta.get("noisy"):
            for seconds in CUTS:
                piece = cut(audio, rate, seconds)
                save(f"{name}-{int(seconds)}s", piece, rate, {
                    "source": f"recordings/{src.name}", "lang": meta["lang"], "kind": f"{int(seconds)}s",
                    "noisy": False, "transcript": None, "parent": name, "gain_db": round(gain_db, 2),
                    "clipped_runs": 0,
                })
        if transcript is None:
            warnings.append(f"{name}: no confirmed transcript yet (recordings/{name}.txt); hifi modes will skip it")

    (PREP / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    for w in warnings:
        print(f"[warn] {w}")
    print(f"Wrote {len(manifest['refs'])} references to recordings/prepared/manifest.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
