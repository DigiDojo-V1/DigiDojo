#!/usr/bin/env bash
# One-time setup on the demo Mac (Apple Silicon). Takes about 15 minutes, downloads ~2 GB.
set -euo pipefail
cd "$(dirname "$0")"

command -v brew >/dev/null || { echo "Install Homebrew first: https://brew.sh"; exit 1; }
brew list ffmpeg >/dev/null 2>&1 || brew install ffmpeg
brew list python@3.11 >/dev/null 2>&1 || brew install python@3.11

if [ ! -d seed-vc ]; then
  git clone https://github.com/Plachtaa/seed-vc.git seed-vc
  git -C seed-vc checkout 51383efd921027683c89e5348211d93ff12ac2a8
fi

"$(brew --prefix python@3.11)/bin/python3.11" -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install torch torchaudio torchvision
# Seed-VC's own list, minus torch (installed above for Apple Silicon).
grep -viE '^(--|torch|torchvision|torchaudio)' seed-vc/requirements.txt > .venv/seed-vc-reqs.txt
.venv/bin/pip install -r .venv/seed-vc-reqs.txt
.venv/bin/pip install fastapi "uvicorn[standard]" python-multipart

# Warm-up: downloads Seed-VC's model files (~1.8 GB) and checks a clone works.
echo "Downloading models and running one test clone..."
ffmpeg -loglevel error -y -i ../scripts/voice-clone/bohot-urgent-source.wav -ac 1 -ar 22050 /tmp/digidojo-ref.wav
(cd seed-vc && ../.venv/bin/python inference.py \
  --source ../../scripts/voice-clone/bohot-urgent-performance.wav \
  --target /tmp/digidojo-ref.wav --output /tmp/digidojo-test \
  --diffusion-steps 30 --length-adjust 1.0 --inference-cfg-rate 0.7 \
  --f0-condition False --fp16 False)
rm -rf /tmp/digidojo-ref.wav /tmp/digidojo-test
echo "Setup done. Start the server with ./run.sh"
