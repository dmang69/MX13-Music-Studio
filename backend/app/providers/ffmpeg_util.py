"""Bundled FFmpeg discovery and real MP4 music video rendering."""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

from app.config import FRONTEND_DIST_DIR, STORAGE_DIR, UPLOADS_DIR


def resolve_ffmpeg_bin() -> str | None:
    """Locate a working FFmpeg binary (env -> bundled desktop -> PATH -> imageio-ffmpeg)."""
    env_bin = os.getenv("MX13_FFMPEG_BIN", "").strip()
    if env_bin and Path(env_bin).is_file():
        return env_bin

    # Bundled alongside frozen mx13-backend.exe or in parent backend-bin directory
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        for cand in (exe_dir / "ffmpeg.exe", exe_dir.parent / "ffmpeg.exe"):
            if cand.is_file():
                return str(cand)

    on_path = shutil.which("ffmpeg")
    if on_path:
        return on_path

    try:
        import imageio_ffmpeg  # type: ignore

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).is_file():
            return str(exe)
    except Exception:
        pass

    return None


def _resolve_cover_file(cover_url: str | None) -> Path | None:
    if not cover_url:
        return None
    clean = cover_url.strip()
    if clean.startswith("/api/v1/studio/uploads/"):
        name = clean.removeprefix("/api/v1/studio/uploads/")
        if Path(name).name == name and "/" not in name and chr(92) not in name:
            candidate = UPLOADS_DIR / name
            if candidate.is_file():
                return candidate
    if clean.startswith("/assets/"):
        rel = clean.lstrip("/")
        for base in (
            FRONTEND_DIST_DIR,
            Path(__file__).resolve().parents[3] / "frontend" / "public",
            Path(__file__).resolve().parents[3] / "frontend" / "dist",
        ):
            cand = base / rel
            if cand.is_file():
                return cand
    p = Path(clean)
    if p.is_file():
        return p
    return None


def render_music_video_mp4(
    *,
    video_id: str,
    title: str,
    audio_wav_path: Path,
    cover_url: str | None = None,
    aspect_ratio: str = "9:16",
) -> dict[str, Any]:
    """Render a genuine H.264/AAC MP4 music video using bundled FFmpeg."""
    ffmpeg_bin = resolve_ffmpeg_bin()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary is not available on this host. Bundle ffmpeg.exe or install imageio-ffmpeg."
        )
    if not audio_wav_path.is_file():
        raise RuntimeError(f"Track audio file not found: {audio_wav_path}")

    dims = {
        "9:16": (720, 1280),
        "16:9": (1280, 720),
        "1:1": (720, 720),
    }
    w, h = dims.get(aspect_ratio, (720, 1280))

    out_dir = STORAGE_DIR / "videos" / video_id
    out_dir.mkdir(parents=True, exist_ok=True)
    safe_ratio = aspect_ratio.replace(":", "x")
    filename = f"music_video_{safe_ratio}.mp4"
    out_path = out_dir / filename

    cover_file = _resolve_cover_file(cover_url)
    if cover_file:
        vf = (
            f"scale={w}:{h}:force_original_aspect_ratio=increase,"
            f"crop={w}:{h},format=yuv420p"
        )
        cmd = [
            ffmpeg_bin,
            "-y",
            "-loop", "1",
            "-framerate", "24",
            "-i", str(cover_file),
            "-i", str(audio_wav_path),
            "-vf", vf,
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-tune", "stillimage",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "192k",
            "-shortest",
            "-movflags", "+faststart",
            str(out_path),
        ]
    else:
        cmd = [
            ffmpeg_bin,
            "-y",
            "-f", "lavfi",
            "-i", f"color=c=#0C0E17:s={w}x{h}:r=24",
            "-i", str(audio_wav_path),
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "192k",
            "-shortest",
            "-movflags", "+faststart",
            str(out_path),
        ]

    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not out_path.is_file():
        raise RuntimeError(f"FFmpeg MP4 render failed: {(proc.stderr or '')[-400:]}")

    sha = hashlib.sha256(out_path.read_bytes()).hexdigest()
    return {
        "video_id": video_id,
        "title": title,
        "aspect_ratio": aspect_ratio,
        "resolution": f"{w}x{h}",
        "codec": "H.264 / AAC",
        "filename": filename,
        "size_bytes": out_path.stat().st_size,
        "sha256": sha,
        "download_url": f"/api/v1/studio/videos/{video_id}/mp4/{filename}",
        "ffmpeg_bin": ffmpeg_bin,
    }
