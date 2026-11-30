"""Voice-clone lab orchestrator. Stdlib only: runs each engine in its own venv via subprocess.

    python run.py setup [--cuda] [--engines voxcpm2,indicf5]   create the venvs with uv
    python run.py prepare                                     recordings -> reference clips
    python run.py transcribe                                  Whisper check of the recordings
    python run.py [generate] [filters]                        clone (the default command)
    python run.py score                                       -> out/results.csv
    python run.py report                                      -> out/report.html
    python run.py all [filters]                               prepare, generate, score, report
    python run.py serve [--device D] [--port 8765]            local clone server for the app

Filters (generate / all): --engines --refs --lines --modes (comma lists), --device
auto|mps|cuda|cpu, --takes N, --force (redo clips that exist), --machine TAG (default: the
hostname), --dry-run (print the jobs, run nothing), --platform darwin|win32|linux (dry runs
only: plan for another machine), --show-skips, --allow-upload (ElevenLabs only: uploads the
friend's voice; never pass it without the owner's yes).

Engines run one at a time, each in a fresh process, so only one model is ever in memory.
"""

import json
import os
import shutil
import socket
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from matrix import CONFIG, build_jobs, machine_tag  # noqa: E402

VC = Path(__file__).resolve().parent
ROOT = VC.parent.parent
VENVS = Path(os.environ.get("VOICE_CLONE_VENVS") or VC / ".venvs")
COMMANDS = {"setup", "prepare", "transcribe", "generate", "score", "report", "all", "serve"}

# engine -> (venv, python version).
VENV_OF = {
    "voxcpm2": ("voxcpm2", "3.11"),
    "indicf5": ("indicf5", "3.11"),
    "maya2": ("maya2", "3.11"),
    "elevenlabs": ("elevenlabs", "3.11"),
    "metrics": ("metrics", "3.11"),
}
ENABLED = ["voxcpm2", "indicf5", "maya2", "elevenlabs"]


def venv_python(name: str) -> Path:
    base = VENVS / name
    return base / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def parse(argv: list[str]) -> tuple[str, dict]:
    cmd = argv[0] if argv and argv[0] in COMMANDS else "generate"
    rest = argv[1:] if argv and argv[0] in COMMANDS else argv
    opts = {"engines": None, "refs": None, "lines": None, "modes": None, "device": "auto",
            "takes": 1, "force": False, "machine": None, "dry_run": False, "platform": None,
            "show_skips": False, "allow_upload": False, "cuda": False}
    lists = {"--engines", "--refs", "--lines", "--modes"}
    values = {"--device", "--takes", "--machine", "--platform"}
    flags = {"--force", "--dry-run", "--show-skips", "--allow-upload", "--cuda"}
    i = 0
    while i < len(rest):
        a = rest[i]
        key, _, inline = a.partition("=")
        if key in lists | values:
            val = inline or (rest[i + 1] if i + 1 < len(rest) else "")
            i += 0 if inline else 1
            name = key[2:].replace("-", "_")
            opts[name] = [v for v in val.split(",") if v] if key in lists else val
        elif a in flags:
            opts[a[2:].replace("-", "_")] = True
        elif a in ("-h", "--help"):
            print(__doc__)
            sys.exit(0)
        else:
            sys.exit(f"unknown argument: {a}\n{__doc__}")
        i += 1
    opts["takes"] = int(opts["takes"])
    return cmd, opts


def resolve_device(device: str, platform: str) -> str:
    if device != "auto":
        return device
    if platform == "darwin":
        return "mps"
    return "cuda" if shutil.which("nvidia-smi") else "cpu"


def read_env() -> dict:
    """os.environ plus the ElevenLabs key from the repo's .env.local / .env (nothing else is read)."""
    env = dict(os.environ)
    for name in (".env.local", ".env"):
        p = ROOT / name
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8").splitlines():
            k, sep, v = line.strip().partition("=")
            if sep and k.strip() == "ELEVENLABS_API_KEY" and not env.get("ELEVENLABS_API_KEY"):
                env["ELEVENLABS_API_KEY"] = v.strip().strip('"').strip("'")
    return env


def run_metrics(script: str, args=()) -> int:
    py = venv_python("metrics")
    if not py.exists():
        print("The metrics venv is missing: run `python run.py setup --engines metrics` first.")
        return 1
    return subprocess.call([str(py), str(VC / script), *args], cwd=VC)


def setup(opts: dict) -> int:
    uv = shutil.which("uv")
    if not uv:
        print("uv not found. Mac: brew install uv. Windows: winget install astral-sh.uv")
        return 1
    platform = sys.platform
    wanted = opts["engines"] or [e for e in ENABLED if platform in CONFIG["engines"][e]["platforms"]] + ["metrics"]
    done = set()
    for engine in wanted:
        venv, pyver = VENV_OF[engine]
        if venv in done:
            continue
        done.add(venv)
        target = VENVS / venv
        req = VC / "requirements" / f"{venv}.txt"
        print(f"== {venv}: {target}")
        if not venv_python(venv).exists():
            subprocess.check_call([uv, "venv", "--python", pyver, str(target)])
        cmd = [uv, "pip", "install", "--python", str(venv_python(venv)), "-r", str(req)]
        if opts["cuda"] and venv != "elevenlabs":
            cmd += ["--torch-backend", "cu128"]
        print("   " + " ".join(cmd))
        rc = subprocess.call(cmd)
        if rc:
            print(f"[setup] {venv} failed (exit {rc}); carrying on with the others")
    return 0


