"""LoRA fine-tune of VoxCPM2 on one speaker (voxcpm2 venv), with the VoxCPM repo's own training
script pinned to the release that matches the installed package.

    python pretrained.py train <speaker> [--iters 500] [--batch 2] [--accum 4] [--raw]
                                         [--skip-check] [--lr 1e-4] [--run NAME] [--dry-run]

Data: every utterance in segments.tsv with keep=yes and a transcript, from segments-clean/
(after `clean`) or segments/ (--raw). About 5% (2 to 6 utterances) is held out for validation.
Writes out/pretrained/<speaker>/train/<run>/: train.jsonl, val.jsonl, config.yaml, train-*.log,
and checkpoints/step_XXXXXXX/ + checkpoints/latest/ (lora_weights.safetensors, lora_config.json).
`generate` uses the newest run's latest checkpoint unless told otherwise. Interrupting with
Ctrl-C saves a checkpoint; rerunning the same --run resumes from it.

The repo is not installed from pip here: train needs scripts/voice-clone/.vendor/VoxCPM at
VOXCPM_COMMIT (see the lab README for the one-time clone). Its src/voxcpm is identical to the
installed voxcpm 2.0.3, so training and inference run the same model code.
"""

import csv
import json
import os
import subprocess
import sys
import time
import zlib
from pathlib import Path

VC = Path(__file__).resolve().parent
WORK = VC / "out" / "pretrained"
REPO = VC / ".vendor" / "VoxCPM"
VOXCPM_COMMIT = "19b6bf7590025418821a86dcb817504e0ad7e5df"  # tag 2.0.3 = the installed voxcpm
MODEL_ID = "openbmb/VoxCPM2"

# From the repo's conf/voxcpm_v2/voxcpm_finetune_lora.yaml, sized for ~5-10 min of one voice.
LORA = {"enable_lm": True, "enable_dit": True, "enable_proj": False, "r": 32, "alpha": 32, "dropout": 0.0}


def opt(args: list[str], name: str, default: str) -> str:
    return args[args.index(name) + 1] if name in args else default


