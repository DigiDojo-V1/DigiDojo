# Live voice clone server

Powers the "Now try it yourself" step of the Trust Me Bro scenario **Bhai, bohot urgent**. Someone records any 10 seconds of speech, and a moment later a WhatsApp voice note plays the scam line ("Bhai, main Kabir bol raha hoon…") in **their** voice.

How it works: the line was recorded once by a teammate who agreed to it (`scripts/voice-clone/bohot-urgent-performance.wav`). [Seed-VC](https://github.com/Plachtaa/seed-vc), an open-source voice-conversion model, keeps that recording's words, timing and emotion and swaps the voice for the one in the 10-second clip. It runs on the demo computer's GPU, not in the cloud.

## On the demo Mac (Apple Silicon)

```bash
cd voice-server
./setup.sh     # once: ~15 min, downloads ~2 GB, ends with one test clone
./run.sh       # before every demo; leave this window open
```

Then open the site in **Chrome** on the same Mac (the live site or `npm run dev`). Play Bhai, bohot urgent to the end, choose to call Kabir's saved number, and you'll reach the try-it-yourself step.

- **Tap the mic:** records 10 seconds, then plays Kabir's pre-made cloned voice note. Works on any device, no server needed.
- **Ctrl+Shift+Enter:** records 10 seconds and sends it here. The voice note then plays the script in the speaker's voice. Expect roughly 10 to 40 seconds of "copying the voice…" on an M-series Mac.

If the server isn't running, or the browser blocks the call, the step falls back to Kabir's pre-made voice note.

## Privacy and consent

- Ask before you record anyone, and tell them their voice will be copied for this demo only.
- The recording goes only to `localhost` on the demo Mac. The server deletes the upload and the result as soon as it replies, and the site keeps the clone only in memory until the page closes.

## Settings

- `VOICE_STEPS` (default 30): more steps sound cleaner but take longer.
- Site side: `NEXT_PUBLIC_VOICE_SERVER_URL` (default `http://localhost:8765`).
