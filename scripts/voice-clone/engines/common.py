"""Shared job/result contract for the engine scripts (runs inside each engine's venv).

An engine script is called as

    <venv python> engines/<engine>.py <jobfile.json>

The job file (written by run.py) holds {"engine", "machine", "device", "jobs": [...]}; each job
comes from matrix.build_jobs(). The script loads its model once, runs every job, writes each
clip as a 16-bit WAV at the engine's native rate, and appends one JSON row per job to
out/<machine>/<engine>/results.jsonl (or <results_root>/<machine>/<engine>/ when the job file
sets `results_root`):

    {job, engine, mode, machine, ref, ref_seconds, line, take, seed, path, status, error,
     device, sample_rate, load_s, gen_s, wall_s, audio_s, rtf, notes, ts}

status is "ok" or "error"; an error never stops the run.

Every engine module exposes the same core, reusable later as a server:

    load(device, **opts) -> device actually used
    clone(ref_wav, ref_text | None, text, lang, **opts) -> (np.ndarray float32 mono, sample_rate)
"""

import json
import os
import random
import sys
import time
import traceback
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import soundfile as sf

VC = Path(__file__).resolve().parent.parent


def seed_everything(seed: int | None) -> None:
    if seed is None:
        return
    random.seed(seed)
    np.random.seed(seed)
    try:
        import torch
    except ImportError:
        return
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def write_wav(path: Path, audio: np.ndarray, rate: int) -> float:
    """16-bit PCM WAV, written to a temp file first so a crash never leaves half a clip."""
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        raise RuntimeError("engine returned empty audio")
    if not np.isfinite(audio).all():
        raise RuntimeError("engine returned NaN/inf audio")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".part")
    sf.write(str(tmp), np.clip(audio, -1.0, 1.0), rate, subtype="PCM_16", format="WAV")
    tmp.replace(path)
    return audio.size / rate


def ref_path(job: dict) -> str | None:
    ref = job["ref"]
    rel = ref["files"].get(ref["file"])
    return str(VC / rel) if rel else None


def log(msg: str) -> None:
    print(msg, flush=True)


def run(engine_name: str, load, clone, jobfile: str, *, prepare=None, finish=None) -> int:
    """Load the model once, run every job, record each result. Returns a process exit code.

    prepare(jobs) may return a dict of extra notes (or raise to fail every job cleanly);
    finish() runs at the end even after errors (e.g. freeing GPU memory, deleting a cloud voice).
    """
    spec = json.loads(Path(jobfile).read_text(encoding="utf-8"))
    jobs = spec["jobs"]
    machine = spec["machine"]
    # The pretrained pipeline keeps its candidates apart: out/pretrained/<speaker>/<machine>/...
    results_root = VC / spec.get("results_root", "out")
    results_path = results_root / machine / engine_name / "results.jsonl"
    results_path.parent.mkdir(parents=True, exist_ok=True)

    def record(job, **fields):
        row = {
            "job": job["id"], "engine": engine_name, "mode": job["mode"], "machine": machine,
            "ref": job["ref"]["name"], "ref_kind": job["ref"]["kind"], "ref_lang": job["ref"]["lang"],
            "ref_seconds": job["ref"].get("seconds"), "line": job["line"]["id"],
            "line_lang": job["line"]["lang"], "take": job["take"], "seed": job.get("seed"),
            "path": job["out"], "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            **fields,
        }
        with results_path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    notes = {}
    t0 = time.perf_counter()
    try:
        if prepare:
            notes = prepare(jobs) or {}
        device = load(spec["device"], jobs=jobs)
    except Exception as e:
        log(f"[{engine_name}] load failed: {e}")
        traceback.print_exc()
        for job in jobs:
            record(job, status="error", error=f"load failed: {e}", device=spec["device"])
        if finish:
            finish()
        return 1
    load_s = time.perf_counter() - t0
    log(f"[{engine_name}] loaded on {device} in {load_s:.1f} s; {len(jobs)} job(s)")

    failures = 0
    try:
        for i, job in enumerate(jobs, 1):
            label = f"[{i}/{len(jobs)}] {engine_name} {job['mode']} {job['ref']['name']} -> {job['line']['id']} t{job['take']}"
            seed_everything(job.get("seed"))
            t1 = time.perf_counter()
            try:
                result = clone(ref_path(job), job["ref"].get("transcript"), job["line"]["text"],
                               job["line"]["lang"], job=job, **job.get("opts", {}))
                audio, rate = result[0], result[1]
                extra = result[2] if len(result) > 2 else {}
                gen_s = time.perf_counter() - t1
                audio_s = write_wav(VC / job["out"], audio, rate)
                record(job, status="ok", error=None, device=extra.pop("device", device), sample_rate=rate,
                       load_s=round(load_s, 2), gen_s=round(gen_s, 2), wall_s=round(gen_s, 2),
                       audio_s=round(audio_s, 2), rtf=round(gen_s / audio_s, 3),
                       notes={**notes, **extra} or None)
                log(f"{label}  {gen_s:.1f} s for {audio_s:.1f} s audio (RTF {gen_s / audio_s:.2f})")
            except KeyboardInterrupt:
                raise
            except Exception as e:
                failures += 1
                record(job, status="error", error=f"{type(e).__name__}: {e}", device=device,
                       load_s=round(load_s, 2), gen_s=round(time.perf_counter() - t1, 2))
                log(f"{label}  FAILED: {type(e).__name__}: {e}")
                if os.environ.get("VOICE_CLONE_TRACEBACK"):
                    traceback.print_exc()
    finally:
        if finish:
            finish()
    log(f"[{engine_name}] done: {len(jobs) - failures} ok, {failures} failed")
    return 0 if failures == 0 else 2


def main(engine_name: str, load, clone, **kw) -> None:
    if len(sys.argv) != 2:
        sys.exit(f"usage: python engines/{engine_name}.py <jobfile.json>")
    sys.exit(run(engine_name, load, clone, sys.argv[1], **kw))
