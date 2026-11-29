"""The test matrix: which engine runs which reference against which line. Stdlib only.

Everything that decides a job lives in CONFIG below; build_jobs() applies it plus the CLI
filters and returns (jobs, skips). A skip always carries a reason, so a dry run shows exactly
why a combination isn't there.

    python matrix.py                     # print the job list for this machine
    python run.py --dry-run --device cuda --platform win32
"""

import json
import sys
from pathlib import Path

VC = Path(__file__).resolve().parent
BASE_SEED = 1234

CONFIG = {
    # Lines each reference language is cloned into.
    "same_language_lines": {
        "en": ["scam-en", "short-en"],
        "hi": ["scam-hi-deva", "scam-hi-roman", "short-hi"],
    },
    # Extra cross-language pairs: players may record in English and we want Hindi out.
    "cross_language": [("en-full", "scam-hi-deva")],
    "engines": {
        "voxcpm2": {
            "platforms": ["darwin", "win32", "linux"],
            "devices": ["mps", "cuda", "cpu"],
            "langs": ["en", "hi"],
            "ref_langs": ["en", "hi"],
            "ref_file": "16k",
            "seeded": True,
            "modes": {
                "ref-only": {"transcript": False},
                "hifi": {"transcript": True},
                # The denoiser can shift the voice slightly: only for the noisy take.
                "ref-only-denoise": {"transcript": False, "noisy_only": True, "opts": {"denoise": True}},
                "hifi-denoise": {"transcript": True, "noisy_only": True, "opts": {"denoise": True}},
                # Round 2 (opt-in: only run when named in --modes). Tuning and slip tolerance
                # for the winner of round 1, VoxCPM2 hifi.
                "hifi-cfg1.5": {"transcript": True, "extra": True, "opts": {"cfg_value": 1.5}},
                "hifi-cfg2.5": {"transcript": True, "extra": True, "opts": {"cfg_value": 2.5}},
                "hifi-steps25": {"transcript": True, "extra": True, "opts": {"inference_timesteps": 25}},
                # The app only knows the script, not what the player actually said: pass the
                # script as prompt_text instead of the confirmed transcript.
                "hifi-script": {"transcript": "script", "extra": True},
            },
            # cfg 1.5-1.6 is steadier on noisy input (VoxCPM docs); 2.0 otherwise.
            "noisy_opts": {"cfg_value": 1.6},
        },
        "indicf5": {
            "platforms": ["darwin", "win32", "linux"],
            "devices": ["mps", "cuda", "cpu"],
            "langs": ["hi"],
            "ref_langs": ["hi"],
            "ref_file": "24k",
            # F5 clips references over 15 s at a silence but keeps the full transcript, so
            # the pair no longer matches: skip rather than feed it a mismatch.
            "max_ref_seconds": 15.0,
            "seeded": True,
            "modes": {"default": {"transcript": True}},
        },
        "maya2": {
            # Reference engine is Linux + NVIDIA (CUDA 12.8) only: on Windows, run it in WSL2.
            "platforms": ["linux"],
            "devices": ["cuda"],
            "langs": ["en", "hi"],
            "ref_langs": ["en", "hi"],
            "ref_file": "24k",
            "seeded": True,
            "modes": {"icl_spk": {"transcript": True}},
        },
        "elevenlabs": {
            "platforms": ["darwin", "win32", "linux"],
            "devices": ["api"],
            "langs": ["en", "hi"],
            "ref_langs": ["en", "hi"],
            "ref_file": "upload",  # the original recording; cuts upload their native-rate WAV
            "requires_env": "ELEVENLABS_API_KEY",
            "uploads": True,
            "seeded": True,
            "modes": {
                "multilingual_v2": {"transcript": False, "opts": {"model_id": "eleven_multilingual_v2"}},
                "v4": {"transcript": False, "opts": {"model_id": "eleven_v4"}},
            },
        },
    },
}


def load_lines() -> dict:
    data = json.loads((VC / "lines.json").read_text(encoding="utf-8"))
    return {line["id"]: line for line in data["lines"]}


def script_text(ref_name: str) -> str | None:
    """What the reference's speaker was asked to read (scripts.json), or None for cuts."""
    scripts = json.loads((VC / "scripts.json").read_text(encoding="utf-8"))
    rec = scripts["recordings"].get(ref_name)
    return " ".join(scripts["takes"][t] for t in rec["takes"]) if rec else None


def load_refs() -> dict:
    """References from recordings/prepared/manifest.json, or the expected set if not prepared yet."""
    manifest = VC / "recordings" / "prepared" / "manifest.json"
    if manifest.exists():
        return json.loads(manifest.read_text(encoding="utf-8"))["refs"]
    scripts = json.loads((VC / "scripts.json").read_text(encoding="utf-8"))
    refs = {}
    for name, meta in scripts["recordings"].items():
        if meta.get("optional"):
            continue
        refs[name] = {"lang": meta["lang"], "kind": meta["kind"], "noisy": False, "seconds": None,
                      "transcript": "(not prepared)", "parent": None, "files": {}, "placeholder": True}
        if meta["kind"] == "short":
            for s in (3, 5):
                refs[f"{name}-{s}s"] = {"lang": meta["lang"], "kind": f"{s}s", "noisy": False,
                                       "seconds": float(s), "transcript": None, "parent": name,
                                       "files": {}, "placeholder": True}
    return refs