def main(argv: list[str]) -> int:
    if not argv:
        sys.exit(__doc__)
    speaker, args = argv[0], argv[1:]
    raw, dry = "--raw" in args, "--dry-run" in args
    iters = int(opt(args, "--iters", "500"))
    batch = int(opt(args, "--batch", "2"))
    accum = int(opt(args, "--accum", "4"))
    run = opt(args, "--run", time.strftime("%Y%m%d-%H%M"))
    lr = float(opt(args, "--lr", "1e-4"))

    head = subprocess.run(["git", "-C", str(REPO), "rev-parse", "HEAD"], capture_output=True, text=True)
    if head.returncode != 0:
        sys.exit(f"No VoxCPM checkout at {REPO.relative_to(VC)}: see the lab README, "
                 "'Pretrained demo voice', for the one-time clone (it downloads ~10 MB of code).")
    if head.stdout.strip() != VOXCPM_COMMIT:
        sys.exit(f"{REPO.relative_to(VC)} is at {head.stdout.strip()[:10]}, expected {VOXCPM_COMMIT[:10]} "
                 f"(tag 2.0.3): git -C {REPO} checkout {VOXCPM_COMMIT}")

    work = WORK / speaker
    tsv = work / "segments.tsv"
    if not tsv.exists():
        sys.exit("No segments.tsv yet: python pretrained.py segment <speaker>")
    with tsv.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    pending = [r["id"] for r in rows if r["keep"] == "check"]
    if pending and "--skip-check" not in args:
        sys.exit(f"{len(pending)} utterance(s) still marked check in segments.tsv: set keep to yes or no, "
                 "or pass --skip-check to train without them")
    if pending:
        print(f"Leaving out {len(pending)} utterance(s) still marked check")
    kept = [r for r in rows if r["keep"] == "yes" and r["text"].strip()]
    audio_dir = work / ("segments" if raw else "segments-clean")
    missing = [r["id"] for r in kept if not (audio_dir / f"{r['id']}.wav").exists()]
    if missing:
        hint = "python pretrained.py clean <speaker>, or pass --raw" if not raw else "rerun segment"
        sys.exit(f"{len(missing)} kept utterance(s) have no audio in {audio_dir.relative_to(VC)}/ ({hint})")
    if len(kept) < 10:
        sys.exit(f"only {len(kept)} usable utterances: too few to fine-tune")

    # A stable ~5% validation split (2 to 6 utterances), by a hash of the id.
    n_val = min(6, max(2, round(len(kept) * 0.05)))
    by_hash = sorted(kept, key=lambda r: zlib.crc32(r["id"].encode()))
    val_ids = {r["id"] for r in by_hash[:n_val]}
    run_dir = work / "train" / run
    run_dir.mkdir(parents=True, exist_ok=True)
    for name, subset in (("train", [r for r in kept if r["id"] not in val_ids]),
                         ("val", [r for r in kept if r["id"] in val_ids])):
        with (run_dir / f"{name}.jsonl").open("w", encoding="utf-8") as f:
            for r in subset:
                f.write(json.dumps({"audio": str(audio_dir / f"{r['id']}.wav"), "text": r["text"].strip()},
                                   ensure_ascii=False) + "\n")
    minutes = sum(float(r["seconds"]) for r in kept) / 60

    from huggingface_hub import snapshot_download

    pretrained = snapshot_download(MODEL_ID, local_files_only=True)  # already cached by the lab
    mac = sys.platform == "darwin"
    config = {
        "pretrained_path": pretrained,
        "train_manifest": str(run_dir / "train.jsonl"),
        "val_manifest": str(run_dir / "val.jsonl"),
        "sample_rate": 16000,
        "out_sample_rate": 48000,
        "batch_size": batch,
        "grad_accum_steps": accum,
        "num_workers": 0 if mac else 2,
        "preprocessing_num_workers": 1,
        "num_iters": iters,
        "max_steps": iters,
        "log_interval": 10,
        "valid_interval": max(50, iters // 5),
        "save_interval": max(25, iters // 5),  # checkpoints to listen to along the way
        "learning_rate": lr,
        "weight_decay": 0.01,
        "warmup_steps": max(10, iters // 10),
        "max_batch_tokens": 8192,
        "max_grad_norm": 1.0,
        "save_path": str(run_dir / "checkpoints"),
        "tensorboard": str(run_dir / "tensorboard"),
        "lambdas": {"loss/diff": 1.0, "loss/stop": 1.0},
        "lora": LORA,
    }
    # JSON is valid YAML, and the repo's loader reads it.
    (run_dir / "config.yaml").write_text(json.dumps(config, indent=1), encoding="utf-8")
    print(f"{len(kept) - n_val} train / {n_val} val utterances ({minutes:.1f} min) from "
          f"{audio_dir.relative_to(VC)}/; {iters} steps × batch {batch} × accum {accum} "
          f"≈ {iters * batch * accum / max(1, len(kept) - n_val):.0f} epochs")
    print(f"Run: {run_dir.relative_to(VC)}")
    if dry:
        return 0
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "TOKENIZERS_PARALLELISM": "false",
           # MPS lacks a few ops the training uses; fall back to CPU for those instead of failing.
           "PYTORCH_ENABLE_MPS_FALLBACK": "1"}
    log = run_dir / f"train-{time.strftime('%Y%m%d-%H%M%S')}.log"
    cmd = [sys.executable, str(REPO / "scripts" / "train_voxcpm_finetune.py"), "--config_path",
           str(run_dir / "config.yaml")]
    t0 = time.perf_counter()
    with log.open("w", encoding="utf-8") as out, subprocess.Popen(
        cmd, cwd=REPO, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        encoding="utf-8", errors="replace", bufsize=1,
    ) as proc:
        try:
            for line in proc.stdout:
                out.write(line)
                if "requires_grad" in line or line.startswith(("base_lm.", "residual_lm.", "feat_")):
                    continue  # the per-parameter listing
                print(line.rstrip(), flush=True)
            rc = proc.wait()
        except KeyboardInterrupt:
            print("\nInterrupted: the training script saves a checkpoint; rerun with "
                  f"--run {run} to resume.")
            rc = proc.wait()
    print(f"exit {rc} after {(time.perf_counter() - t0) / 60:.1f} min · log {log.relative_to(VC)}")
    latest = run_dir / "checkpoints" / "latest"
    if rc == 0 and (latest / "lora_config.json").exists():
        print(f"LoRA: {latest.relative_to(VC)}")
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
