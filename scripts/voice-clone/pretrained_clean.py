"""Clean every utterance with ZipEnhancer (voxcpm2 venv; the denoiser VoxCPM2 ships with).

    python pretrained.py clean <speaker> [--force]

Promo and lecture videos often have a music bed or room noise under the voice. Fine-tuned on
that, the clone learns to make it too. This writes segments-clean/<id>.wav (16 kHz mono, the rate
the training's audio encoder takes, peak -1 dBFS) next to the raw segments/. `refs`, `train` and
`generate` then use the clean copies; pass --raw to them to use the originals. Listen to a few
pairs first: a denoiser can also dull the voice.
"""

import csv
import sys
import tempfile
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

VC = Path(__file__).resolve().parent
WORK = VC / "out" / "pretrained"
MODEL = "iic/speech_zipenhancer_ans_multiloss_16k_base"
RATE = 16_000


def main(argv: list[str]) -> int:
    if not argv:
        sys.exit(__doc__)
    speaker, force = argv[0], "--force" in argv[1:]
    work = WORK / speaker
    tsv = work / "segments.tsv"
    if not tsv.exists():
        sys.exit("No segments.tsv yet: python pretrained.py segment <speaker>")
    with tsv.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    src_dir, out_dir = work / "segments", work / "segments-clean"
    out_dir.mkdir(parents=True, exist_ok=True)
    todo = [r for r in rows if force or not (out_dir / f"{r['id']}.wav").exists()]
    print(f"{len(rows)} utterances, {len(todo)} to clean")
    if not todo:
        return 0
    from modelscope.pipelines import pipeline
    from modelscope.utils.constant import Tasks

    ans = pipeline(Tasks.acoustic_noise_suppression, model=MODEL)
    with tempfile.TemporaryDirectory(prefix="clean-") as tmp:
        for i, r in enumerate(todo, 1):
            audio, sr = sf.read(str(src_dir / f"{r['id']}.wav"), dtype="float32", always_2d=True)
            audio = librosa.resample(audio.mean(axis=1), orig_sr=sr, target_sr=RATE) if sr != RATE else audio.mean(axis=1)
            src, dst = Path(tmp) / "in.wav", Path(tmp) / "out.wav"
            sf.write(str(src), audio, RATE, subtype="PCM_16")
            ans(str(src), output_path=str(dst))
            clean, csr = sf.read(str(dst), dtype="float32")
            if csr != RATE:
                clean = librosa.resample(clean, orig_sr=csr, target_sr=RATE)
            peak = float(np.abs(clean).max()) or 1.0
            clean = np.clip(clean * (10 ** (-1 / 20) / peak), -1, 1)
            sf.write(str(out_dir / f"{r['id']}.wav"), clean, RATE, subtype="PCM_16")
            if i % 10 == 0 or i == len(todo):
                print(f"  {i}/{len(todo)}")
    print(f"Wrote {out_dir.relative_to(VC)}/. Compare a few with segments/ by ear.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