def machine_tag(raw: str) -> str:
    tag = raw.lower().split(".")[0]
    return "".join(c if c.isalnum() or c == "-" else "-" for c in tag) or "machine"


def out_path(machine: str, engine: str, mode: str, ref: str, line: str, take: int) -> str:
    return f"out/{machine}/{engine}/{mode}/{ref}__{line}__t{take}.wav"


def build_jobs(*, machine: str, platform: str, device: str, engines=None, refs=None, lines=None,
               modes=None, takes: int = 1, env: dict | None = None) -> tuple[list, list]:
    env = env or {}
    all_lines = load_lines()
    all_refs = load_refs()
    jobs, skips = [], []

    def skip(engine, mode, ref, line, why):
        skips.append({"engine": engine, "mode": mode, "ref": ref, "line": line, "reason": why})

    for engine, ecfg in CONFIG["engines"].items():
        if engines and engine not in engines:
            continue
        if platform not in ecfg["platforms"]:
            skip(engine, "*", "*", "*", f"not supported on {platform} (needs {'/'.join(ecfg['platforms'])})")
            continue
        if device not in ecfg["devices"] and "api" not in ecfg["devices"]:
            skip(engine, "*", "*", "*", f"device {device} not supported (needs {'/'.join(ecfg['devices'])})")
            continue
        if ecfg.get("requires_env") and not env.get(ecfg["requires_env"]):
            skip(engine, "*", "*", "*", f"{ecfg['requires_env']} not set")
            continue
        for ref_name, ref in all_refs.items():
            if refs and ref_name not in refs:  # exact names only: a filter never selects more than it names
                continue
            targets = list(CONFIG["same_language_lines"][ref["lang"]])
            targets += [ln for r, ln in CONFIG["cross_language"] if r == ref_name]
            for line_id in targets:
                if lines and line_id not in lines:
                    continue
                line = all_lines[line_id]
                for mode, mcfg in ecfg["modes"].items():
                    if modes and mode not in modes:
                        continue
                    if mcfg.get("extra") and not (modes and mode in modes):
                        continue  # round-2 modes run only when named
                    if mcfg.get("noisy_only") and not ref.get("noisy"):
                        continue  # not a real combination, so not worth a skip line
                    if line["lang"] not in ecfg["langs"]:
                        skip(engine, mode, ref_name, line_id, f"no {line['lang']} output")
                        continue
                    if ref["lang"] not in ecfg["ref_langs"]:
                        skip(engine, mode, ref_name, line_id, f"no {ref['lang']} reference")
                        continue
                    if mcfg["transcript"] and ref.get("parent"):
                        skip(engine, mode, ref_name, line_id, "cut clip: transcript no longer matches")
                        continue
                    if mcfg["transcript"] and not ref.get("transcript"):
                        skip(engine, mode, ref_name, line_id, "no confirmed transcript (recordings/<name>.txt)")
                        continue
                    transcript = ref.get("transcript") if mcfg["transcript"] else None
                    if mcfg["transcript"] == "script":
                        transcript = script_text(ref_name)
                        if transcript is None or transcript.strip() == (ref.get("transcript") or "").strip():
                            skip(engine, mode, ref_name, line_id, "script matches the transcript: nothing to test")
                            continue
                    limit = ecfg.get("max_ref_seconds")
                    if limit and ref.get("seconds") and ref["seconds"] > limit:
                        skip(engine, mode, ref_name, line_id, f"reference {ref['seconds']:.1f} s > {limit:.0f} s limit")
                        continue
                    opts = dict(mcfg.get("opts", {}))
                    if ref.get("noisy"):
                        opts.update(ecfg.get("noisy_opts", {}))
                    for take in range(1, takes + 1):
                        jobs.append({
                            "id": f"{engine}/{mode}/{ref_name}__{line_id}__t{take}",
                            "engine": engine, "mode": mode, "take": take,
                            "seed": BASE_SEED + take - 1 if ecfg.get("seeded") else None,
                            "ref": {"name": ref_name, "lang": ref["lang"], "kind": ref["kind"],
                                    "noisy": bool(ref.get("noisy")), "seconds": ref.get("seconds"),
                                    "transcript": transcript,
                                    "files": ref.get("files", {}), "source": ref.get("source"),
                                    "file": ecfg["ref_file"]},
                            "line": {"id": line_id, "lang": line["lang"], "text": line["text"],
                                     "script": line.get("script", "native")},
                            "opts": opts,
                            "out": out_path(machine, engine, mode, ref_name, line_id, take),
                        })
    return jobs, skips


if __name__ == "__main__":
    import socket

    jobs, skips = build_jobs(machine=machine_tag(socket.gethostname()), platform=sys.platform,
                             device="mps" if sys.platform == "darwin" else "cuda")
    for j in jobs:
        print(j["id"])
    print(f"{len(jobs)} jobs, {len(skips)} skipped")
