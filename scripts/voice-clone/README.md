# Voice-clone demo audio

The "Bhai, bohot urgent" scenario (`src/dojos/trust-me-bro/scenarios/bohot-urgent.ts`) uses a real voice, on purpose, to show that a few seconds of a reel is enough to clone someone.

| File                                                                    | What it is                                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bohot-urgent-source.wav`                                               | The original 3.8 second WhatsApp voice note from Kabir, a DigiDojo teammate: "Bhai bhai, bohot urgent hai, ₹5,000 bhej de!"                       |
| `bohot-urgent-performance.wav`                                          | Another teammate speaking the scam line in Hindi (8.35 s), recorded to be converted into Kabir's voice                                            |
| `public/voices/trust-me-bro/bohot-urgent/reel-audio.mp3`, `rk-reel.mp3` | Kabir's 3.8 second clip, played as his reel                                                                                                       |
| `public/voices/trust-me-bro/bohot-urgent/clone-voice.mp3`               | The performance converted into Kabir's voice with Seed-VC (open source, zero-shot voice conversion), using only his 3.8 second clip as the target |
| `takes/vc-1.mp3`                                                        | The same take as `clone-voice.mp3`, kept for reference                                                                                            |

**Consent.** Kabir agreed to have his voice recorded and cloned for this awareness demo, and the teammate who spoke the line agreed to it being converted. Only clone the voice of someone who has agreed, and label the result as AI in the scenario.

**Re-making the clone.** Run [Seed-VC](https://github.com/Plachtaa/seed-vc) `inference.py` from its repo root with `--source bohot-urgent-performance.wav --target bohot-urgent-source.wav --diffusion-steps 30 --length-adjust 1.0 --inference-cfg-rate 0.7 --f0-condition False`, then encode the 22.05 kHz WAV it writes as a mono MP3. Text-to-speech models (F5-TTS) were tried first, but they could not keep the Hindi accent. `npm run voices` never touches these files.
