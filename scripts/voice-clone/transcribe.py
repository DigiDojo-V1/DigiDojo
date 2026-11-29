"""Check what the friend actually said against what he was asked to read (metrics venv).

    python run.py transcribe          # or: .venvs/metrics/bin/python transcribe.py

For each recording in recordings/ it runs Whisper large-v3, writes recordings/<name>.whisper.txt
and prints a word diff against scripts.json (after normalising spelling, nukta and punctuation,
so only real differences show). It never writes recordings/<name>.txt: that is the confirmed
exact transcript, written by a human after listening, because the hifi modes depend on it.
"""

import difflib
import json
import sys
from pathlib import Path

from asr import backend, transcribe
from textnorm import norm

VC = Path(__file__).resolve().parent
REC = VC / "recordings"
AUDIO_EXT = {".m4a", ".mp3", ".wav", ".aac", ".ogg", ".opus", ".flac", ".webm", ".caf"}


def find_recording(name: str) -> Path | None:
    hits = [p for p in REC.glob(f"{name}.*") if p.suffix.lower() in AUDIO_EXT]
    return sorted(hits)[0] if hits else None


def script_text(scripts: dict, name: str) -> str:
    return " ".join(scripts["takes"][t] for t in scripts["recordings"][name]["takes"])


def word_diff(expected: str, heard: str) -> list[str]:
    a, b = expected.split(), heard.split()
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
        if op == "equal":
            continue
        exp, got = " ".join(a[i1:i2]) or "∅", " ".join(b[j1:j2]) or "∅"
        out.append(f"  {op:<8} script: {exp!r:<40} heard: {got!r}")
    return out


def main() -> int:
    scripts = json.loads((VC / "scripts.json").read_text(encoding="utf-8"))
    only = set(sys.argv[1:])
    found = 0
    for name, meta in scripts["recordings"].items():
        if only and name not in only:
            continue
        path = find_recording(name)
        if path is None:
            if not meta.get("optional"):
                print(f"[missing] {name}: no recordings/{name}.* found")
            continue
        found += 1
        heard = transcribe(path, meta["lang"])
        (REC / f"{name}.whisper.txt").write_text(heard + "\n", encoding="utf-8")
        expected = script_text(scripts, name)
        diff = word_diff(norm(expected, meta["lang"]), norm(heard, meta["lang"]))
        confirmed = REC / f"{name}.txt"
        print(f"\n=== {name}  ({path.name}, Whisper via {backend()})")
        print(f"script : {expected}")
        print(f"whisper: {heard}")
        print("diff   : " + ("none (matches the script)" if not diff else f"{len(diff)} difference(s)"))
        print("\n".join(diff))
        if confirmed.exists():
            c = confirmed.read_text(encoding="utf-8").strip()
            print(f"confirmed transcript: {c}")
            cd = word_diff(norm(c, meta["lang"]), norm(heard, meta["lang"]))
            print("  vs whisper: " + ("matches" if not cd else f"{len(cd)} difference(s)"))
        else:
            print(f"confirmed transcript: not written yet ({confirmed.relative_to(VC)})")
    if not found:
        print("No recordings found in recordings/.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
