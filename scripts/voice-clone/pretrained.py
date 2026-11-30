"""Pretrained demo voice (PRETRAINED_AUDIO=on): one speaker's recordings -> fine-tuned VoxCPM2
-> English candidates for every clone line -> your picks, served by the app. Stdlib only; each
step runs in the lab venv it needs.

    python pretrained.py inspect   <speaker>          what will hurt the clone (metrics venv)
    python pretrained.py segment   <speaker> [--force] utterances + Whisper transcripts (metrics)
    python pretrained.py clean     <speaker> [--force] ZipEnhancer copies, no music bed (voxcpm2)
    python pretrained.py refs      <speaker> [--use id,id] [--skip-check]  hifi prompt + scoring ref
    python pretrained.py train     <speaker> [--iters 500] [--raw] [--skip-check] [--run NAME] [--dry-run]
    python pretrained.py generate  <speaker> [--takes 8] [--modes base-hifi,lora-hifi,lora-noref]
                                   [--lora RUN[/step_N]] [--device D] [--force] [--dry-run]
    python pretrained.py effect    <speaker>          WhatsApp-style copies of every raw take
    python pretrained.py score     <speaker>          -> out/pretrained/<speaker>/results.csv
    python pretrained.py report    <speaker>          -> out/pretrained/<speaker>/report.html
    python pretrained.py install   <speaker> --ratings <exported.json>   top-rated takes per line
    python pretrained.py install   <speaker> --pick ask-voice=<clip> --pick ct-voice=<clip>
    python pretrained.py placeholder [--voice Samantha]  macOS `say` stand-ins, for testing
    python pretrained.py lines                         the clone lines, from the scenario data

Heavy steps run gently by default so the fans stay calm: 2 CPU threads, background priority on
macOS, and paused half of every 10 s (the GPU too). Add --full-speed to any step to run flat out,
or --duty 0.3 for quieter and slower. Gentle roughly doubles the time a step takes.

Input: every audio file in recordings/pretrained/<speaker>/ (any format; add more any time and
rerun from `segment`). Work: out/pretrained/<speaker>/. Served clips:
pretrained/<speaker>/<dojoId>/<scenarioId>/<messageId>.wav plus pretrained/manifest.json. All
three are gitignored: the recordings and everything made from them are biometric data. Nothing
here uploads anything; the only network use is `train`'s one-time repo checkout, which asks first.
"""

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import wave
from datetime import datetime, timezone
from pathlib import Path

VC = Path(__file__).resolve().parent
ROOT = VC.parent.parent
VENVS = Path(os.environ.get("VOICE_CLONE_VENVS") or VC / ".venvs")
REC = VC / "recordings" / "pretrained"
WORK = VC / "out" / "pretrained"
SERVE = VC / "pretrained"
LINES_CACHE = WORK / "clone-lines.json"
SPEAKER_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
AUDIO_EXT = {".m4a", ".mp3", ".wav", ".aac", ".ogg", ".opus", ".flac", ".webm", ".caf", ".aiff"}


def venv_python(name: str) -> Path:
    base = VENVS / name
    return base / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def check_speaker(name: str) -> str:
    if not SPEAKER_RE.match(name):
        sys.exit(f"speaker name {name!r}: use lowercase letters, digits, '-' or '_' (it's a folder name)")
    return name


def recordings(speaker: str) -> list[Path]:
    folder = REC / speaker
    files = sorted(p for p in folder.glob("*") if p.suffix.lower() in AUDIO_EXT) if folder.is_dir() else []
    if not files:
        sys.exit(f"No recordings in {folder.relative_to(VC)}/: put the speaker's audio files there.")
    return files


def clone_lines() -> list[dict]:
    """Every voice-cloned scenario from the TypeScript data (node), cached for machines without
    node_modules (copy out/pretrained/clone-lines.json over with the rest)."""
    node = shutil.which("node")
    if node and (ROOT / "node_modules").is_dir():
        out = subprocess.run(
            [node, "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--import", "./scripts/ts-resolve.mjs",
             "scripts/voice-clone/clone-lines.ts"],
            cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
        )
        if out.returncode == 0:
            data = json.loads(out.stdout)
            WORK.mkdir(parents=True, exist_ok=True)
            LINES_CACHE.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
            return data["scenarios"]
        print(f"[lines] node failed ({out.stderr.strip()[:200]}); using the cached copy")
    if not LINES_CACHE.exists():
        sys.exit("Can't read the scenario data: run `npm install` here, or copy "
                 "out/pretrained/clone-lines.json from a machine that can.")
    return json.loads(LINES_CACHE.read_text(encoding="utf-8"))["scenarios"]


