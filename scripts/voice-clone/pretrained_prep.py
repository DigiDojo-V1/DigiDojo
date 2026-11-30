"""The pretrained pipeline's audio steps (metrics venv). Run through pretrained.py:

    python pretrained.py inspect <speaker>                 -> out/pretrained/<speaker>/inspect.json
    python pretrained.py segment <speaker> [--force] [--lang en]
    python pretrained.py refs    <speaker> [--use id,id,...] [--skip-check]

inspect: per recording, what will hurt the clone: sample rate and codec, loudness, noise floor
and SNR, clipping, bandwidth, mains hum, noise gating, and the language Whisper hears.

segment: splits every recording into utterances at real pauses in the audio (the energy
envelope; Whisper's word timings drift too much to cut on), preferring the pauses Whisper
large-v3 puts a sentence end at (1.5 to 15 s each). It transcribes each utterance on its own,
with word confidences, and cross-checks it against the long-form transcript. Writes
segments/<id>.wav and segments.tsv, which you review: `keep` is yes / check / no, and `text` must
be exactly what was said. Rows marked `check` need your call. Rerunning only adds recordings
that aren't in the TSV yet (so you can add audio later); --force redoes them all (the old TSV is
backed up).

refs: picks the hifi prompt (the run of consecutive kept utterances, 15 to 30 s, that sounds most
like the speaker overall, by ECAPA) and a ~60 s scoring reference from other utterances, ->
refs/ and refs.json. --use picks the prompt's utterances yourself.
"""

import csv
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

from asr import MLX_REPO, backend
from prepare import decode, ffmpeg, frame_db, normalise, probe_rate, resample, write

VC = Path(__file__).resolve().parent
REC = VC / "recordings" / "pretrained"
WORK = VC / "out" / "pretrained"
AUDIO_EXT = {".m4a", ".mp3", ".wav", ".aac", ".ogg", ".opus", ".flac", ".webm", ".caf", ".aiff"}
FRAME_S = 0.02

# Segmentation
MIN_UTT_S, SOFT_MAX_S, MAX_UTT_S = 1.5, 8.0, 15.0
MIN_PAUSE_S, LONG_PAUSE_S = 0.2, 0.7
LEAD_S, TAIL_S = 0.3, 0.4
# Flags: hard ones drop the utterance, soft ones ask for a check.
LOW_MEAN_P, LOW_MIN_P, LOW_LOGPROB = 0.80, 0.35, -0.5
DISAGREE_WER, NOISY_SNR_DB, MIN_KEEP_S = 0.10, 20.0, 1.0
TSV_FIELDS = ["id", "keep", "seconds", "snr_db", "conf", "spk_sim", "flags", "text", "whisper_words",
              "source", "start", "end"]
# Speaker check: ECAPA cosine to the dominant voice. The lab's baselines put the same person at
# ~0.7-0.8 and a different speaker at ~0.2-0.3.
OTHER_SPEAKER_SIM = 0.45
# References
REF_MIN_S, REF_MAX_S, REF_TARGET_S, FULL_S = 15.0, 30.0, 20.0, 60.0


def recordings(speaker: str) -> list[Path]:
    return sorted(p for p in (REC / speaker).glob("*") if p.suffix.lower() in AUDIO_EXT)


def file_id(path: Path) -> str:
    return "".join(c if c.isalnum() else "-" for c in path.stem.lower()).strip("-") or "rec"


# --- Whisper, with the details we need ----------------------------------------------------


def whisper(audio16k: np.ndarray, lang: str | None, words: bool) -> dict:
    """{language, text, segments: [{start, end, text, avg_logprob, no_speech_prob,
    compression_ratio, words: [{word, start, end, probability}]}]}"""
    if backend() == "mlx":
        import mlx_whisper

        out = mlx_whisper.transcribe(audio16k, path_or_hf_repo=MLX_REPO, language=lang,
                                     word_timestamps=words, condition_on_previous_text=False, verbose=None)
        return {"language": out.get("language"), "text": out["text"].strip(), "segments": [
            {k: s.get(k) for k in ("start", "end", "text", "avg_logprob", "no_speech_prob", "compression_ratio")}
            | {"words": [{k: w[k] for k in ("word", "start", "end", "probability")} for w in s.get("words", [])]}
            for s in out["segments"]]}
    import asr

    model = asr._backend[1]
    segs, info = model.transcribe(audio16k, language=lang, word_timestamps=words, beam_size=5,
                                  condition_on_previous_text=False)
    segs = list(segs)
    return {"language": info.language, "text": " ".join(s.text.strip() for s in segs).strip(), "segments": [
        {"start": s.start, "end": s.end, "text": s.text, "avg_logprob": s.avg_logprob,
         "no_speech_prob": s.no_speech_prob, "compression_ratio": s.compression_ratio,
         "words": [{"word": w.word, "start": w.start, "end": w.end, "probability": w.probability}
                   for w in (s.words or [])]} for s in segs]}


