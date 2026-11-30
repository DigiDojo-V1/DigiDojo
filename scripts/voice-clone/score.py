"""Score every generated clip (metrics venv) -> out/results.csv, out/baselines.csv, out/summary.json.

    python run.py score               # or: .venvs/metrics/bin/python score.py

- Speaker similarity: SpeechBrain ECAPA (speechbrain/spkrec-ecapa-voxceleb) cosine similarity.
  `similarity` is against the friend's *full* recording in the clip's language (hi-full for a
  Hindi line, en-full for English); `sim_ref` is against the exact reference the clip was made
  from. A clip made from en-full and scored against en-full has a small home advantage.
- Baselines (out/baselines.csv) show what the numbers mean on this setup: the same real person
  across recordings (en-full vs hi-full, en-short vs en-full, hi-short vs hi-full), and a
  different speaker (the app's stock edge-tts male voices in public/voices/trust-me-bro/).
- Intelligibility: Whisper large-v3 on each clip, in the line's language. WER for English, CER
  for Hindi, after textnorm (punctuation, nukta, digits). scam-hi-roman is scored against the
  Devanagari scam-hi-deva text (Whisper writes Hindi in Devanagari).
- Timings come from the engines' results.jsonl.

With `--root out/pretrained/<speaker>` it scores the pretrained pipeline's candidates instead
(pretrained.py score): references from <root>/refs.json, lines from <root>/lines.json, results
and cache under <root>.

Rows from every out/<machine>/ present are merged. Results are cached in out/score-cache.json
(keyed on path, size and mtime), so rerunning only scores new clips. The numbers are a guide;
the listening page decides.
"""

import csv
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import jiwer
import numpy as np
import torch

from asr import backend, load_16k, transcribe
from textnorm import norm

VC = Path(__file__).resolve().parent
OUT = VC / "out"
REFS_FILE = VC / "recordings" / "prepared" / "manifest.json"
LINES_FILE = VC / "lines.json"
CACHE = OUT / "score-cache.json"
ECAPA = "speechbrain/spkrec-ecapa-voxceleb"
STOCK_VOICES = sorted((VC.parent.parent / "public" / "voices" / "trust-me-bro" / "bhai-urgent").glob("*.mp3"))

FIELDS = ["machine", "engine", "mode", "device", "ref", "ref_kind", "ref_lang", "ref_seconds", "line",
          "line_lang", "take", "similarity", "sim_ref", "wer", "cer", "gen_seconds", "audio_seconds",
          "rtf", "load_seconds", "sample_rate", "status", "error", "asr", "path"]

_encoder = None


def encoder():
    global _encoder
    if _encoder is None:
        from speechbrain.inference.speaker import EncoderClassifier
        from speechbrain.utils.fetching import LocalStrategy

        _encoder = EncoderClassifier.from_hparams(
            source=ECAPA, savedir=str(VC / ".venvs" / "models" / "ecapa"), run_opts={"device": "cpu"},
            local_strategy=LocalStrategy.COPY,  # Windows can't symlink without admin rights
        )
    return _encoder


def embed(path: Path) -> np.ndarray:
    wav = torch.from_numpy(load_16k(path))[None]
    with torch.no_grad():
        e = encoder().encode_batch(wav).reshape(-1)
    return (e / e.norm()).numpy()


def cos(a: np.ndarray, b: np.ndarray) -> float:
    return round(float(np.dot(a, b)), 4)


def load_rows() -> list[dict]:
    """Latest row per clip path across every machine and engine; failures kept if no success."""
    latest: dict[str, dict] = {}
    for f in sorted(OUT.glob("*/*/results.jsonl")):
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            prev = latest.get(row["path"])
            if prev and prev["status"] == "ok" and row["status"] != "ok":
                continue  # a later failed retry doesn't hide a good clip
            latest[row["path"]] = row
    return [r for r in latest.values() if r["status"] != "ok" or (VC / r["path"]).exists()]