def line_index() -> dict[str, dict]:
    """messageId -> {dojoId, scenarioId, messageId, en, hi}. Message ids are unique per scenario;
    a clash across scenarios is refused rather than guessed."""
    index: dict[str, dict] = {}
    for s in clone_lines():
        for line in s["lines"]:
            if line["messageId"] in index:
                sys.exit(f"clone line id {line['messageId']} is in two scenarios: name it dojo/scenario/id")
            index[line["messageId"]] = {"dojoId": s["dojoId"], "scenarioId": s["scenarioId"], **line}
    return index


# Gentle by default: heavy steps (Whisper, the denoiser, training, generation) otherwise pin the
# CPU and GPU and the fans spin up. --full-speed turns this off; --duty 0.3 is quieter still.
GENTLE = {"threads": 2, "duty": 0.5, "period_s": 10.0}


def pop_speed(args: list[str]) -> tuple[list[str], float | None]:
    """Strip --full-speed / --duty X from the args; return (args, duty or None for full speed)."""
    out, duty, i = [], GENTLE["duty"], 0
    while i < len(args):
        if args[i] == "--full-speed":
            duty = None
        elif args[i] == "--duty" and i + 1 < len(args):
            duty = float(args[i + 1])
            if not 0.05 <= duty <= 1:
                sys.exit("--duty takes a fraction between 0.05 and 1")
            i += 1
        else:
            out.append(args[i])
        i += 1
    return out, (None if duty == 1 else duty)


def run_gentle(cmd: list[str], env: dict, duty: float | None) -> int:
    """Run a step. Gentle (duty set): BLAS/torch capped at GENTLE["threads"] threads, background
    priority on macOS (efficiency cores), and the whole process group paused for (1 - duty) of
    every period, which also idles the GPU, since priority alone doesn't slow GPU work. Ctrl-C
    resumes the job and passes the interrupt on, so training can save a checkpoint."""
    if duty is None or os.name == "nt":
        try:
            return subprocess.call(cmd, cwd=VC, env=env)
        except KeyboardInterrupt:
            return 130
    import signal
    import threading

    n = str(GENTLE["threads"])
    env = {**env, "OMP_NUM_THREADS": n, "MKL_NUM_THREADS": n, "OPENBLAS_NUM_THREADS": n,
           "VECLIB_MAXIMUM_THREADS": n, "NUMEXPR_NUM_THREADS": n, "RAYON_NUM_THREADS": n}
    if sys.platform == "darwin" and shutil.which("taskpolicy"):
        cmd = ["taskpolicy", "-b", *cmd]
    print(f"[gentle] {GENTLE['threads']} threads, background priority, running {duty:.0%} of the time "
          "(--full-speed to turn off)")
    proc = subprocess.Popen(cmd, cwd=VC, env=env, start_new_session=True)
    done = threading.Event()

    def cycle():
        on, off = GENTLE["period_s"] * duty, GENTLE["period_s"] * (1 - duty)
        while not done.wait(on):
            try:
                os.killpg(proc.pid, signal.SIGSTOP)
            except ProcessLookupError:
                return
            paused = done.wait(off)
            try:
                os.killpg(proc.pid, signal.SIGCONT)
            except ProcessLookupError:
                return
            if paused:
                return

    threading.Thread(target=cycle, daemon=True).start()
    try:
        return proc.wait()
    except KeyboardInterrupt:
        done.set()
        os.killpg(proc.pid, signal.SIGCONT)
        os.killpg(proc.pid, signal.SIGINT)
        return proc.wait()
    finally:
        done.set()
        try:
            os.killpg(proc.pid, signal.SIGCONT)
        except ProcessLookupError:
            pass


def run_in(venv: str, script: str, args: list[str]) -> int:
    py = venv_python(venv)
    if not py.exists():
        print(f"The {venv} venv is missing: python run.py setup --engines {venv}")
        return 1
    args, duty = pop_speed(args)
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
    return run_gentle([str(py), str(VC / script), *args], env, duty)


