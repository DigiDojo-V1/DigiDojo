# Voice-clone lab (Trust Me Bro)

A local test bench: clone a real voice (a friend who agreed to it) with several models, on two
machines, score the clips, and pick the best model by ear. Nothing here touches `src/`; the
winner is integrated into the app later.

**Privacy.** The friend's recordings and every generated clip are biometric data, and so are
the demo speaker's recordings, segments, transcripts, LoRA weights and clips (pretrained
pipeline). `recordings/`, `out/`, `pretrained/`, `.vendor/` and `.venvs/` are gitignored, and so is any audio file anywhere in this
folder. Run `git status` before every commit. Nothing leaves the machine except the ElevenLabs
step, which only runs with `--allow-upload` after the owner says yes, and deletes each cloned
voice from ElevenLabs straight after use. `out/report.html` is a local file: never publish or
upload it.

## Layout

```
scripts/voice-clone/
  run.py            orchestrator (stdlib): setup, prepare, transcribe, generate, score, report, all
  matrix.py         the test matrix as one config + filters (stdlib)
  prepare.py        recordings -> trimmed, normalised mono references + 3 s / 5 s cuts (metrics venv)
  transcribe.py     Whisper check of the recordings against scripts.json (metrics venv)
  score.py          speaker similarity, WER/CER, timings -> out/results.csv (metrics venv)
  report.py         out/report.html listening page (stdlib); --root for the pretrained pipeline
  pretrained.py     the pretrained demo voice: inspect → segment → clean → refs → train → generate
                    → effect → score → report → install (see "Pretrained demo voice")
  pretrained_*.py   its steps: prep (inspect/segment/refs), clean, train, effect
  clone-lines.ts    prints the scenario's clone lines as JSON (node), for pretrained.py
  asr.py textnorm.py  Whisper wrapper and text normaliser shared by transcribe/score
  lines.json        the target lines (committed)
  scripts.json      what the friend was asked to read (committed)
  engines/          common.py + one script per engine, each run in its own venv
  requirements/     one requirements file per venv
  recordings/       (gitignored) <name>.<ext>, <name>.txt (confirmed transcript), prepared/
  out/              (gitignored) out/<machine>/<engine>/<mode>/<ref>__<line>__t<N>.wav, logs, results
  .venvs/           (gitignored) one uv venv per engine + metrics
  .vendor/          (gitignored) the VoxCPM repo at tag 2.0.3, for its training script
  recordings/pretrained/<speaker>/   (gitignored) the demo speaker's recordings
  out/pretrained/<speaker>/          (gitignored) segments, refs, LoRA runs, candidates, report
  pretrained/       (gitignored) the clips the app serves in PRETRAINED_AUDIO mode + manifest
```

Each engine script reads a job file, loads its model **once**, runs every job, and appends a row
per clip to `out/<machine>/<engine>/results.jsonl` (load/generation time, audio length, RTF,
device actually used, errors). Every engine exposes the same core,
`clone(ref_wav, ref_text | None, text, lang, **opts) -> (audio, sample_rate)`, to reuse as a
server later. Clips are 16-bit WAV at the engine's native rate.

## The recordings

Put the friend's takes in `recordings/` with whatever extension the recorder gives:
`en-short`, `en-full`, `hi-short`, `hi-full` and optionally `hi-short-noisy`. Then:

```sh
python3 run.py transcribe   # Whisper vs scripts.json; prints every difference
```

Write the **exact** transcript of each recording to `recordings/<name>.txt` (Devanagari for
Hindi, what he actually said, not the script). The hifi / transcript modes depend on it; a
recording without one only runs in transcript-free modes.

## The matrix

Defined in `matrix.py` (`CONFIG`). Per engine available on the machine:

- Same language: `en-short`, `en-full` → `scam-en`, `short-en`; `hi-short`, `hi-full` →
  `scam-hi-deva`, `scam-hi-roman`, `short-hi`.
- Cross-language: `en-full` → `scam-hi-deva`.
- Short references: 3 s and 5 s cuts of `hi-short` and `en-short`, only in transcript-free
  modes (VoxCPM2 ref-only, ElevenLabs).
- VoxCPM2 in `ref-only` and `hifi`; the noisy take also gets `*-denoise` variants and cfg 1.6.
- `--takes N` adds takes with seeds 1234, 1235, …

Unsupported combinations are skipped with a reason (`--dry-run --show-skips` lists them).

