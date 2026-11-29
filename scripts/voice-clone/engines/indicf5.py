"""IndicF5 (ai4bharat/IndicF5, MIT, gated: accept the card and `hf auth login` first).

Hindi only (its 11 languages don't include English). Needs the exact transcript of the
reference, in the reference's own script. Outputs 24 kHz.

    model = AutoModel.from_pretrained("ai4bharat/IndicF5", trust_remote_code=True)
    audio = model(text, ref_audio_path=..., ref_text=...)     # int16 at 24 kHz

What the remote code (model.py, INF5Model) actually does, read on 2026-11-30:
  - __init__ loads on cuda if available, else cpu (never MPS); forward() moves its submodules
    to self.device every call, so model.to(device) decides where inference runs.
  - It wraps the DiT and the vocoder in torch.compile. Inductor needs Triton on CUDA, which
    doesn't ship for Windows, and is slow or unsupported on MPS, so we run eager everywhere
    except Linux (TORCH_COMPILE_DISABLE=1, set before torch is imported).
  - It builds real modules (and downloads the vocoder) inside __init__, which today's
    AutoModel.from_pretrained runs on the meta device. So we build INF5Model(config) and load
    model.safetensors ourselves (see _build), on transformers < 5 like the card's 4.49.
  - torchaudio.load is pointed at soundfile (see _wav_loader): no TorchCodec/FFmpeg DLLs.
  - preprocess_ref_audio_text() clips references over 15 s (hence max_ref_seconds in matrix.py).
  - The output is silence-trimmed (gaps > 1 s) and normalised to -20 dBFS by the model itself.
"""

import os
import sys

if sys.platform != "linux":
    os.environ.setdefault("TORCH_COMPILE_DISABLE", "1")

from common import log, main  # noqa: E402

MODEL_ID = "ai4bharat/IndicF5"
SAMPLE_RATE = 24000
_state = {"model": None, "device": None, "fallback": None}


def _move(device: str) -> None:
    _state["model"].to(device)
    _state["device"] = device


def _build():
    """INF5Model(config) + model.safetensors, the way transformers 4.49 loaded it.

    Newer transformers build models inside an empty-weights (meta) context, which leaves the
    Vocos vocoder that the remote __init__ downloads without data. Checkpoint keys carry
    torch.compile's `_orig_mod.` prefix; with compile off the live modules don't, so keys are
    matched with that prefix stripped on both sides."""
    from huggingface_hub import hf_hub_download
    from safetensors.torch import load_file
    from transformers import AutoConfig
    from transformers.dynamic_module_utils import get_class_from_dynamic_module

    config = AutoConfig.from_pretrained(MODEL_ID, trust_remote_code=True)
    model = get_class_from_dynamic_module("model.INF5Model", MODEL_ID)(config)
    strip = lambda k: k.replace("._orig_mod", "")  # noqa: E731
    live = {strip(k): k for k in model.state_dict()}
    weights = load_file(hf_hub_download(MODEL_ID, "model.safetensors"))
    mapped = {live[strip(k)]: v for k, v in weights.items() if strip(k) in live}
    missing, _ = model.load_state_dict(mapped, strict=False)
    unused = len(weights) - len(mapped)
    if missing or unused:
        raise RuntimeError(f"checkpoint mismatch: {len(missing)} missing, {unused} unused keys")
    return model


def _wav_loader() -> None:
    """torchaudio >= 2.9 sends torchaudio.load through TorchCodec, which needs FFmpeg's shared
    libraries (awkward on Windows). F5 only loads WAVs here, so soundfile does the job."""
    import soundfile as sf
    import torch
    import torchaudio

    def load_wav(path, *args, **kwargs):
        data, rate = sf.read(str(path), dtype="float32", always_2d=True)
        return torch.from_numpy(data.T.copy()), rate

    torchaudio.load = load_wav


def load(device: str, **_) -> str:
    _wav_loader()
    model = _build()
    model.eval()
    _state["model"] = model
    target = "cuda" if device.startswith("cuda") or device == "auto" and _cuda() else device
    if target == "auto":
        target = "mps" if _mps() else "cpu"
    try:
        _move(target)
    except Exception as e:
        if target == "cpu":
            raise
        log(f"[indicf5] moving to {target} failed ({e}); using cpu")
        _state["fallback"] = f"{target} -> cpu at load: {str(e)[:200]}"
        _move("cpu")
    log(f"[indicf5] torch.compile {'off' if os.environ.get('TORCH_COMPILE_DISABLE') == '1' else 'on'}")
    return _state["device"]


def _cuda() -> bool:
    import torch

    return torch.cuda.is_available()


def _mps() -> bool:
    import torch

    return torch.backends.mps.is_available()


def _call(ref_wav, ref_text, text):
    import numpy as np
    import torch

    with torch.inference_mode():
        audio = _state["model"](text, ref_audio_path=ref_wav, ref_text=ref_text)
    audio = np.asarray(audio)
    if audio.dtype == np.int16:
        audio = audio.astype(np.float32) / 32768.0
    return audio.astype(np.float32)


def clone(ref_wav, ref_text, text, lang, **opts):
    opts.pop("job", None)
    if lang != "hi":
        raise ValueError("IndicF5 has no English")
    if not ref_text:
        raise ValueError("IndicF5 needs the reference transcript")
    if _state["model"] is None:
        load("auto")
    try:
        audio = _call(ref_wav, ref_text, text)
    except (RuntimeError, NotImplementedError, TypeError) as e:
        if _state["device"] != "mps":
            raise
        log(f"[indicf5] mps failed ({type(e).__name__}: {e}); moving to cpu")
        _state["fallback"] = f"mps -> cpu: {type(e).__name__}: {str(e)[:200]}"
        _move("cpu")
        audio = _call(ref_wav, ref_text, text)
    extra = {"device": _state["device"], "torch_compile": os.environ.get("TORCH_COMPILE_DISABLE") != "1"}
    if _state["fallback"]:
        extra["fallback"] = _state["fallback"]
    return audio, SAMPLE_RATE, extra


def finish():
    import gc

    import torch

    _state["model"] = None
    gc.collect()
    if torch.backends.mps.is_available():
        torch.mps.empty_cache()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


if __name__ == "__main__":
    main("indicf5", load, clone, finish=finish)
