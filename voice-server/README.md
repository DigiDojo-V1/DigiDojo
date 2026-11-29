# Live voice clone server

Powers the opening mic of the Trust Me Bro scenario **Bhai, bohot urgent**. Someone records any 10 seconds of speech before the story starts, and the scammer's WhatsApp voice note then plays the scam line ("Bhai, main Kabir bol raha hoon…") in **their** voice.

How it works: the line was recorded once by a teammate who agreed to it (`scripts/voice-clone/bohot-urgent-performance.wav`). [Seed-VC](https://github.com/Plachtaa/seed-vc), an open-source voice-conversion model, keeps that recording's words, timing and emotion and swaps the voice for the one in the 10-second clip. It runs on the demo computer's GPU, not in the cloud.

## On the demo Mac (Apple Silicon)

```bash
cd voice-server
./setup.sh     # once: ~15 min, downloads ~2 GB, ends with one test clone
./run.sh       # before every demo; leave this window open
```

Then open the site in **Chrome** on the same Mac (the live site or `npm run dev`). Start Bhai, bohot urgent: the first screen is the 10-second mic.

- **Tap the mic:** records 10 seconds and sends it here. The scam voice note then plays the script in the speaker's voice. Expect roughly 10 to 40 seconds of "copying the voice…" on an M-series Mac.
- **Ctrl+Shift+Enter:** records 10 seconds, keeps nothing, and the scam voice note plays Kabir's pre-made clone. Works on any device, no server needed.

If the server isn't running, or the browser blocks the call, the scam voice note falls back to Kabir's pre-made voice note.

## On a Windows demo PC (NVIDIA GPU)

Needs Python 3.11 (python.org or the Microsoft Store) and Git. No ffmpeg needed: setup installs `imageio-ffmpeg`, which bundles one.

```powershell
powershell -ExecutionPolicy Bypass -File voice-server\setup.ps1   # once: downloads ~5 GB, ends with one test clone
powershell -ExecutionPolicy Bypass -File voice-server\run.ps1     # before every demo; leave this window open
```

It installs the CUDA 12.1 build of PyTorch, which runs on NVIDIA cards from the GTX 900 / Quadro P series onwards. Without an NVIDIA GPU it falls back to the CPU, where one clone takes many minutes: too slow for a live demo, so the scam voice note falls back to Kabir's pre-made clone. Then open the site in Chrome or Edge on the same PC and use the mic exactly as on the Mac.

## Privacy and consent

- Ask before you record anyone, and tell them their voice will be copied for this demo only.
- The recording goes only to `localhost` on the demo computer. The server deletes the upload and the result as soon as it replies, and the site keeps the clone only in memory until the page closes.

## Settings

- `VOICE_STEPS` (default 30): more steps sound cleaner but take longer.
- Site side: `NEXT_PUBLIC_VOICE_SERVER_URL` (default `http://localhost:8765`).