| Engine       | Where                         | Device     | Languages                         | Needs transcript | Out rate |
| ------------ | ----------------------------- | ---------- | --------------------------------- | ---------------- | -------- |
| `voxcpm2`    | Mac, Windows                  | mps / cuda | en, hi                            | hifi only        | 48 kHz   |
| `indicf5`    | Mac, Windows                  | mps / cuda | hi (Devanagari) only, refs ≤ 15 s | yes              | 24 kHz   |
| `maya2`      | Linux + NVIDIA (WSL2 on Win.) | cuda       | en, hi                            | yes              | 24 kHz   |
| `elevenlabs` | anywhere, needs key + yes     | api        | en, hi (v2, v4)                   | no               | 44.1 kHz |

## Mac (Apple Silicon)

```sh
brew install uv ffmpeg
cd scripts/voice-clone
python3 run.py setup                  # venvs: voxcpm2, indicf5, elevenlabs, metrics
uvx hf auth login                     # IndicF5 is gated: accept its card on huggingface.co first
python3 run.py prepare
python3 run.py transcribe             # then write recordings/<name>.txt
python3 run.py --dry-run              # see the job list
python3 run.py all                    # prepare, generate everything this Mac supports, score, report
open out/report.html
```

Filters: `--engines voxcpm2 --refs hi-short --lines short-hi --modes hifi --takes 3 --force`.
ElevenLabs runs only when `ELEVENLABS_API_KEY` is in the repo's `.env.local` **and** you pass
`--allow-upload`.

## Windows laptop (NVIDIA GPU)

Everything but Maya runs natively in PowerShell. You'll need about 25 GB free (models plus
three CUDA venvs).

1. **Driver.** Install the latest NVIDIA Game Ready or Studio driver. `nvidia-smi` must show
   `CUDA Version: 12.8` or newer. No separate CUDA toolkit is needed: the PyTorch wheels bring
   their own.
2. **Tools.** In PowerShell:
   ```powershell
   winget install astral-sh.uv
   winget install Gyan.FFmpeg
   winget install Git.Git
   # close and reopen PowerShell so PATH picks them up
   uv python install 3.11
   ```
3. **Code.** Clone the repo (or copy the folder over) and check out this branch:
   ```powershell
   git clone https://github.com/DigiDojo-V1/DigiDojo.git
   cd DigiDojo
   git checkout trust-me-bro/voice-clone-lab   # or main, once it's merged and pushed
   ```
4. **Recordings.** They're not in git. Copy the Mac's `scripts/voice-clone/recordings/` folder
   (the audio, the `.txt` transcripts and `prepared/`) by USB or drive into
   `scripts\voice-clone\recordings\`.
5. **Venvs with CUDA 12.8 PyTorch.**
   ```powershell
   uv run --no-project --python 3.11 scripts\voice-clone\run.py setup --cuda
   ```
   This creates `voxcpm2`, `indicf5`, `elevenlabs` and `metrics` venvs. `--cuda` installs with
   `uv pip install --torch-backend cu128`, uv's equivalent of
   `--index-url https://download.pytorch.org/whl/cu128` for the torch packages. By hand, per
   venv, it's:
   ```powershell
   uv venv --python 3.11 scripts\voice-clone\.venvs\voxcpm2
   uv pip install --python scripts\voice-clone\.venvs\voxcpm2\Scripts\python.exe --torch-backend cu128 -r scripts\voice-clone\requirements\voxcpm2.txt
   ```
6. **Hugging Face login** (IndicF5 is gated): `uvx hf auth login`.
7. **Run everything this machine supports:**
   ```powershell
   uv run --no-project --python 3.11 scripts\voice-clone\run.py --dry-run --device cuda   # check the plan
   uv run --no-project --python 3.11 scripts\voice-clone\run.py all --device cuda
   ```
   Outputs land in `out\<machine>\…`, where `<machine>` is the hostname (override with
   `--machine`). The Mac's ElevenLabs clips don't depend on the machine, so don't rerun them.

### Maya 2 Native in WSL2 (Ubuntu)

Maya's engine is Linux + NVIDIA only (CUDA 12.8, Python 3.10–3.12, ~9.2 GB VRAM peak; 12 GB+
recommended; under that it's tried anyway and failures are logged).

