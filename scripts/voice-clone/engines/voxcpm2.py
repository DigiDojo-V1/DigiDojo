"""VoxCPM2 (openbmb/VoxCPM2, Apache-2.0): Mac (MPS, falls back to CPU) and Windows (CUDA).

Modes (set by matrix.py):
  ref-only   reference_wav_path only, no transcript
  hifi       prompt_wav_path + prompt_text + reference_wav_path, all the same clip
  *-denoise  the same with denoise=True (ZipEnhancer cleans the reference; noisy take only)

Differences from the docs, checked against voxcpm 2.0.3:
  - generate() has no `seed` argument (the README passes one); we seed torch/numpy per take.
  - The reference is read with librosa and resampled to 16 kHz internally; the denoiser uses
    torchaudio.load, which needs ffmpeg (torchcodec) to be installed.
"""

from common import log, main, ref_path

MODEL_ID = "openbmb/VoxCPM2"
DEFAULTS = {"cfg_value": 2.0, "inference_timesteps": 10}
_state = {"model": None, "device": None, "denoiser": False, "fallback": None}


def _load(device: str, denoiser: bool):
    from voxcpm import VoxCPM

    optimize = device.startswith("cuda")
    try:
        model = VoxCPM.from_pretrained(MODEL_ID, device=device, optimize=optimize, load_denoiser=denoiser)
    except Exception as e:
        if not optimize:
            raise
        log(f"[voxcpm2] torch.compile failed on {device} ({e}); retrying with optimize=False")
        model = VoxCPM.from_pretrained(MODEL_ID, device=device, optimize=False, load_denoiser=denoiser)
    _state.update(model=model, device=device, denoiser=denoiser)


def _free():
    import gc

    import torch

    _state["model"] = None
    gc.collect()
    if torch.backends.mps.is_available():
        torch.mps.empty_cache()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def _fall_back(err: Exception) -> None:
    log(f"[voxcpm2] {_state['device']} failed ({type(err).__name__}: {err}); falling back to cpu, optimize=False")
    _state["fallback"] = f"{_state['device']} -> cpu: {type(err).__name__}: {str(err)[:200]}"
    denoiser = _state["denoiser"]
    _free()
    _load("cpu", denoiser)


def load(device: str, jobs=(), **_) -> str:
    denoiser = any(j.get("opts", {}).get("denoise") for j in jobs)
    try:
        _load(device, denoiser)
    except Exception as e:
        if device == "cpu":
            raise
        _state["device"] = device
        _fall_back(e)
    # One tiny cloned generation so one-off first-call costs (kernel compilation, librosa's
    # JIT when it first loads a reference) count as load time, not as the first clip's.
    first_ref = next((ref_path(j) for j in jobs if ref_path(j)), None)
    try:
        _state["model"].generate(text="Warm up.", reference_wav_path=first_ref, max_len=32, retry_badcase=False)
    except Exception as e:
        if _state["device"] == "cpu":
            raise
        _fall_back(e)
    return _state["device"]


def _generate(text, prompt_wav, prompt_text, ref_wav, opts):
    return _state["model"].generate(
        text=text,
        prompt_wav_path=prompt_wav,
        prompt_text=prompt_text,
        reference_wav_path=ref_wav,
        cfg_value=opts.get("cfg_value", DEFAULTS["cfg_value"]),
        inference_timesteps=opts.get("inference_timesteps", DEFAULTS["inference_timesteps"]),
        normalize=False,
        denoise=bool(opts.get("denoise")),
        retry_badcase=True,
    )


def clone(ref_wav, ref_text, text, lang, **opts):
    """VoxCPM2 needs no language tag; `lang` is accepted for the common signature."""
    opts.pop("job", None)
    if _state["model"] is None:
        load("auto")
    hifi = ref_text is not None
    args = (text, ref_wav if hifi else None, ref_text if hifi else None, ref_wav, opts)
    try:
        audio = _generate(*args)
    except (RuntimeError, NotImplementedError, TypeError) as e:
        if _state["device"] != "mps":
            raise
        _fall_back(e)
        audio = _generate(*args)
    extra = {"device": _state["device"], "cfg_value": opts.get("cfg_value", DEFAULTS["cfg_value"]),
             "inference_timesteps": opts.get("inference_timesteps", DEFAULTS["inference_timesteps"])}
    if _state["fallback"]:
        extra["fallback"] = _state["fallback"]
    return audio, _state["model"].tts_model.sample_rate, extra


if __name__ == "__main__":
    main("voxcpm2", load, clone, finish=lambda: _free() if _state["model"] is not None else None)