# --- install ---------------------------------------------------------------------------------


def wav_ok(path: Path) -> str | None:
    """Why a picked clip can't be served, or None. The app plays 16-bit PCM WAV."""
    try:
        with wave.open(str(path), "rb") as w:
            if w.getsampwidth() != 2:
                return f"{w.getsampwidth() * 8}-bit; expected 16-bit PCM"
            if w.getnframes() / w.getframerate() < 0.5:
                return "shorter than half a second"
    except (wave.Error, EOFError, OSError) as e:
        return f"not a PCM WAV ({e})"
    return None


def read_manifest() -> dict | None:
    path = SERVE / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def install(speaker: str, picks: dict[str, Path], sources: dict[str, str] | None = None) -> int:
    """Copy one clip per clone line into the serving folder and (re)write the manifest. Switching
    speaker starts a fresh manifest; the old speaker's folder stays on disk until you delete it."""
    index = line_index()
    unknown = sorted(set(picks) - set(index))
    if unknown:
        sys.exit(f"not a clone line: {', '.join(unknown)} (known: {', '.join(index)})")
    for mid, src in picks.items():
        if not src.is_file():
            sys.exit(f"{mid}: no file at {src}")
        why = wav_ok(src)
        if why:
            sys.exit(f"{mid}: {src} is {why}")
    old = read_manifest()
    keep = old["clips"] if old and old.get("speaker") == speaker else {}
    if old and old.get("speaker") != speaker:
        print(f"[install] switching from speaker {old.get('speaker')!r} to {speaker!r}")
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    clips = dict(keep)
    for mid, src in picks.items():
        line = index[mid]
        key = f"{line['dojoId']}/{line['scenarioId']}/{mid}"
        dest = SERVE / speaker / line["dojoId"] / line["scenarioId"] / f"{mid}.wav"
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
        source = (sources or {}).get(mid) or (src.relative_to(VC).as_posix() if src.is_relative_to(VC) else src.name)
        clips[key] = {"text": line["en"], "source": source, "installedAt": now}
        print(f"[install] {key}  <-  {source}")
    manifest = {"version": 1, "speaker": speaker, "clips": clips}
    (SERVE / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    missing = [mid for mid, l in index.items() if f"{l['dojoId']}/{l['scenarioId']}/{mid}" not in clips]
    print(f"[install] wrote {(SERVE / 'manifest.json').relative_to(VC)} (speaker {speaker}, {len(clips)} clip(s))")
    if missing:
        print(f"[install] still no clip for: {', '.join(missing)} (those notes play the stock voice)")
    return 0


def parse_picks(args: list[str]) -> dict[str, Path]:
    picks: dict[str, Path] = {}
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--pick" and i + 1 < len(args):
            a = f"--pick={args[i + 1]}"
            i += 1
        if not a.startswith("--pick="):
            sys.exit(f"unknown argument: {a}\n{__doc__}")
        mid, sep, path = a.removeprefix("--pick=").partition("=")
        if not sep:
            sys.exit("--pick takes <messageId>=<clip path>")
        p = Path(path)
        picks[mid] = p if p.is_absolute() else (Path.cwd() / p).resolve()
        i += 1
    if not picks:
        sys.exit("install needs at least one --pick <messageId>=<clip path>")
    return picks


def placeholder(voice: str) -> int:
    """Stand-in clips from macOS `say`, so the app's pretrained mode can be tested end to end
    before the real ones exist. Not anyone's voice; still kept out of git with the rest."""
    say, ffmpeg = shutil.which("say"), shutil.which("ffmpeg")
    if not say or not ffmpeg:
        sys.exit("placeholder needs macOS `say` and ffmpeg")
    picks, sources = {}, {}
    tmp = Path(tempfile.mkdtemp(prefix="pretrained-placeholder-"))
    try:
        for mid, line in line_index().items():
            aiff, wav = tmp / f"{mid}.aiff", tmp / f"{mid}.wav"
            subprocess.run([say, "-v", voice, "-o", str(aiff), line["en"]], check=True)
            subprocess.run([ffmpeg, "-v", "error", "-y", "-i", str(aiff), "-ac", "1", "-ar", "48000",
                            "-c:a", "pcm_s16le", str(wav)], check=True)
            picks[mid], sources[mid] = wav, f"say -v {voice}"
        return install("placeholder", picks, sources)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# --- the pipeline steps ----------------------------------------------------------------------

MODES = ("base-hifi", "lora-hifi", "lora-noref")
SEED0 = 1234


def opt(args: list[str], name: str, default: str | None = None) -> str | None:
    return args[args.index(name) + 1] if name in args and args.index(name) + 1 < len(args) else default


def find_lora(speaker: str, which: str | None) -> tuple[Path, str] | None:
    """The LoRA checkpoint to use and a short tag for mode names. `which` is a run name
    (raw-v1), run/step (raw-v1/step_0000300) or a path; default: the newest run's latest."""
    train = WORK / speaker / "train"
    if which:
        p = Path(which)
        cand = p if p.is_dir() else train / which
        if cand.is_dir() and not (cand / "lora_weights.safetensors").exists():
            cand = cand / "checkpoints" / "latest" if (cand / "checkpoints").is_dir() else cand
        if not (cand / "lora_weights.safetensors").exists():
            sys.exit(f"no LoRA checkpoint at {cand}")
    else:
        runs = sorted((d for d in train.glob("*/checkpoints/latest") if (d / "lora_weights.safetensors").exists()),
                      key=lambda d: d.stat().st_mtime)
        if not runs:
            return None
        cand = runs[-1]
    run = cand.parents[1].name if cand.parent.name == "checkpoints" else cand.name
    step = cand.name.removeprefix("step_").lstrip("0") or "0"
    tag = run if cand.name == "latest" else f"{run}-s{step}"
    return cand, tag


def generate(speaker: str, args: list[str], duty: float | None) -> int:
    """Candidates for every clone line, in English, with fixed seeds: the base model with the hifi
    prompt, the LoRA with it, and the LoRA alone. Existing clips are kept unless --force."""
    work = WORK / speaker
    takes = int(opt(args, "--takes", "8"))
    modes = (opt(args, "--modes") or ",".join(MODES)).split(",")
    unknown = set(modes) - set(MODES)
    if unknown:
        sys.exit(f"unknown mode(s) {', '.join(sorted(unknown))}; choose from {', '.join(MODES)}")
    machine = opt(args, "--machine") or re.sub(r"[^a-z0-9-]+", "-", socket.gethostname().lower()).strip("-")
    device = opt(args, "--device", "auto")
    if device == "auto":
        device = "mps" if sys.platform == "darwin" else ("cuda" if shutil.which("nvidia-smi") else "cpu")
    refs_file = work / "refs.json"
    refs = json.loads(refs_file.read_text(encoding="utf-8"))["refs"] if refs_file.exists() else {}
    if any(m.endswith("hifi") for m in modes) and "en-short" not in refs:
        sys.exit("No hifi prompt yet: python pretrained.py refs <speaker> first")
    lora = find_lora(speaker, opt(args, "--lora"))
    if lora is None and any(m.startswith("lora") for m in modes):
        print("[generate] no LoRA checkpoint yet: making base-hifi only")
        modes = [m for m in modes if not m.startswith("lora")]
    lines = [{"id": mid, "lang": "en", "text": l["en"]} for mid, l in line_index().items()]
    (work / "lines.json").write_text(json.dumps({"lines": lines}, ensure_ascii=False, indent=1), encoding="utf-8")

    hifi_ref = {"name": "en-short", "file": "16k", **refs.get("en-short", {})}
    no_ref = {"name": "none", "kind": "none", "lang": "en", "files": {}, "file": "16k"}
    groups: dict[str | None, list[dict]] = {}
    for mode in modes:
        uses_lora = mode.startswith("lora")
        label = f"{mode}@{lora[1]}" if uses_lora else mode
        for line in lines:
            for take in range(1, takes + 1):
                out = (work / machine / "voxcpm2" / label / f"{line['id']}__t{take}.wav").relative_to(VC).as_posix()
                if not ("--force" in args) and (VC / out).exists():
                    continue
                job_opts = {"cfg_value": 2.0, "inference_timesteps": 10}
                if uses_lora:
                    job_opts["lora"] = lora[0].relative_to(VC).as_posix()
                groups.setdefault(job_opts.get("lora"), []).append({
                    "id": f"{label}:{line['id']}:t{take}", "engine": "voxcpm2", "mode": label,
                    "ref": no_ref if mode.endswith("noref") else hifi_ref, "line": line, "take": take,
                    "seed": SEED0 + take - 1, "out": out, "opts": job_opts})
    total = sum(len(j) for j in groups.values())
    print(f"{total} clip(s) to make on {device} ({takes} takes × {len(lines)} lines × {', '.join(modes)}"
          + (f"; LoRA {lora[1]}" if lora else "") + ")")
    if "--dry-run" in args or not total:
        return 0
    py = venv_python("voxcpm2")
    rc = 0
    for lora_path, jobs in groups.items():
        out_dir = work / machine / "voxcpm2"
        out_dir.mkdir(parents=True, exist_ok=True)
        jobfile = out_dir / f"jobs-{time.strftime('%Y%m%d-%H%M%S')}.json"
        jobfile.write_text(json.dumps({"engine": "voxcpm2", "machine": machine, "device": device, "jobs": jobs,
                                       "results_root": work.relative_to(VC).as_posix()},
                                      ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"== {len(jobs)} job(s){' with LoRA ' + lora_path if lora_path else ' on the base model'}")
        env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
        rc = run_gentle([str(py), str(VC / "engines" / "voxcpm2.py"), str(jobfile)], env, duty) or rc
    print("Next: python pretrained.py effect <speaker> (optional), then score and report")
    return rc


def suggest(speaker: str, ratings_file: Path) -> int:
    """Top-rated takes per line from the listening page's export, ready to paste into install."""
    data = json.loads(ratings_file.read_text(encoding="utf-8"))["ratings"]
    by_line: dict[str, list] = {}
    for r in data:
        if r.get("like") or r.get("natural"):
            score = (r.get("like") or 0) + (r.get("natural") or 0)
            by_line.setdefault(r["line"], []).append((score, r.get("like") or 0, r["path"], r["mode"], r["take"]))
    for line, rs in sorted(by_line.items()):
        print(f"{line}:")
        for score, like, path, mode, take in sorted(rs, reverse=True)[:3]:
            print(f"  {score:>2} (like {like})  {mode} t{take}   --pick {line}={path}")
    print("Then: python pretrained.py install <speaker> --pick <line>=<path> ...")
    return 0


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd, rest = argv[0], argv[1:]
    if cmd == "lines":
        print(json.dumps(clone_lines(), ensure_ascii=False, indent=1))
        return 0
    if cmd == "placeholder":
        voice = rest[rest.index("--voice") + 1] if "--voice" in rest else "Samantha"
        return placeholder(voice)
    if not rest:
        sys.exit(f"{cmd} needs a speaker name\n{__doc__}")
    speaker, rest = check_speaker(rest[0]), rest[1:]
    if cmd == "install":
        if "--ratings" in rest and "--pick" not in " ".join(rest):
            return suggest(speaker, Path(opt(rest, "--ratings")))
        return install(speaker, parse_picks(rest))
    if cmd in ("inspect", "segment"):
        recordings(speaker)
        return run_in("metrics", "pretrained_prep.py", [cmd, speaker, *rest])
    if cmd == "clean":
        return run_in("voxcpm2", "pretrained_clean.py", [speaker, *rest])
    if cmd == "refs":
        return run_in("metrics", "pretrained_prep.py", ["refs", speaker, *rest])
    if cmd == "train":
        return run_in("voxcpm2", "pretrained_train.py", [speaker, *rest])
    if cmd == "generate":
        rest, duty = pop_speed(rest)
        return generate(speaker, rest, duty)
    if cmd == "effect":
        return run_in("metrics", "pretrained_effect.py", [speaker, *rest])
    if cmd == "score":
        return run_in("metrics", "score.py", ["--root", (WORK / speaker).relative_to(VC).as_posix()])
    if cmd == "report":
        return subprocess.call([sys.executable, str(VC / "report.py"), "--root",
                                (WORK / speaker).relative_to(VC).as_posix(), "--by-line", "en-short"], cwd=VC)
    sys.exit(f"unknown command: {cmd}\n{__doc__}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