1. PowerShell as administrator: `wsl --install -d Ubuntu-24.04`, reboot, create the Linux user.
2. In Ubuntu, `nvidia-smi` should already work (the Windows driver provides it; **don't**
   install a Linux NVIDIA driver). Then:
   ```bash
   sudo apt update && sudo apt install -y ffmpeg git build-essential
   curl -LsSf https://astral.sh/uv/install.sh | sh && source ~/.bashrc
   uv python install 3.11
   ```
3. Reach the Windows checkout through `/mnt/c` and keep the venv on the Linux disk (much
   faster than NTFS):
   ```bash
   cd /mnt/c/Users/<you>/DigiDojo/scripts/voice-clone
   export VOICE_CLONE_VENVS=~/voice-clone-venvs
   python3 run.py setup --engines maya2 --cuda
   python3 run.py --engines maya2 --device cuda --dry-run
   python3 run.py --engines maya2 --device cuda --machine <same tag as Windows>
   ```
   WSL's hostname is usually the Windows computer name, so the clips land next to the Windows
   ones; `--machine` makes sure.
4. Back in PowerShell, `run.py score` and `run.py report` merge Maya's clips in.

### Bringing both machines together

Copy `out/<windows-machine>/` to the Mac (or the Mac's `out/<mac-machine>/` to Windows), then run
`run.py score` and `run.py report` on **one** machine, so every clip is scored by the same
Whisper. `score.py` merges every `out/<machine>/` folder it finds.

## Scoring

`python3 run.py score` writes `out/results.csv` (one row per clip), `out/baselines.csv` and
`out/summary.json`:

- **Similarity**: SpeechBrain ECAPA (`speechbrain/spkrec-ecapa-voxceleb`) cosine between the
  clip and the friend's _full_ recording in the clip's language (`sim_ref`: against the exact
  reference used). Baselines show the scale on this setup: the friend against himself across
  recordings, and the app's stock male TTS voices as a "different speaker" floor.
- **Intelligibility**: Whisper large-v3 (mlx-whisper on Apple Silicon, faster-whisper on CUDA
  elsewhere). WER for English, CER for Hindi after normalising punctuation, nukta and digits;
  `scam-hi-roman` is scored against the Devanagari text.

The numbers are a guide. The listening page decides: `python3 run.py report` →
`out/report.html` (Blind mode, two 1–5 ratings per clip, Export ratings, Reveal).

## In the app: clone the player's voice

"Bhai, urgent" (Trust Me Bro) plays its voice notes in "the player's" voice. After the intro
the player reads a short passage aloud (15 to 20 s) on the record screen: timer, level meter,
listen back, record again, skip. What happens next depends on one server variable,
`PRETRAINED_AUDIO` (`.env.local`; default off).

### Live (`PRETRAINED_AUDIO` off, the default)

The player reads the Hindi script; the app sends it to a local VoxCPM2 server and the voice
notes come out in their voice, in Hindi. Localhost only:

```bash
npm run voice-server        # or: python3 scripts/voice-clone/run.py serve [--device cpu] [--port 8765]
npm run dev                 # in another terminal; the app finds the server at 127.0.0.1:8765
```

- Settings are the lab's winners: hifi mode, cfg 2.0, 10 steps, the _script_ as transcript
  (round 2: as good as the exact transcript). Under 8 s of speech it clones from the audio
  alone.
- The scenario holds the scripts and each voice note's lines (`voiceClone.script` and a
  voice note's `clone`, each `{ hi, en }`); the API route only ever asks the model to say
  those lines.
- Nothing is stored: the recording lives in a temp dir for one request, the clips only in the
  browser's memory until the player leaves. Without the server the record step offers the
  stock voices instead.
- On the Mac the first voice note takes ~25 s; the rest are made while the chat plays.

### Pretrained (`PRETRAINED_AUDIO=on`, a demo mode)

For a live demo by one known person: the voice notes play English clips made ahead of time
from that person's voice with a fine-tuned model (below), and the app behaves as if it cloned
them live. English only, in every locale.

- The record screen looks and works the same, with the English script. "Use this recording"
  drops the recording in the browser (it is never uploaded), shows "Copying your voice…" for
  ~9 s (±1 s), fetches the clips in that time, then opens the chat. No label anywhere says the
  clips are pre-made; the usual "Simulation" label stays.
- No voice server needed; the record step never says "offline" in this mode. The server
  refuses recordings (`POST /api/voice-clone` answers 409).
- Clips are served by `GET /api/voice-clone/pretrained?dojoId=&scenarioId=&messageId=`, only in
  this mode and only for voice notes with a clone line, `Cache-Control: no-store`, from
  `pretrained/` here (gitignored, never under `public/`):

  ```
  pretrained/manifest.json                       {version, speaker, clips: {"<dojo>/<scenario>/<msg>": {text, source, installedAt}}}
  pretrained/<speaker>/<dojo>/<scenario>/<msg>.wav
  ```

  A missing clip plays the stock voice for that note, and the server logs a warning naming the
  file. A clip made for an older line plays but logs a warning to make it again.

- Replays keep the clips, as in live mode.

```bash
python3 scripts/voice-clone/pretrained.py placeholder   # macOS `say` stand-ins, for testing
PRETRAINED_AUDIO=on npm run dev
```

## Pretrained demo voice: making the clips

`pretrained.py` runs the whole thing; each step runs in the lab venv it needs. Everything it
reads and writes is biometric data and gitignored: `recordings/pretrained/`, `out/pretrained/`,
`pretrained/`, `.vendor/`. Nothing is uploaded. `out/pretrained/<speaker>/report.html` is a
local file: never publish or upload it.

**Gentle by default.** Heavy steps run with 2 CPU threads, at background priority (macOS
efficiency cores), and paused for half of every 10 s, GPU included, so the fans stay calm.
That roughly doubles each step's time. `--full-speed` runs flat out; `--duty 0.3` is quieter
still. (On Windows only the full-speed path exists.)

1. **Recordings.** Put every file in `recordings/pretrained/<speaker>/` (any format; lowercase
   speaker name). Add more any time and rerun from step 3.
2. **Inspect:** `python3 pretrained.py inspect <speaker>`. Sample rate and codec, loudness, noise
   floor and SNR, real (flat) clipping vs recoverable MP3 overs, bandwidth, mains hum, noise
   gating, a music bed (tonal pauses), language.
3. **Segment:** `python3 pretrained.py segment <speaker>`. Cuts at real pauses in the audio
   (Whisper's word timings drift by up to half a second, too much to cut on), preferring the
   pauses Whisper puts a sentence end at, 1.5 to 15 s each. Each utterance is transcribed on
   its own with word confidences, cross-checked against the long-form transcript, and checked
   for SNR, clipping, cut-off edges, digits, repetition and a different speaker (ECAPA).
   **Review `out/pretrained/<speaker>/segments.tsv`**: `keep` is yes / check / no, and `text`
   must be exactly what was said, numbers in words. Rerunning only adds new recordings.
4. **Clean (if inspect found a music bed or noise):** `python3 pretrained.py clean <speaker>`.
   ZipEnhancer (VoxCPM's own denoiser, already cached) writes 16 kHz copies to
   `segments-clean/`. Slow on CPU (~1.5 min per utterance at full speed); it resumes where it
   stopped. Listen to a few pairs: a denoiser can dull the voice.
5. **Hifi prompt:** `python3 pretrained.py refs <speaker>`. Picks the 15 to 30 s run of
   consecutive utterances most like the speaker overall (ECAPA), avoiding acronyms, as
   `refs/en-short`, plus ~60 s of others as `refs/en-full` for scoring. `--use id,id` to choose.
6. **Fine-tune:** `python3 pretrained.py train <speaker> [--raw] [--skip-check] [--run NAME]`.
   LoRA (r 32, alpha 32, LM + DiT) with the VoxCPM repo's training script, 500 steps × batch 2
   × 4 accumulation, a checkpoint every 100 steps. Uses `segments-clean/` unless `--raw`;
   `--skip-check` trains on the confident utterances while `check` rows wait for review.
   Ctrl-C saves a checkpoint; the same `--run` resumes.
7. **Candidates:** `python3 pretrained.py generate <speaker> [--lora RUN[/step_0000300]]`. For
   each clone line, 8 takes with seeds 1234…1241 of: `base-hifi` (no LoRA, hifi with the
   prompt), `lora-hifi@RUN` and `lora-noref@RUN` (the LoRA alone). Optionally
   `python3 pretrained.py effect <speaker>`: a `+wa` copy of each take with a quiet
   hospital-ward bed and an Opus 24 kbps round trip (raw takes stay).
8. **Choose:** `python3 pretrained.py score <speaker>` then `python3 pretrained.py report
<speaker>` and open `out/pretrained/<speaker>/report.html`: one group per line, the real
   prompt pinned on top, Blind mode, two ratings per clip, Export ratings.
   `python3 pretrained.py install <speaker> --ratings <export.json>` lists the top takes per
   line; install your picks with
   `python3 pretrained.py install <speaker> --pick ask-voice=<clip> --pick ct-voice=<clip>`.
   That copies them into `pretrained/<speaker>/…` and writes `pretrained/manifest.json`.

The clone lines come from the scenario data (`clone-lines.ts`, via node), cached in
`out/pretrained/clone-lines.json` for machines without `node_modules`.

**The VoxCPM repo (one time, ~10 MB of code).** Training uses the repo's own script, pinned to
tag 2.0.3, whose `src/voxcpm` is byte-identical to the installed `voxcpm` 2.0.3 that generates:

```sh
git clone --depth 1 --branch 2.0.3 https://github.com/OpenBMB/VoxCPM.git scripts/voice-clone/.vendor/VoxCPM
```

**On this Mac (M5 Pro, 24 GB).** Training runs on MPS in float32 (the script's mixed precision
is CUDA-only). It works, but slowly: a few seconds per sample at full speed, so 500 steps take
hours, and gentle mode doubles that. Fine overnight; for faster turnarounds use the Windows
laptop.

### Fine-tuning on the Windows laptop (NVIDIA GPU)

Same prerequisites as the lab's Windows section above (driver with CUDA 12.8+, uv, FFmpeg,
Git, the repo checked out). In PowerShell, from the repo root:

1. **Copy the data over** by USB or drive, never through a cloud folder: from the Mac,
   `scripts/voice-clone/out/pretrained/<speaker>/` (segments, `segments.tsv`, `refs/`,
   `refs.json`) and `scripts/voice-clone/out/pretrained/clone-lines.json`, into the same paths.
2. **Venvs with CUDA PyTorch:**
   ```powershell
   uv run --no-project --python 3.11 scripts\voice-clone\run.py setup --cuda --engines voxcpm2,metrics
   ```
3. **The VoxCPM repo** (pinned to 2.0.3):
   ```powershell
   git clone --depth 1 --branch 2.0.3 https://github.com/OpenBMB/VoxCPM.git scripts\voice-clone\.vendor\VoxCPM
   ```
4. **The VoxCPM2 weights** (a few GB, once, unless the lab already ran here):
   ```powershell
   scripts\voice-clone\.venvs\voxcpm2\Scripts\python.exe -c "from huggingface_hub import snapshot_download; snapshot_download('openbmb/VoxCPM2')"
   ```
5. **Train, then make the candidates:**
   ```powershell
   uv run --no-project --python 3.11 scripts\voice-clone\pretrained.py train <speaker> --run win-v1
   uv run --no-project --python 3.11 scripts\voice-clone\pretrained.py generate <speaker> --device cuda --lora win-v1
   ```
   (`--raw` / `--skip-check` as on the Mac.) CUDA trains in bf16 with the repo's AMP.
6. **Back to the Mac:** copy `out/pretrained/<speaker>/train/win-v1/` and
   `out/pretrained/<speaker>/<windows-machine>/` back, then run `effect`, `score` and `report`
   on the Mac, so every clip is scored by the same Whisper.

## Findings so far

**Round 1 (Mac, 2026-11-30, 77 clips, all rated blind by ear, 1–5).** Average "sounds like
him" / "sounds natural":

| Engine / mode                    | Like him | Natural  | Clips |
| -------------------------------- | -------- | -------- | ----- |
| VoxCPM2 hifi (with transcript)   | **3.91** | **3.55** | 11    |
| VoxCPM2 ref-only (no transcript) | 2.90     | 2.76     | 21    |
| IndicF5                          | 2.00     | 2.33     | 3     |
| ElevenLabs multilingual v2       | 1.33     | 1.38     | 21    |
| ElevenLabs v4                    | 1.29     | 1.43     | 21    |

- **VoxCPM2 hifi wins**, in Hindi as well as English; every one of the 16 best-rated clips is
  VoxCPM2. hifi from a ~10 s take (3.8) is nearly as good as from the ~25 s take (4.0), so a
  ~10 s recording in the app is enough. ref-only falls off below 10 s (5 s: 3.0, 3 s: 2.6).
- **Hindi is fine**: no need for the English fallback. Devanagari lines rate a little more
  natural than romanised ones (hifi: 3.7 vs 3.0), so write voice-note lines in Devanagari.
- **ElevenLabs and IndicF5 are out**. IndicF5 also can't read romanised Hindi or English.
- **Metrics vs ears**: ECAPA similarity ranks clips roughly like the ears (Spearman 0.63) but
  overrated ElevenLabs v4 and IndicF5; WER/CER says nothing about naturalness (−0.06). Treat
  the numbers as a filter, and decide by listening.

**Round 2 (pending ratings)**: VoxCPM2 hifi on the Hindi scam line, 3 takes each, from the
~10 s take with `cfg_value` 1.5 / 2.0 / 2.5 and 25 diffusion steps, and from the ~25 s take with
the _script_ as transcript (`hifi-script`; the app only knows the script, and the speaker
slipped). These modes are opt-in (`--modes hifi-cfg1.5,…`); a default run doesn't include
them. Early sign: `hifi-script` runs ~60% slower (bad-case retries).

## Where the real APIs differ from the research notes

Checked against the installed packages on 2026-11-30:

- **VoxCPM2** (`voxcpm` 2.0.3): `generate()` has **no `seed`** argument, so we seed torch and
  numpy per take (verified bit-exact on MPS). On MPS it forces **float32** (bf16/fp16 glitch and
  loop the bad-case retries); `VOXCPM_MPS_DTYPE` overrides it at your own risk. References are
  read with librosa; only the denoiser uses `torchaudio.load` (TorchCodec, needs FFmpeg's shared
  libraries). On CUDA it runs `torch.compile`; if that fails (Windows has no Triton) at load or
  on the first clip, it drops to eager on the same GPU, then to CPU, and logs the step in each
  result row (`notes.fallback`).
- **IndicF5** (remote `model.py`, `INF5Model`):
  - The F5 loader clips any reference over **15 s** at a silence but keeps the full transcript,
    and its chunking maths breaks past 25 s, so `indicf5` skips the ~25 s full takes. English is
    not among its languages; romanised Hindi comes out as gibberish (its vocabulary is Indic
    script).
  - Its `__init__` builds real modules and downloads the Vocos vocoder, which today's
    `AutoModel.from_pretrained` runs on the `meta` device ("Cannot copy out of meta tensor"). The
    engine builds `INF5Model(config)` itself and loads `model.safetensors` (keys carry
    `torch.compile`'s `_orig_mod.` prefix, matched with it stripped). Pinned `transformers<5`.
  - Python **3.11**, not the card's 3.10: SciPy 1.15 (the last for 3.10) fails to load on macOS 26. `pyarrow<21`, because f5-tts pins NumPy 1.26.
  - `torch.compile` is off except on Linux (Windows lacks Triton; MPS gains nothing), and
    `torchaudio.load` is pointed at soundfile, so no TorchCodec / FFmpeg DLLs are needed.
  - It runs on **MPS** (`model.to("mps")`; the remote code moves its submodules to
    `self.device` on every call).
- **indic-speak** (`bodhan-ai/indic-speak`): **not a drop-in**. Its card says "No voice cloning.
  Voices come from the library only", so it is not tested.
- **Maya 2 Native** (`maya3` at commit c6b3768): `generate()` takes `seed`, `temperature`,
  `top_k`, `top_p` as sampling kwargs and needs `normalize=True` from Python.
- **ElevenLabs**: a permission-scoped key may lack `models_read`, so the model list is
  optional and each model is just tried. `eleven_v4` exists on the current account. If the key
  can't read voices, a deletion is logged as `deleted-unverified` rather than claimed as checked;
  `out/<machine>/elevenlabs/voices.jsonl` lists every clone created and deleted. A clip's time
  includes the network and, for the first line of each reference, the upload.
- **SpeechBrain** 1.1.2: `from speechbrain.inference.speaker import EncoderClassifier` is right;
  we fetch with `LocalStrategy.COPY` because Windows can't symlink without admin rights.
- **ffmpeg**: Homebrew's build has no soxr resampler, so resampling happens in Python with
  `soxr` (VHQ), identical on every machine. libsndfile rejects some recorders' MP3 tags, so
  non-WAV audio is decoded by ffmpeg.
- **Filters** are exact: `--refs hi-short` never pulls in `hi-short-3s`; name every reference
  you want, so an upload never includes more than you named.

Not tried: the community MLX port of Maya (`aruntemme/maya2-native-mlx-bf16`, ~10 GB,
unverified). If you want it, it's an experimental extra for the Mac.
