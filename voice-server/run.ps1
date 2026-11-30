# Start before each demo and leave the window open. Stop with Ctrl+C.
#   powershell -ExecutionPolicy Bypass -File voice-server\run.ps1
Set-Location $PSScriptRoot
& .venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8765