def flat_clipping(audio: np.ndarray) -> int:
    """Runs of 4+ samples stuck at the same full-scale value: real clipping. A decoded MP3 can go
    over 1.0 without being clipped (the overs are recoverable), so level alone isn't counted."""
    top = 0.99 * float(np.abs(audio).max(initial=0)) if np.abs(audio).max(initial=0) >= 0.98 else 2.0
    stuck = (np.abs(audio[1:]) >= top) & (np.abs(np.diff(audio)) < 1e-4)
    if not stuck.any():
        return 0
    edges = np.diff(np.concatenate(([0], stuck.astype(np.int8), [0])))
    return int(((np.flatnonzero(edges == -1) - np.flatnonzero(edges == 1)) >= 3).sum())


def tonal_pauses(audio: np.ndarray, rate: int, quiet: np.ndarray) -> float | None:
    """Median spectral flatness (100 Hz-8 kHz) in the pauses: noise is ~0.1+; a music bed under
    the voice is tonal, well under 0.05."""
    n, hop = 2048, int(FRAME_S * rate)
    idx = np.flatnonzero(quiet)
    if idx.size < 50:
        return None
    freqs = np.fft.rfftfreq(n, 1 / rate)
    band = (freqs > 100) & (freqs < 8000)
    vals = []
    for i in idx[:: max(1, idx.size // 300)]:
        x = audio[i * hop:i * hop + n]
        if len(x) == n:
            spec = np.abs(np.fft.rfft(x * np.hanning(n)))[band] ** 2 + 1e-12
            vals.append(float(np.exp(np.mean(np.log(spec))) / np.mean(spec)))
    return float(np.median(vals)) if vals else None


def levels(db: np.ndarray) -> tuple[float, float]:
    """(noise floor, speech level) in dBFS: the 10th and 95th percentile of 20 ms frames,
    ignoring digital silence."""
    valid = db[db > -100]
    if valid.size == 0:
        return -120.0, -120.0
    return float(np.percentile(valid, 10)), float(np.percentile(valid, 95))


# --- inspect -----------------------------------------------------------------------------


def ffprobe(path: Path) -> dict:
    out = subprocess.run([ffmpeg("ffprobe"), "-v", "error", "-print_format", "json", "-show_streams",
                          "-show_format", str(path)], capture_output=True, text=True, check=True).stdout
    data = json.loads(out)
    a = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), {})
    bitrate = a.get("bit_rate") or data.get("format", {}).get("bit_rate")
    return {"codec": a.get("codec_name"), "channels": a.get("channels"), "sample_rate": int(a.get("sample_rate", 0)),
            "bit_rate_kbps": round(int(bitrate) / 1000) if bitrate else None,
            "bits": a.get("bits_per_raw_sample") or a.get("bits_per_sample")}


