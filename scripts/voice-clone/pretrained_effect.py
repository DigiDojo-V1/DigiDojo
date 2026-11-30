"""A "WhatsApp voice note" copy of every raw candidate (metrics venv + ffmpeg with libopus).

    python pretrained.py effect <speaker> [--force]

Each copy gets a quiet hospital-ward bed (soft ventilation noise, a distant patient monitor
beeping about once a second, a touch of room echo), 0.3 s of it before the voice and 0.4 s after,
then a round trip through Opus at 24 kbps in VoIP mode, as a phone would send it, decoded back
to 48 kHz WAV for the app. The ambience is synthesised here with a seed per clip; no sound files
are downloaded. Raw takes are never changed: copies go to <mode>+wa/ and get their own rows,
so score and report treat them as candidates like any other.
"""

import json
import shutil
import subprocess
import sys
import tempfile
import zlib
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import soundfile as sf

VC = Path(__file__).resolve().parent
WORK = VC / "out" / "pretrained"
RATE = 48_000
BED_DB, BEEP_DB = -52.0, -47.0
LEAD_S, TAIL_S = 0.3, 0.4
OPUS_KBPS = 24


def db_to_gain(db: float) -> float:
    return 10 ** (db / 20)


def ward(seconds: float, seed: int) -> np.ndarray:
    """Ventilation hiss plus a far-off monitor beep, with a short room echo."""
    rng = np.random.default_rng(seed)
    n = int(seconds * RATE)
    # Noise, shaped in the frequency domain: a gentle low-frequency hump (air handling) that
    # rolls off above ~4 kHz.
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / RATE)
    shape = 1 / np.sqrt(1 + (f / 300) ** 2) + 0.15 / (1 + (f / 4000) ** 4)
    shape[f < 40] = 0
    bed = np.fft.irfft(spec * shape, n)
    bed *= db_to_gain(BED_DB) / (np.sqrt(np.mean(bed ** 2)) + 1e-12)
    # Monitor: a 960 Hz blip, 110 ms, every ~1.05 s, starting at a random phase.
    beeps = np.zeros(n)
    blip_n = int(0.11 * RATE)
    t = np.arange(blip_n) / RATE
    env = np.minimum(1, np.minimum(t, t[::-1]) / 0.008)
    blip = np.sin(2 * np.pi * 960 * t) * env
    at = rng.uniform(0, 1.0)
    while at * RATE + blip_n < n:
        i = int(at * RATE)
        beeps[i:i + blip_n] += blip
        at += rng.normal(1.05, 0.01)
    # Far away: muffled (one-pole low-pass) and in a room (exponential-decay noise reverb).
    from scipy.signal import lfilter

    a = np.exp(-2 * np.pi * 2500 / RATE)
    muffled = lfilter([1 - a], [1, -a], beeps)
    tail = rng.standard_normal(int(0.35 * RATE)) * np.exp(-np.arange(int(0.35 * RATE)) / (0.08 * RATE))
    wet = np.convolve(muffled, tail / np.sqrt(np.sum(tail ** 2)), mode="full")[:n]
    monitor = 0.4 * muffled + wet
    monitor *= db_to_gain(BEEP_DB) / (np.max(np.abs(monitor)) + 1e-12)
    return (bed + monitor).astype(np.float32)


def opus_round_trip(audio: np.ndarray, tmp: Path) -> np.ndarray:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        sys.exit("ffmpeg not found")
    raw, ogg = tmp / "in.f32", tmp / "note.ogg"
    audio.astype(np.float32).tofile(raw)
    subprocess.run([ffmpeg, "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", str(raw),
                    "-c:a", "libopus", "-b:a", f"{OPUS_KBPS}k", "-application", "voip", str(ogg)], check=True)
    out = subprocess.run([ffmpeg, "-v", "error", "-i", str(ogg), "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32).copy()


def main(argv: list[str]) -> int:
    if not argv:
        sys.exit(__doc__)
    speaker, force = argv[0], "--force" in argv[1:]
    work = WORK / speaker
    rows = []
    for results in sorted(work.glob("*/voxcpm2/results.jsonl")):
        latest = {}
        for line in results.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                latest[r["path"]] = r
        rows += [r for r in latest.values() if r["status"] == "ok" and not r["mode"].endswith("+wa")
                 and (VC / r["path"]).exists()]
    if not rows:
        sys.exit("No candidates yet: python pretrained.py generate <speaker>")
    made = 0
    with tempfile.TemporaryDirectory(prefix="wa-") as tmp:
        for r in rows:
            src = VC / r["path"]
            mode = r["mode"] + "+wa"
            dst = src.parent.parent / mode / src.name
            if dst.exists() and not force:
                continue
            voice, sr = sf.read(str(src), dtype="float32")
            if sr != RATE:
                import soxr

                voice = soxr.resample(voice, sr, RATE, quality="VHQ").astype(np.float32)
            total = LEAD_S + len(voice) / RATE + TAIL_S
            mix = ward(total, zlib.crc32(r["path"].encode()))
            start = int(LEAD_S * RATE)
            mix[start:start + len(voice)] += voice
            mix = opus_round_trip(mix, Path(tmp))
            peak = float(np.abs(mix).max()) or 1.0
            if peak > 0.98:
                mix *= 0.98 / peak
            dst.parent.mkdir(parents=True, exist_ok=True)
            sf.write(str(dst), mix, RATE, subtype="PCM_16")
            machine_dir = src.parents[2]
            row = {**r, "mode": mode, "path": dst.relative_to(VC).as_posix(), "job": f"{r['job']}+wa",
                   "audio_s": round(len(mix) / RATE, 2), "sample_rate": RATE,
                   "notes": {**(r.get("notes") or {}), "effect": f"ward bed + Opus {OPUS_KBPS} kbps"},
                   "ts": datetime.now(timezone.utc).isoformat(timespec="seconds")}
            out = machine_dir / "effect" / "results.jsonl"
            out.parent.mkdir(parents=True, exist_ok=True)
            with out.open("a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
            made += 1
    print(f"{made} WhatsApp-style cop{'y' if made == 1 else 'ies'} made ({len(rows)} raw candidates)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
