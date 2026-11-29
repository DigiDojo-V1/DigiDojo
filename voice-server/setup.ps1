# One-time setup on a Windows demo PC. Works best with an NVIDIA GPU; CPU-only is far too slow for
# a live demo. Downloads about 5 GB (CUDA PyTorch + Seed-VC models) and ends with one test clone.
#   powershell -ExecutionPolicy Bypass -File voice-server\setup.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# Python 3.11 from python.org or the Microsoft Store (py launcher or python3.11 on PATH).
$py = $null
if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3.11 --version *> $null
    if ($LASTEXITCODE -eq 0) { $py = @("py", "-3.11") }
}
if ($null -eq $py -and (Get-Command python3.11 -ErrorAction SilentlyContinue)) { $py = @("python3.11") }
if ($null -eq $py) { throw "Install Python 3.11 first (python.org or the Microsoft Store)." }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Install Git first: https://git-scm.com" }

if (-not (Test-Path seed-vc)) {
    git clone https://github.com/Plachtaa/seed-vc.git seed-vc
    git -C seed-vc checkout 51383efd921027683c89e5348211d93ff12ac2a8
}

$pyArgs = @($py | Select-Object -Skip 1)
if (-not (Test-Path .venv)) { & $py[0] @pyArgs -m venv .venv }
$vpy = ".venv\Scripts\python.exe"
& $vpy -m pip install --upgrade pip
# CUDA 12.1 build: runs on NVIDIA GPUs from the GTX 900 / Quadro P series onwards.
& $vpy -m pip install torch==2.4.0 torchaudio==2.4.0 torchvision==0.19.0 --index-url https://download.pytorch.org/whl/cu121
# Seed-VC's own list, minus torch (installed above) and its desktop GUI packages.
Get-Content seed-vc\requirements.txt |
    Where-Object { $_.Trim() -and $_ -notmatch '^(--|torch|torchvision|torchaudio|gradio|FreeSimpleGUI|sounddevice)' } |
    Set-Content -Encoding ascii .venv\seed-vc-reqs.txt
# Pin torch so nothing upgrades it, and an accelerate that still supports torch 2.4.
"torch==2.4.0`ntorchaudio==2.4.0`ntorchvision==0.19.0" | Set-Content -Encoding ascii .venv\constraints.txt
& $vpy -m pip install -r .venv\seed-vc-reqs.txt "accelerate==1.0.1" -c .venv\constraints.txt
# No system ffmpeg needed: imageio-ffmpeg bundles one, and server.py finds it.
& $vpy -m pip install fastapi "uvicorn[standard]" python-multipart imageio-ffmpeg -c .venv\constraints.txt

& $vpy -c "import torch; ok = torch.cuda.is_available(); print('GPU:', torch.cuda.get_device_name(0) if ok else 'none (CPU only: a clone will take many minutes)')"

# Warm-up: downloads Seed-VC's model files (~1.8 GB) and checks a clone works.
Write-Host "Downloading models and running one test clone..."
$test = Join-Path $env:TEMP "digidojo-test"
Push-Location seed-vc
& "..\$vpy" inference.py --source ..\..\scripts\voice-clone\bohot-urgent-performance.wav `
    --target ..\..\scripts\voice-clone\bohot-urgent-source.wav --output $test `
    --diffusion-steps 30 --length-adjust 1.0 --inference-cfg-rate 0.7 --f0-condition False --fp16 False
Pop-Location
Remove-Item -Recurse -Force $test -ErrorAction SilentlyContinue
Write-Host "Setup done. Start the server with: powershell -ExecutionPolicy Bypass -File voice-server\run.ps1"
