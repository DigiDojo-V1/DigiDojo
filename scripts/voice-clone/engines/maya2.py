"""Maya 2 Native (maya-research/maya2-native, Apache-2.0): Linux + NVIDIA only (WSL2 on Windows).

Python package `maya3`, class `Maya3TTS` (the card keeps the earlier internal name). Checked
against maya3/api.py at commit c6b3768:
  - register_voice(voice_id, ref_audio, ref_text, lang, mode="icl_spk") once per reference;
    the reference's language and the output language may differ (cross-lingual cloning).
  - generate(text, lang, voice, normalize=True, seed=...) -> float32 mono at 24 kHz. `seed`,
    temperature, top_k, top_p, repetition_penalty pass through as sampling kwargs.
The card recommends 3-10 s references; the ~25 s full takes run anyway, so we can hear it.
Peak VRAM ~9.2 GB plus CUDA context with max_seats=1; under 12 GB it may fail, which is logged.
"""

from common import log, main

MODEL_ID = "maya-research/maya2-native"
SAMPLE_RATE = 24000
_state = {"tts": None, "voices": {}, "notes": {}}


def load(device: str, **_) -> str:
    import torch
    from maya3 import Maya3TTS

    if not torch.cuda.is_available():
        raise RuntimeError("Maya 2 Native needs an NVIDIA GPU with CUDA (run it inside WSL2 on Windows)")
    props = torch.cuda.get_device_properties(0)
    vram = props.total_memory / 2**30
    _state["notes"] = {"gpu": props.name, "vram_gb": round(vram, 1)}
    log(f"[maya2] GPU {props.name}, {vram:.1f} GB VRAM")
    if vram < 12:
        log(f"[maya2] under the recommended 12 GB of VRAM; trying anyway")
    _state["tts"] = Maya3TTS.from_pretrained(MODEL_ID, max_seats=1, device=device if device != "auto" else "cuda")
    return "cuda"


def clone(ref_wav, ref_text, text, lang, **opts):
    job = opts.pop("job", None) or {}
    tts = _state["tts"]
    if tts is None:
        load("cuda")
        tts = _state["tts"]
    ref_lang = (job.get("ref") or {}).get("lang", lang)
    key = (ref_wav, ref_text, ref_lang)
    if key not in _state["voices"]:
        voice_id = f"ref{len(_state['voices']) + 1}"
        tts.register_voice(voice_id, ref_audio=ref_wav, ref_text=ref_text, lang=ref_lang)
        _state["voices"][key] = voice_id
    sampling = {"normalize": True}
    if job.get("seed") is not None:
        sampling["seed"] = job["seed"]
    audio = tts.generate(text, lang=lang, voice=_state["voices"][key], **sampling)
    return audio, SAMPLE_RATE, {**_state["notes"], "ref_lang": ref_lang}


def finish():
    if _state["tts"] is not None:
        _state["tts"].close()
        _state["tts"] = None


if __name__ == "__main__":
    main("maya2", load, clone, finish=finish)
