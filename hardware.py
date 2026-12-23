"""Real host hardware detection (CPU, RAM, GPU/VRAM, FFmpeg, Ollama, ComfyUI)."""

from __future__ import annotations

import json
import platform
import shutil
import socket
import subprocess
from typing import Any

import psutil

from app.config import STORAGE_DIR
from app.providers.ffmpeg_util import resolve_ffmpeg_bin


def _probe_tcp(host: str, port: int, timeout: float = 0.25) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _detect_gpus() -> list[dict[str, Any]]:
    gpus: list[dict[str, Any]] = []

    # 1. Try nvidia-smi first (works across Windows & Linux for NVIDIA CUDA GPUs)
    nvidia_smi = shutil.which("nvidia-smi")
    if nvidia_smi:
        try:
            proc = subprocess.run(
                [nvidia_smi, "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
                capture_output=True,
                text=True,
                timeout=2.5,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                for line in proc.stdout.strip().splitlines():
                    parts = [p.strip() for p in line.split(",")]
                    if parts:
                        vram_mb = int(float(parts[1])) if len(parts) > 1 and parts[1].replace(".", "", 1).isdigit() else None
                        gpus.append(
                            {
                                "name": parts[0],
                                "vram_gb": round(vram_mb / 1024, 2) if vram_mb else None,
                                "driver": parts[2] if len(parts) > 2 else None,
                                "source": "nvidia-smi",
                            }
                        )
                if gpus:
                    return gpus
        except Exception:
            pass

    # 2. Windows Win32_VideoController via PowerShell
    if platform.system().lower() == "windows":
        try:
            ps_cmd = (
                "Get-CimInstance Win32_VideoController | "
                "Select-Object Name, AdapterRAM, DriverVersion | ConvertTo-Json -Compress"
            )
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=3.5,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                raw = json.loads(proc.stdout.strip())
                items = raw if isinstance(raw, list) else [raw]
                for item in items:
                    name = item.get("Name")
                    if not name:
                        continue
                    ram_bytes = item.get("AdapterRAM")
                    vram_gb = round(int(ram_bytes) / (1024**3), 2) if isinstance(ram_bytes, (int, float)) and ram_bytes > 0 else None
                    gpus.append(
                        {
                            "name": str(name),
                            "vram_gb": vram_gb,
                            "driver": item.get("DriverVersion"),
                            "source": "Win32_VideoController",
                        }
                    )
        except Exception:
            pass

    return gpus


def get_hardware_profile() -> dict[str, Any]:
    """Inspect real host hardware and local AI runtime availability."""
    vm = psutil.virtual_memory()
    cpu_name = platform.processor() or platform.machine() or "Unknown CPU"
    ffmpeg_path = resolve_ffmpeg_bin()

    return {
        "os": f"{platform.system()} {platform.release()} ({platform.machine()})",
        "cpu": cpu_name,
        "cpu_cores": psutil.cpu_count(logical=True) or 1,
        "ram_gb": round(vm.total / (1024**3), 2),
        "ram_available_gb": round(vm.available / (1024**3), 2),
        "gpus": _detect_gpus(),
        "ffmpeg_available": bool(ffmpeg_path),
        "ffmpeg_path": ffmpeg_path,
        "ollama_reachable": _probe_tcp("127.0.0.1", 11434),
        "comfyui_reachable": _probe_tcp("127.0.0.1", 8188),
        "intentkernel_reachable": _probe_tcp("127.0.0.1", 8787),
        "local_storage_path": str(STORAGE_DIR.resolve()),
    }