def main() -> int:
    manifest = json.loads(REFS_FILE.read_text(encoding="utf-8"))["refs"]
    lines = {l["id"]: l for l in json.loads(LINES_FILE.read_text(encoding="utf-8"))["lines"]}
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}

    def cached(path: Path, kind: str, fn):
        st = path.stat()
        key = f"{Path(os.path.relpath(path, VC)).as_posix()}|{st.st_size}|{int(st.st_mtime)}|{kind}"
        if key not in cache:
            v = fn()
            cache[key] = v.tolist() if isinstance(v, np.ndarray) else v
        v = cache[key]
        return np.asarray(v, dtype=np.float32) if kind == "emb" else v

    def ref_emb(name: str) -> np.ndarray | None:
        ref = manifest.get(name)
        return cached(VC / ref["files"]["16k"], "emb", lambda: embed(VC / ref["files"]["16k"])) if ref else None

    print(f"Whisper backend: {backend()}")
    # Baselines: the same real person across recordings, and a different (stock) speaker.
    baselines = []
    pairs = [("en-full", "hi-full", "same person, other language"),
             ("en-short", "en-full", "same person, same language"),
             ("hi-short", "hi-full", "same person, same language")]
    for a, b, what in pairs:
        ea, eb = ref_emb(a), ref_emb(b)
        if ea is not None and eb is not None:
            baselines.append({"a": a, "b": b, "what": what, "similarity": cos(ea, eb)})
    for stock in STOCK_VOICES:
        es = cached(stock, "emb", lambda: embed(stock))
        for full in ("en-full", "hi-full"):
            ef = ref_emb(full)
            if ef is not None:
                baselines.append({"a": f"stock:{stock.stem}", "b": full,
                                  "what": "different speaker (stock male TTS voice)", "similarity": cos(es, ef)})

    rows = load_rows()
    out_rows = []
    for i, r in enumerate(sorted(rows, key=lambda r: r["path"]), 1):
        row = {k: r.get(k) for k in ("machine", "engine", "mode", "device", "ref", "ref_kind", "ref_lang",
                                     "ref_seconds", "line", "line_lang", "take", "sample_rate", "status",
                                     "error", "path")}
        row.update(gen_seconds=r.get("gen_s"), audio_seconds=r.get("audio_s"), rtf=r.get("rtf"),
                   load_seconds=r.get("load_s"))
        if r["status"] == "ok":
            clip = VC / r["path"]
            e = cached(clip, "emb", lambda: embed(clip))
            full = ref_emb(f"{r['line_lang']}-full")
            used = ref_emb(r["ref"])
            row["similarity"] = cos(e, full) if full is not None else None
            row["sim_ref"] = cos(e, used) if used is not None else None
            line = lines[r["line"]]
            target = lines.get(line.get("scoreAgainst", ""), line)["text"]
            heard = cached(clip, f"asr-{r['line_lang']}", lambda: transcribe(clip, r["line_lang"]))
            row["asr"] = heard
            ref_n, hyp_n = norm(target, r["line_lang"]), norm(heard, r["line_lang"])
            if r["line_lang"] == "en":
                row["wer"] = round(jiwer.wer(ref_n, hyp_n or "∅"), 3)
            else:
                row["cer"] = round(jiwer.cer(ref_n, hyp_n or "∅"), 3)
            print(f"[{i}/{len(rows)}] {r['path']}  sim {row['similarity']}  "
                  f"{'WER' if row.get('wer') is not None else 'CER'} {row.get('wer', row.get('cer'))}")
        out_rows.append(row)
        if i % 10 == 0:
            CACHE.write_text(json.dumps(cache), encoding="utf-8")
    CACHE.write_text(json.dumps(cache), encoding="utf-8")

    with (OUT / "results.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(out_rows)
    with (OUT / "baselines.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["a", "b", "what", "similarity"])
        w.writeheader()
        w.writerows(baselines)

    # Summary: engine/mode × output language × reference length.
    groups = defaultdict(list)
    for row in out_rows:
        if row["status"] == "ok":
            groups[(row["engine"], row["mode"], row["line_lang"], row["ref_kind"])].append(row)
    summary = []
    for (engine, mode, lang, kind), rs in sorted(groups.items()):
        err = [x["wer"] if lang == "en" else x["cer"] for x in rs]
        summary.append({
            "engine": engine, "mode": mode, "lang": lang, "ref_kind": kind, "n": len(rs),
            "similarity": round(float(np.mean([x["similarity"] for x in rs])), 3),
            "metric": "WER" if lang == "en" else "CER",
            "error": round(float(np.mean(err)), 3),
            "rtf": round(float(np.mean([x["rtf"] for x in rs])), 2),
            "gen_seconds": round(float(np.mean([x["gen_seconds"] for x in rs])), 1),
        })
    failures = [{k: r[k] for k in ("engine", "mode", "ref", "line", "error")} for r in out_rows if r["status"] != "ok"]
    (OUT / "summary.json").write_text(json.dumps({"baselines": baselines, "summary": summary,
                                                  "failures": failures}, ensure_ascii=False, indent=1),
                                      encoding="utf-8")

    print("\nBaselines (ECAPA cosine):")
    for b in baselines:
        print(f"  {b['similarity']:.3f}  {b['a']} vs {b['b']}  ({b['what']})")
    print(f"\n{'engine':<11}{'mode':<17}{'lang':<5}{'ref':<7}{'n':>3}{'sim':>7}{'err':>12}{'RTF':>7}")
    for s in summary:
        print(f"{s['engine']:<11}{s['mode']:<17}{s['lang']:<5}{s['ref_kind']:<7}{s['n']:>3}"
              f"{s['similarity']:>7.3f}{s['metric']:>6} {s['error']:.3f}{s['rtf']:>7.2f}")
    if failures:
        print(f"\n{len(failures)} failed clip(s): see out/summary.json")
    where = os.path.relpath(OUT, VC)
    print(f"\nWrote {where}/results.csv ({len(out_rows)} rows), {where}/baselines.csv, {where}/summary.json")
    return 0


if __name__ == "__main__":
    os.chdir(VC)
    if sys.argv[1:2] == ["--root"] and len(sys.argv) == 3:
        OUT = (VC / sys.argv[2]).resolve()
        REFS_FILE, LINES_FILE, CACHE = OUT / "refs.json", OUT / "lines.json", OUT / "score-cache.json"
    elif len(sys.argv) > 1:
        sys.exit("usage: score.py [--root <dir under scripts/voice-clone>]")
    sys.exit(main())