def bandwidth_hz(audio: np.ndarray, rate: int, loud: np.ndarray) -> float:
    """Where the speech spectrum ends: the highest frequency within 50 dB of the spectral peak,
    averaged over loud frames. Phone-call or Bluetooth audio stops near 4 or 8 kHz."""
    n = 2048
    hop = int(FRAME_S * rate)
    idx = [i * hop for i in np.flatnonzero(loud) if i * hop + n <= len(audio)][:: max(1, int(loud.sum() // 400))]
    if not idx:
        return 0.0
    win = np.hanning(n)
    spec = np.mean([np.abs(np.fft.rfft(audio[i:i + n] * win)) ** 2 for i in idx], axis=0)
    spec_db = 10 * np.log10(spec + 1e-20)
    freqs = np.fft.rfftfreq(n, 1 / rate)
    above = np.flatnonzero(spec_db > spec_db.max() - 50)
    return float(freqs[above[-1]]) if above.size else 0.0


def hum(audio: np.ndarray, rate: int, quiet: np.ndarray) -> str | None:
    """Mains hum in the pauses: a 50 or 60 Hz peak (or its 2nd harmonic) well above its neighbours."""
    hop = int(FRAME_S * rate)
    idx = np.flatnonzero(quiet)
    if idx.size < 50:
        return None
    pauses = np.concatenate([audio[i * hop:(i + 1) * hop] for i in idx[:2000]])
    n = min(len(pauses), rate * 4)
    spec = np.abs(np.fft.rfft(pauses[:n] * np.hanning(n))) ** 2
    freqs = np.fft.rfftfreq(n, 1 / rate)

    def band(f, w=3.0):
        return float(spec[(freqs > f - w) & (freqs < f + w)].max(initial=1e-20))

    for base in (50, 60):
        for f in (base, 2 * base):
            around = np.median(spec[(freqs > f - 25) & (freqs < f + 25)]) + 1e-20
            if 10 * np.log10(band(f) / around) > 15:
                return f"{base} Hz"
    return None


def inspect(speaker: str) -> int:
    files = recordings(speaker)
    out_dir = WORK / speaker
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f"Whisper backend: {backend()}")
    report, total, speech_total = [], 0.0, 0.0
    for path in files:
        meta = ffprobe(path)
        rate = probe_rate(path)
        raw = decode(path, rate)
        dur = len(raw) / rate
        db = frame_db(raw, rate)
        floor, speech = levels(db)
        loud = db > floor + 15
        quiet = (db < floor + 6) & (db > -100)
        peak = float(np.abs(raw).max()) or 1e-9
        clips = flat_clipping(raw)
        overs = int((np.abs(raw) > 1.0).sum())
        flatness = tonal_pauses(raw, rate, quiet)
        digital = float(np.mean(db <= -100))
        bw = bandwidth_hz(raw, rate, loud)
        hummed = hum(raw, rate, quiet)
        # Language and a sample, from up to 30 s of the loudest stretch near the start.
        a16 = resample(raw, rate, 16000)
        first = int(np.flatnonzero(loud)[0] * FRAME_S * 16000) if loud.any() else 0
        heard = whisper(a16[first:first + 30 * 16000], None, words=False)
        speech_s = float(loud.sum() * FRAME_S)
        total += dur
        speech_total += speech_s
        warnings = []
        if rate < 16000:
            warnings.append(f"sample rate {rate} Hz is too low for a good clone (need 16 kHz+, ideally 44.1/48)")
        elif rate < 24000:
            warnings.append(f"sample rate {rate} Hz: usable, but 44.1 or 48 kHz keeps more of the voice")
        lossy = meta["codec"] not in ("pcm_s16le", "pcm_s24le", "pcm_f32le", "pcm_s32le", "flac", "alac")
        if lossy and meta["bit_rate_kbps"] and meta["bit_rate_kbps"] < 64:
            warnings.append(f"{meta['codec']} at {meta['bit_rate_kbps']} kbps: compression artefacts will be cloned too")
        if clips:
            warnings.append(f"{clips} clipped run(s): the utterances that contain them are dropped")
        if overs:
            warnings.append(f"decodes {overs} sample(s) over full scale (peak {20 * np.log10(peak):+.1f} dBFS): mastered "
                            "hot; the overs are recoverable, but listen for distortion")
        if flatness is not None and flatness < 0.05:
            warnings.append(f"the pauses are tonal (flatness {flatness:.2f}): likely a music bed under the voice. "
                            "Run `clean` before training, or the clone learns the music")
        if peak < 10 ** (-20 / 20):
            warnings.append(f"very quiet (peak {20 * np.log10(peak):.0f} dBFS): raising it raises the noise too")
        if speech - floor < 20:
            warnings.append(f"SNR ~{speech - floor:.0f} dB: noisy; the clone will copy the background")
        elif speech - floor < 30:
            warnings.append(f"SNR ~{speech - floor:.0f} dB: some background noise")
        if floor > -55:
            warnings.append(f"noise floor {floor:.0f} dBFS: audible room noise / hiss")
        if digital > 0.02 or floor < -85:
            warnings.append("pauses are (near) digital silence: the recorder's noise suppression or gate "
                            "was on; it can make a clone sound processed")
        if bw and bw < 7000:
            warnings.append(f"no content above ~{bw / 1000:.1f} kHz: band-limited (phone call, Bluetooth "
                            "headset or heavy compression)")
        if hummed:
            warnings.append(f"mains hum at {hummed} in the pauses")
        if heard["language"] not in (None, "en"):
            warnings.append(f"Whisper hears {heard['language']!r}, not English: the demo voice notes are English")
        if meta["channels"] and meta["channels"] > 1:
            warnings.append(f"{meta['channels']} channels: mixed down to mono (fine unless one side is silent)")
        row = {"file": path.name, **meta, "decoded_rate": rate, "seconds": round(dur, 1),
               "speech_seconds": round(speech_s, 1), "peak_dbfs": round(20 * np.log10(peak), 1),
               "noise_floor_dbfs": round(floor, 1), "speech_dbfs": round(speech, 1),
               "snr_db": round(speech - floor, 1), "clipped_runs": clips, "samples_over_full_scale": overs,
               "pause_flatness": None if flatness is None else round(flatness, 3), "digital_silence": round(digital, 3),
               "bandwidth_hz": round(bw), "hum": hummed, "language": heard["language"],
               "sample_text": heard["text"][:200], "warnings": warnings}
        report.append(row)
        print(f"\n{path.name}: {dur / 60:.1f} min ({speech_s / 60:.1f} min speech), {meta['codec']} "
              f"{meta['sample_rate']} Hz {meta['channels']} ch"
              + (f" {meta['bit_rate_kbps']} kbps" if meta["bit_rate_kbps"] else ""))
        print(f"  peak {row['peak_dbfs']} dBFS · floor {row['noise_floor_dbfs']} dBFS · speech "
              f"{row['speech_dbfs']} dBFS · SNR ~{row['snr_db']} dB · clipped runs {clips} · "
              f"content to {bw / 1000:.1f} kHz · language {heard['language']}")
        print(f"  heard: {heard['text'][:160]}")
        for w in warnings:
            print(f"  ! {w}")
        if not warnings:
            print("  no problems found")
    overall = []
    if speech_total < 5 * 60:
        overall.append(f"{speech_total / 60:.1f} min of speech in all: VoxCPM suggests 5 to 10 min to adapt a "
                       "speaker. It will still train; more audio helps.")
    (out_dir / "inspect.json").write_text(json.dumps({"files": report, "total_seconds": round(total, 1),
                                                     "speech_seconds": round(speech_total, 1),
                                                     "warnings": overall}, indent=1), encoding="utf-8")
    print(f"\n{len(files)} file(s), {total / 60:.1f} min, ~{speech_total / 60:.1f} min of speech")
    for w in overall:
        print(f"! {w}")
    print(f"Wrote {(out_dir / 'inspect.json').relative_to(VC)}")
    return 0


# --- segment -----------------------------------------------------------------------------


def wer(a: str, b: str) -> float:
    import jiwer
    from textnorm import norm

    ra, rb = norm(a, "en"), norm(b, "en")
    if not ra:
        return 0.0 if not rb else 1.0
    return float(jiwer.wer(ra, rb or "∅"))


def speech_mask(db: np.ndarray) -> tuple[np.ndarray, float, float]:
    """Speech frames: above max(floor + 10, speech - 35) dB, held for 3 frames (60 ms) so a click
    doesn't count. Returns (mask, floor, speech level)."""
    floor, speech = levels(db)
    loud = db > max(floor + 10, speech - 35)
    held = np.convolve(loud.astype(int), np.ones(3, dtype=int), mode="same") >= 2
    return held, floor, speech


def runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """[start, end) frame ranges where mask is true."""
    edges = np.diff(np.concatenate(([0], mask.astype(np.int8), [0])))
    return list(zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)))


