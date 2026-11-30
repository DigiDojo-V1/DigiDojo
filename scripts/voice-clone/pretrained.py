"""Pretrained demo voice (PRETRAINED_AUDIO=on): one speaker's recordings -> fine-tuned VoxCPM2
-> English candidates for every clone line -> your picks, served by the app. Stdlib only; each
step runs in the lab venv it needs.

    python pretrained.py inspect   <speaker>          what will hurt the clone (metrics venv)
    python pretrained.py segment   <speaker> [--force] utterances + Whisper transcripts (metrics)
    python pretrained.py clean     <speaker> [--force] ZipEnhancer copies, no music bed (voxcpm2)
    python pretrained.py refs      <speaker> [--use id,id] [--raw]  hifi prompt + scoring reference
    python pretrained.py train     <speaker> [--device auto|mps|cuda] [--iters N] [--dry-run]
    python pretrained.py generate  <speaker> [--takes 8] [--modes a,b] [--device D] [--force]
    python pretrained.py effect    <speaker>          WhatsApp-style copies of every raw take
    python pretrained.py score     <speaker>          -> out/pretrained/<speaker>/results.csv
    python pretrained.py report    <speaker>          -> out/pretrained/<speaker>/report.html
    python pretrained.py install   <speaker> --pick ask-voice=<clip> --pick ct-voice=<clip>
    python pretrained.py placeholder [--voice Samantha]  macOS `say` stand-ins, for testing
    python pretrained.py lines                         the clone lines, from the scenario data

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


def run_in(venv: str, script: str, args: list[str]) -> int:
    py = venv_python(venv)
    if not py.exists():
        print(f"The {venv} venv is missing: python run.py setup --engines {venv}")
        return 1
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
    try:
        return subprocess.call([str(py), str(VC / script), *args], cwd=VC, env=env)
    except KeyboardInterrupt:
        return 130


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
        clone_lines()  # refresh the cache for the generator
        machine = re.sub(r"[^a-z0-9-]+", "-", socket.gethostname().lower()).strip("-") or "machine"
        return run_in("voxcpm2", "pretrained_generate.py", [speaker, "--machine", machine, *rest])
    if cmd in ("effect", "score"):
        clone_lines()
        script = "pretrained_effect.py" if cmd == "effect" else "pretrained_prep.py"
        return run_in("metrics", script, ([speaker] if cmd == "effect" else ["score", speaker]) + rest)
    if cmd == "report":
        return subprocess.call([sys.executable, str(VC / "report.py"), "--root",
                                str((WORK / speaker).relative_to(VC))], cwd=VC)
    sys.exit(f"unknown command: {cmd}\n{__doc__}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