def tee(cmd: list[str], log_path: Path, env: dict) -> int:
    """Stream a child's output to the console and to a log file."""
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as log, subprocess.Popen(
        cmd, cwd=VC / "engines", env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf-8", errors="replace", bufsize=1,
    ) as proc:
        for line in proc.stdout:
            log.write(line)
            if line.startswith("[") or "FAILED" in line or "Error" in line:
                print("   " + line.rstrip(), flush=True)
        return proc.wait()


def generate(opts: dict) -> int:
    platform = opts["platform"] or sys.platform
    if opts["platform"] and not opts["dry_run"]:
        sys.exit("--platform only plans for another machine: use it with --dry-run")
    device = resolve_device(opts["device"], platform)
    machine = machine_tag(opts["machine"] or socket.gethostname())
    env = read_env()
    engines = opts["engines"] or ENABLED
    jobs, skips = build_jobs(machine=machine, platform=platform, device=device, engines=engines,
                             refs=opts["refs"], lines=opts["lines"], modes=opts["modes"],
                             takes=opts["takes"], env=env)
    if not (VC / "recordings" / "prepared" / "manifest.json").exists():
        print("[note] recordings not prepared yet: planning with the expected references")
    todo = [j for j in jobs if opts["force"] or not (VC / j["out"]).exists()]
    print(f"machine {machine} · platform {platform} · device {device} · {len(jobs)} job(s), "
          f"{len(jobs) - len(todo)} already done, {len(todo)} to run")
    by_engine: dict[str, list] = {}
    for j in todo:
        by_engine.setdefault(j["engine"], []).append(j)
    for engine in engines:
        n_all = sum(1 for j in jobs if j["engine"] == engine)
        print(f"  {engine:<11} {len(by_engine.get(engine, [])):>3} to run / {n_all} total")
    reasons = Counter((s["engine"], s["reason"]) for s in skips)
    for (engine, reason), n in sorted(reasons.items()):
        print(f"  skip {engine:<11} {n:>3} × {reason}")
    if opts["show_skips"]:
        for s in skips:
            print(f"    - {s['engine']}/{s['mode']} {s['ref']} -> {s['line']}: {s['reason']}")
    if opts["dry_run"]:
        for j in todo:
            print(f"    {j['id']}  ->  {j['out']}")
        return 0

    failed = []
    for engine, ejobs in by_engine.items():
        venv, _ = VENV_OF[engine]
        py = venv_python(venv)
        if not py.exists():
            print(f"[{engine}] no venv at {py.parent.parent}: run `python run.py setup --engines {engine}`")
            failed.append(engine)
            continue
        child_env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
        if CONFIG["engines"][engine].get("uploads"):
            if not opts["allow_upload"]:
                print(f"[{engine}] skipped: it uploads the friend's voice. Rerun with --allow-upload "
                      "once the owner has said yes.")
                continue
            child_env["ELEVENLABS_API_KEY"] = env.get("ELEVENLABS_API_KEY", "")
            child_env["VOICE_CLONE_ALLOW_UPLOAD"] = "1"
        stamp = time.strftime("%Y%m%d-%H%M%S")
        out_dir = VC / "out" / machine / engine
        jobfile = out_dir / f"jobs-{stamp}.json"
        out_dir.mkdir(parents=True, exist_ok=True)
        jobfile.write_text(json.dumps({"engine": engine, "machine": machine, "device": device,
                                       "jobs": ejobs}, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"\n== {engine}: {len(ejobs)} job(s) on {device} (log: {out_dir.relative_to(VC)}/run-{stamp}.log)")
        t0 = time.perf_counter()
        rc = tee([str(py), str(VC / "engines" / f"{engine}.py"), str(jobfile)],
                 out_dir / f"run-{stamp}.log", child_env)
        print(f"== {engine}: exit {rc} after {time.perf_counter() - t0:.0f} s")
        if rc not in (0, 2):
            failed.append(engine)
    return 1 if failed else 0


def serve(argv: list[str]) -> int:
    """The app's clone server (server.py) in the voxcpm2 venv, in the foreground."""
    py = venv_python("voxcpm2")
    if not py.exists():
        print("No voxcpm2 venv yet: python run.py setup --engines voxcpm2")
        return 1
    try:
        return subprocess.call([str(py), str(VC / "server.py"), *argv], cwd=VC)
    except KeyboardInterrupt:
        return 0


def main(argv: list[str]) -> int:
    if argv and argv[0] == "serve":
        return serve(argv[1:])
    cmd, opts = parse(argv)
    if cmd == "setup":
        return setup(opts)
    if cmd == "prepare":
        return run_metrics("prepare.py")
    if cmd == "transcribe":
        return run_metrics("transcribe.py")
    if cmd == "score":
        return run_metrics("score.py")
    if cmd == "report":
        return subprocess.call([sys.executable, str(VC / "report.py")], cwd=VC)
    if cmd == "generate":
        return generate(opts)
    # all
    if not opts["dry_run"] and run_metrics("prepare.py"):
        return 1
    rc = generate(opts)
    if opts["dry_run"]:
        return rc
    run_metrics("score.py")
    return subprocess.call([sys.executable, str(VC / "report.py")], cwd=VC) or rc


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