def chunks(speech: np.ndarray) -> list[dict]:
    """Stretches of speech separated by pauses of MIN_PAUSE_S or more. Whisper's word timings can
    drift by half a second, so cuts come from the audio; Whisper only says which pauses end a
    sentence."""
    out = []
    for a, b in runs(speech):
        if out and (a - out[-1]["off"]) * FRAME_S < MIN_PAUSE_S:
            out[-1]["off"] = b
        else:
            out.append({"on": a, "off": b})
    return [{"on": c["on"] * FRAME_S, "off": c["off"] * FRAME_S} for c in out]


def sentence_end(words: list[dict], chunk: dict, next_on: float) -> bool:
    """Whether the last word Whisper places before the next stretch of speech ends a sentence."""
    before = [w for w in words if w["end"] <= next_on + 0.2 and w["end"] >= chunk["on"] - 0.8]
    return bool(before) and before[-1]["word"].strip()[-1:] in ".?!"


def group(parts: list[dict], words: list[dict]) -> list[tuple[int, int]]:
    """Chunk index ranges [i, j] per utterance: end at a sentence end or a long pause once past
    MIN_UTT_S, at any pause past SOFT_MAX_S, and at the longest pause seen before MAX_UTT_S."""
    utts, start, i = [], 0, 0
    while i < len(parts) - 1:
        dur = parts[i]["off"] - parts[start]["on"]
        pause = parts[i + 1]["on"] - parts[i]["off"]
        cut = None
        if dur >= MIN_UTT_S and (pause >= LONG_PAUSE_S or dur >= SOFT_MAX_S
                                 or sentence_end(words, parts[i], parts[i + 1]["on"])):
            cut = i
        elif parts[i + 1]["off"] - parts[start]["on"] > MAX_UTT_S:
            options = [k for k in range(start, i + 1) if parts[k]["off"] - parts[start]["on"] >= MIN_UTT_S]
            if options:
                cut = max(options, key=lambda k: parts[k + 1]["on"] - parts[k]["off"])
        if cut is not None:
            utts.append((start, cut))
            start = i = cut + 1
            continue
        i += 1
    if parts:
        utts.append((start, len(parts) - 1))
    return utts


