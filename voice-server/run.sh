#!/usr/bin/env bash
# Start before each demo and leave the window open. Stop with Ctrl+C.
set -euo pipefail
cd "$(dirname "$0")"
exec .venv/bin/python -m uvicorn server:app --host 127.0.0.1 --port 8765