def disagreement(alone: str, words: list[dict], start: float, end: float) -> float:
    """WER between the utterance transcribed on its own and the long-form words around it,
    allowing up to two words to spill over at either edge (timing drift)."""
    near = [w["word"] for w in words if start - 0.6 <= (w["start"] + w["end"]) / 2 <= end + 0.6]
    best = 1.0
    for a in range(0, min(3, len(near) + 1)):
        for b in range(0, min(3, len(near) - a + 1)):
            best = min(best, wer(alone, "".join(near[a:len(near) - b])))
    return best


def read_tsv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def write_tsv(path: Path, rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=TSV_FIELDS, delimiter="\t", extrasaction="ignore")
        w.writeheader()
        for r in sorted(rows, key=lambda r: r["id"]):
            w.writerow({k: str(r.get(k, "")).replace("\t", " ").replace("\n", " ") for k in TSV_FIELDS})


def segment_file(path: Path, fid: str, lang: str, seg_dir: Path) -> tuple[list[dict], dict]:
    rate = probe_rate(path)
    raw = decode(path, rate)
    audio, gain_db = normalise(raw)
    db = frame_db(audio, rate)
    speech, floor, level = speech_mask(db)
    t0 = time.perf_counter()
    long = whisper(resample(audio, rate, 16000), lang, words=True)
    words = [w for s in long["segments"] for w in s["words"] if w["word"].strip()]
    parts = chunks(speech)
    dur = len(audio) / rate
    rows, details = [], {}
    for n, (i, j) in enumerate(group(parts, words), 1):
        # Cut in the middle of the pause either side, at most LEAD_S / TAIL_S from the speech.
        prev_off = parts[i - 1]["off"] if i > 0 else 0.0
        next_on = parts[j + 1]["on"] if j + 1 < len(parts) else dur
        start = max((prev_off + parts[i]["on"]) / 2, parts[i]["on"] - LEAD_S, 0.0)
        end = min((parts[j]["off"] + next_on) / 2, parts[j]["off"] + TAIL_S, dur)
        s_i, e_i = int(start * rate), int(end * rate)
        clip = audio[s_i:e_i].copy()
        fade = min(len(clip) // 4, int(0.01 * rate))
        if fade:
            clip[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
            clip[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
        uid = f"{fid}-{n:03d}"
        write(seg_dir / f"{uid}.wav", clip, rate)
        alone = whisper(resample(clip, rate, 16000), lang, words=True)
        probs = [w["probability"] for s in alone["segments"] for w in s["words"]]
        segs = alone["segments"]
        mismatch = disagreement(alone["text"], words, start, end)
        seg_db = frame_db(clip, rate)
        snr = levels(seg_db)[1] - floor
        edge = max(float(seg_db[:2].max(initial=-120)), float(seg_db[-2:].max(initial=-120)))
        flags, hard = [], False
        for flag, bad, is_hard in (
            ("clipped", flat_clipping(raw[s_i:e_i]) > 0, True),
            ("noisy", snr < NOISY_SNR_DB, True),
            ("short", len(clip) / rate < MIN_KEEP_S, True),
            ("no-speech", not alone["text"] or max((s.get("no_speech_prob") or 0) for s in segs) > 0.5, True),
            ("low-conf", not probs or float(np.mean(probs)) < LOW_MEAN_P or min(probs) < LOW_MIN_P
             or float(np.mean([s.get("avg_logprob") or 0 for s in segs])) < LOW_LOGPROB, False),
            ("asr-disagree", mismatch > DISAGREE_WER, False),
            ("edge-cut", edge > max(floor + 20, level - 25), False),
            ("repeat", max((s.get("compression_ratio") or 0) for s in segs) > 2.4, False),
            ("long", len(clip) / rate > MAX_UTT_S + 3, False),
            ("digits", any(c.isdigit() for c in alone["text"]), False),
        ):
            if bad:
                flags.append(flag)
                hard = hard or is_hard
        keep = "no" if hard else ("check" if flags else "yes")
        near = "".join(w["word"] for w in words if start <= (w["start"] + w["end"]) / 2 <= end).strip()
        rows.append({"id": uid, "keep": keep, "seconds": f"{len(clip) / rate:.2f}", "snr_db": f"{snr:.0f}",
                     "conf": f"{float(np.mean(probs)) if probs else 0:.2f}", "flags": ",".join(flags),
                     "text": alone["text"], "whisper_words": near, "source": path.name,
                     "start": f"{start:.2f}", "end": f"{end:.2f}"})
        details[uid] = {"words": [w for s in segs for w in s["words"]], "disagreement_wer": round(mismatch, 3),
                        "rate": rate, "gain_db": round(gain_db, 2)}
    print(f"  {path.name}: {len(rows)} utterance(s) in {time.perf_counter() - t0:.0f} s "
          f"(language {long['language']})")
    return rows, details


def speaker_check(rows: list[dict], seg_dir: Path) -> None:
    """Mark utterances that don't sound like the dominant voice (a second presenter, an
    interviewer). The centroid is re-estimated without the least typical fifth, so another
    speaker doesn't pull it. Rows scored on an earlier run (and maybe hand-edited) are left alone."""
    from score import embed

    emb = {r["id"]: embed(seg_dir / f"{r['id']}.wav") for r in rows}
    if len(emb) < 3:
        return
    ids = list(emb)
    vecs = np.stack([emb[i] for i in ids])
    centroid = vecs.mean(axis=0)
    for _ in range(2):
        centroid /= np.linalg.norm(centroid)
        sims = vecs @ centroid
        core = sims >= np.percentile(sims, 20)
        centroid = vecs[core].mean(axis=0)
    centroid /= np.linalg.norm(centroid)
    sim = dict(zip(ids, (vecs @ centroid).tolist()))
    for r in rows:
        if r["id"] not in sim or r.get("spk_sim"):
            continue
        r["spk_sim"] = f"{sim[r['id']]:.2f}"
        if sim[r["id"]] < OTHER_SPEAKER_SIM:
            r["flags"] = ",".join(filter(None, [r["flags"], "other-speaker"]))
            r["keep"] = "no"


def segment(speaker: str, force: bool, lang: str) -> int:
    out_dir = WORK / speaker
    seg_dir = out_dir / "segments"
    tsv = out_dir / "segments.tsv"
    seg_dir.mkdir(parents=True, exist_ok=True)
    old = read_tsv(tsv)
    if force and old:
        backup = tsv.with_name(f"segments.tsv.bak-{time.strftime('%Y%m%d-%H%M%S')}")
        shutil.copyfile(tsv, backup)
        print(f"Backed up your segments.tsv to {backup.relative_to(VC)}")
        for p in seg_dir.glob("*.wav"):
            p.unlink()
        old = []
    done = {r["source"] for r in old}
    details_path = out_dir / "segments.json"
    details = json.loads(details_path.read_text(encoding="utf-8")) if details_path.exists() else {}
    print(f"Whisper backend: {backend()}")
    rows = list(old)
    ids = {file_id(p) for p in recordings(speaker)}
    if len(ids) < len(recordings(speaker)):
        sys.exit("two recordings map to the same id (names differ only in punctuation/case): rename one")
    for path in recordings(speaker):
        if path.name in done:
            print(f"  {path.name}: already in segments.tsv (--force to redo)")
            continue
        new, det = segment_file(path, file_id(path), lang, seg_dir)
        rows += new
        details.update(det)
    speaker_check(rows, seg_dir)
    write_tsv(tsv, rows)
    details_path.write_text(json.dumps(details, ensure_ascii=False), encoding="utf-8")

    by = {k: [r for r in rows if r["keep"] == k] for k in ("yes", "check", "no")}
    secs = {k: sum(float(r["seconds"]) for r in v) for k, v in by.items()}
    print(f"\n{len(rows)} utterances: {len(by['yes'])} keep ({secs['yes'] / 60:.1f} min), "
          f"{len(by['check'])} to check ({secs['check'] / 60:.1f} min), {len(by['no'])} dropped "
          f"({secs['no'] / 60:.1f} min)")
    counts: dict[str, int] = {}
    for r in rows:
        for f in filter(None, r["flags"].split(",")):
            counts[f] = counts.get(f, 0) + 1
    if counts:
        print("flags: " + ", ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    if by["check"]:
        print("\nTo check (listen to segments/<id>.wav, fix `text`, set keep to yes or no):")
        for r in by["check"]:
            print(f"  {r['id']}  conf {r['conf']}  [{r['flags']}]")
            print(f"      alone: {r['text']}")
            if "asr-disagree" in r["flags"]:
                print(f"      long-form: {r['whisper_words']}")
    if by["no"]:
        print("\nDropped (set keep to yes if you disagree):")
        for r in by["no"]:
            print(f"  {r['id']}  [{r['flags']}]  {r['text'][:80]}")
    print(f"\nReview {tsv.relative_to(VC)}: exact transcripts matter for training and the hifi prompt.")
    return 0


# --- refs ---------------------------------------------------------------------------------


def refs(speaker: str, use: list[str] | None, allow_check: bool) -> int:
    from score import embed  # ECAPA, as the lab scores clips

    out_dir = WORK / speaker
    rows = read_tsv(out_dir / "segments.tsv")
    if not rows:
        sys.exit("No segments.tsv yet: python pretrained.py segment <speaker>")
    pending = [r["id"] for r in rows if r["keep"] == "check"]
    if pending and not allow_check:
        sys.exit(f"{len(pending)} utterance(s) still marked check ({', '.join(pending[:8])}"
                 f"{'…' if len(pending) > 8 else ''}): set keep to yes or no in segments.tsv, or pass --skip-check")
    kept = [r for r in rows if r["keep"] == "yes" and r["text"].strip()]
    if not kept:
        sys.exit("No utterances with keep=yes")
    seg_dir = out_dir / "segments"
    emb = {r["id"]: embed(seg_dir / f"{r['id']}.wav") for r in kept}
    centroid = np.mean(list(emb.values()), axis=0)
    centroid /= np.linalg.norm(centroid)
    sim = {k: float(np.dot(v, centroid)) for k, v in emb.items()}

    if use:
        missing = [u for u in use if u not in emb]
        if missing:
            sys.exit(f"not kept utterance ids: {', '.join(missing)}")
        chosen = use
    else:
        # Runs of consecutive kept utterances from one recording (no dropped one in between).
        order = sorted(rows, key=lambda r: r["id"])
        runs, cur = [], []
        for r in order:
            if r["keep"] == "yes" and r["text"].strip() and (not cur or cur[-1]["source"] == r["source"]):
                cur.append(r)
            else:
                if cur:
                    runs.append(cur)
                cur = [r] if r["keep"] == "yes" and r["text"].strip() else []
        if cur:
            runs.append(cur)
        best, best_score = None, -9.0
        for run in runs:
            for a in range(len(run)):
                total = 0.0
                for b in range(a, len(run)):
                    total += float(run[b]["seconds"])
                    if total > REF_MAX_S:
                        break
                    if total >= REF_MIN_S:
                        window = run[a:b + 1]
                        # Acronyms ("IS", "ICT") read ambiguously as text, so the prompt's
                        # transcript and audio disagree: avoid them.
                        acronyms = sum(len(re.findall(r"\b[A-Z]{2,}\b", r["text"])) for r in window)
                        score = (np.mean([sim[r["id"]] for r in window])
                                 + 0.02 * min(float(r["conf"]) for r in window)
                                 - 0.002 * abs(total - REF_TARGET_S) - 0.03 * acronyms)
                        if score > best_score:
                            best, best_score = [r["id"] for r in window], score
        if best is None:
            # No 15 s run: take the most typical utterances until 15 s, in story order.
            ranked = sorted(kept, key=lambda r: -sim[r["id"]])
            best, total = [], 0.0
            for r in ranked:
                if total >= REF_MIN_S:
                    break
                best.append(r["id"])
                total += float(r["seconds"])
            best.sort()
        chosen = best

    by_id = {r["id"]: r for r in rows}

    def build(name: str, ids: list[str], kind: str) -> dict:
        parts, rate = [], None
        for uid in ids:
            audio, sr = sf.read(str(seg_dir / f"{uid}.wav"), dtype="float32")
            if rate not in (None, sr):
                audio = resample(audio, sr, rate)
            rate = rate or sr
            parts.append(audio)
        audio = np.concatenate(parts)
        ref_dir = out_dir / "refs"
        ref_dir.mkdir(parents=True, exist_ok=True)
        write(ref_dir / f"{name}.native.wav", audio, rate)
        write(ref_dir / f"{name}.16k.wav", resample(audio, rate, 16000), 16000)
        rel = (out_dir / "refs").relative_to(VC).as_posix()
        return {"kind": kind, "lang": "en", "seconds": round(len(audio) / rate, 2), "native_rate": rate,
                "transcript": " ".join(by_id[u]["text"].strip() for u in ids), "utterances": ids,
                "files": {"native": f"{rel}/{name}.native.wav", "16k": f"{rel}/{name}.16k.wav"}}

    # en-short: the hifi prompt. en-full: ~60 s of other typical utterances, for scoring.
    others = sorted((r for r in kept if r["id"] not in chosen), key=lambda r: -sim[r["id"]])
    full, total = [], 0.0
    for r in others:
        if total >= FULL_S:
            break
        full.append(r["id"])
        total += float(r["seconds"])
    manifest = {"refs": {"en-short": build("en-short", chosen, "short")}}
    if full:
        manifest["refs"]["en-full"] = build("en-full", sorted(full), "full")
    (out_dir / "refs.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    p = manifest["refs"]["en-short"]
    print(f"hifi prompt (en-short): {p['seconds']} s from {', '.join(chosen)}")
    print(f"  ECAPA similarity to the speaker's average: "
          + ", ".join(f"{sim[u]:.3f}" for u in chosen) + f" (all kept: median {np.median(list(sim.values())):.3f})")
    print(f"  transcript: {p['transcript']}")
    if "en-full" in manifest["refs"]:
        print(f"scoring reference (en-full): {manifest['refs']['en-full']['seconds']} s from {len(full)} utterances")
    print(f"Listen: {(out_dir / 'refs' / 'en-short.native.wav').relative_to(VC)}. Not right? "
          "python pretrained.py refs <speaker> --use id,id,...")
    return 0


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        sys.exit(__doc__)
    cmd, speaker, rest = argv[0], argv[1], argv[2:]
    if cmd == "inspect":
        return inspect(speaker)
    if cmd == "segment":
        lang = rest[rest.index("--lang") + 1] if "--lang" in rest else "en"
        return segment(speaker, "--force" in rest, lang)
    if cmd == "refs":
        use = rest[rest.index("--use") + 1].split(",") if "--use" in rest else None
        return refs(speaker, use, "--skip-check" in rest)
    sys.exit(f"unknown command {cmd}\n{__doc__}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
