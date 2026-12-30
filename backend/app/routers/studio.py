"""Studio endpoints: Projects, Song/Video Generation, Tracks, DAW, Video Storyboards, Artwork, SFX, Voices."""

from __future__ import annotations

import hashlib
import subprocess
import tempfile
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import AUDIO_DIR, STORAGE_DIR, UPLOADS_DIR, ensure_directories
from app.database import get_db
from app.models import (
    ArtworkAsset,
    AuditLog,
    CreationRecord,
    GenerationJob,
    Project,
    SoundEffect,
    Track,
    TrackVersion,
    User,
    VideoProject,
    VoiceProfile,
)
from app.providers.audio_engine import synthesize_sfx_wav, synthesize_track_wav
from app.providers.dsp_engine import (
    MASTERS_DIR,
    STEMS_DIR,
    measure_wav_duration,
    render_mastered_audio,
    separate_wav_stems,
    try_provider_music_generation,
)
from app.providers.ffmpeg_util import render_music_video_mp4, resolve_ffmpeg_bin
from app.providers.registry import has_live_music_provider, has_live_video_provider
from app.security import assert_tenant_access, get_current_user, get_optional_user, record_audit
from app.ws_manager import ws_manager

router = APIRouter(prefix="/studio", tags=["Studio"])

DEMO_SYNTH_DISCLOSURE = (
    "No external licensed music/video generation provider API key is configured. "
    "MX13 generated this playable 44.1kHz stereo WAV & storyboard locally using DEMO_SYNTH_PREVIEW. "
    "Configure a provider in AI Model Manager for external AI audio/video synthesis."
)


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class ProjectCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    artist_id: str | None = None
    description: str = ""
    genre: str = "Electronic"
    bpm: int = 120
    musical_key: str = "A minor"
    status: str = "in_progress"
    daw_state: dict[str, Any] = Field(default_factory=dict)


class ProjectUpdate(BaseModel):
    title: str | None = None
    artist_id: str | None = None
    description: str | None = None
    genre: str | None = None
    bpm: int | None = None
    musical_key: str | None = None
    status: str | None = None
    daw_state: dict[str, Any] | None = None


class GenerateRequest(BaseModel):
    mode: str = Field(default="song_video")  # song_video | song_only | video_only
    title: str = Field(default="Untitled MX13 Session", min_length=1, max_length=200)
    prompt: str = ""
    style_prompt: str = ""
    negative_prompt: str = ""
    lyrics: str = ""
    artist_id: str | None = None
    project_id: str | None = None
    genre: str = "Cyber-Metal"
    subgenre: str = ""
    bpm: int = 124
    musical_key: str = "D minor"
    time_signature: str = "4/4"
    mood: str = "Dark Cinematic"
    energy: int = 80
    duration_sec: int = 8
    instruments: list[str] = Field(default_factory=lambda: ["Analog Bass", "Lead Synth", "Drums"])
    vocal_style: str = "gritty_baritone"
    vocal_gender: str = "auto"
    vocal_effect: str = "studio_clean"
    voice_profile_id: str | None = None
    duet_mode: bool = False
    language: str = "en"
    structure: list[str] = Field(default_factory=lambda: ["Intro", "Verse 1", "Chorus", "Bridge", "Outro"])
    production_era: str = "Modern Studio"
    groove_feel: str = "Straight"
    style_weight: int = Field(default=75, ge=0, le=100)
    weirdness: int = Field(default=35, ge=0, le=100)
    reference_influence: int = Field(default=60, ge=0, le=100)
    seed: int | None = None
    explicit: bool = False
    provider_id: str | None = None
    batch_count: int = Field(default=1, ge=1, le=4)
    source_track_id: str | None = None
    section_edit_instruction: str | None = None
    authorization_confirmed: bool = True
    simulate_provider_failure: bool = False
    preview_only: bool = False  # explicit free instrumental sketch
    require_provider_audio: bool = False  # never silently downgrade a cloud request


def _compose_generation_prompt(payload: GenerateRequest) -> str:
    parts: list[str] = []
    if payload.prompt.strip():
        parts.append(payload.prompt.strip())
    if payload.style_prompt.strip():
        parts.append(f"Style: {payload.style_prompt.strip()}")
    meta = [
        payload.genre,
        payload.subgenre,
        payload.mood,
        f"{payload.bpm} BPM",
        payload.musical_key,
        f"{payload.time_signature} time",
        payload.groove_feel,
        payload.production_era,
    ]
    meta_clean = ", ".join(m.strip() for m in meta if m and m.strip())
    if meta_clean:
        parts.append(meta_clean)
    if payload.vocal_style != "instrumental" and payload.vocal_gender != "instrumental":
        vox = f"Vocals: {payload.vocal_gender} {payload.vocal_style} ({payload.vocal_effect}, lang={payload.language})"
        if payload.duet_mode:
            vox += " duet"
        parts.append(vox)
    else:
        parts.append("Instrumental only (no vocals)")
    if payload.instruments:
        parts.append("Instruments: " + ", ".join(payload.instruments[:12]))
    if payload.negative_prompt.strip():
        parts.append(f"Exclude: {payload.negative_prompt.strip()}")
    return " | ".join(parts) or payload.title


class TrackUpdate(BaseModel):
    title: str | None = None
    lyrics: str | None = None
    prompt: str | None = None
    genre: str | None = None
    subgenre: str | None = None
    bpm: int | None = None
    musical_key: str | None = None
    mood: str | None = None
    energy: int | None = None
    isrc: str | None = None
    explicit: bool | None = None
    cover_art_url: str | None = None
    mix_settings: dict[str, Any] | None = None
    status: str | None = None


class TrackVersionCreate(BaseModel):
    label: str = "Mix Revision"
    notes: str = ""
    bpm: int | None = None
    musical_key: str | None = None
    re_synthesize: bool = True


class DawStateUpdate(BaseModel):
    daw_state: dict[str, Any]


class VideoProjectCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    project_id: str | None = None
    track_id: str | None = None
    artist_id: str | None = None
    concept: str = ""
    aspect_ratio: str = "16:9"
    style: str = "Neo-Noir Cyberpunk"
    scenes: list[dict[str, Any]] = Field(default_factory=list)


class VideoProjectUpdate(BaseModel):
    title: str | None = None
    concept: str | None = None
    aspect_ratio: str | None = None
    style: str | None = None
    scenes: list[dict[str, Any]] | None = None
    status: str | None = None


class SceneRegenRequest(BaseModel):
    prompt_override: str | None = None
    camera: str | None = None
    duration_sec: int | None = None


class ArtworkCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    project_id: str | None = None
    artist_id: str | None = None
    prompt: str = ""
    width: int = 3000
    height: int = 3000
    color_space: str = "RGB"
    file_format: str = "PNG"
    image_url: str = "/assets/album-rabbit-holes.png"
    has_text_overlay: bool = False
    contains_urls_or_logos: bool = False


class ArtworkValidateRequest(BaseModel):
    width: int = 3000
    height: int = 3000
    color_space: str = "RGB"
    file_format: str = "PNG"
    file_size_mb: float = 4.2
    contains_urls_or_logos: bool = False
    contains_pricing_or_dates: bool = False
    blurry_or_pixelated: bool = False
    explicit_text_mismatch: bool = False


class SfxCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    category: str = "Cinematic Impact"
    prompt: str = ""
    duration_sec: float = Field(default=2.0, ge=0.5, le=10.0)


class VoiceProfileCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    artist_id: str | None = None
    voice_type: str = "synthetic"  # synthetic | cloned | licensed_preset
    timbre: str = "Warm Baritone"
    language: str = "en"
    provider_id: str = "elevenlabs"
    is_cloned: bool = False
    consent_verified: bool = False
    consent_holder_name: str | None = None
    consent_document_ref: str | None = None
    consent_statement_signed: bool = False


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _generate_isrc() -> str:
    code = str(uuid.uuid4().int % 90000 + 10000)
    return f"CA-MX1-26-{code}"


def _build_storyboard_scenes(title: str, prompt: str, lyrics: str, structure: list[str]) -> list[dict[str, Any]]:
    sections = structure or ["Intro", "Verse 1", "Chorus", "Outro"]
    lyric_lines = [ln.strip() for ln in (lyrics or "").splitlines() if ln.strip() and not ln.strip().startswith("[")]
    cameras = [
        "Wide anamorphic drone push-in",
        "Steadicam tracking close-up",
        "Dynamic crane orbit synced to downbeat",
        "Macro slow-motion lighting transition",
        "High-altitude silhouette pull-back",
    ]
    scenes: list[dict[str, Any]] = []
    for idx, section in enumerate(sections[:6]):
        cue = lyric_lines[idx % len(lyric_lines)] if lyric_lines else f"Instrumental motif — {section}"
        scenes.append(
            {
                "index": idx,
                "section": section,
                "duration_sec": 18 if "chorus" in section.lower() else 14,
                "camera": cameras[idx % len(cameras)],
                "prompt": f"[{section}] Cinematic visual for '{title}': {prompt or 'Neon studio performance with dramatic shadows'}",
                "lyric_cue": cue,
                "revision": 1,
            }
        )
    return scenes


def _validate_artwork_specs(req: ArtworkValidateRequest) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []

    if req.width != req.height:
        errors.append(f"Artwork must be 1:1 square (received {req.width}x{req.height}).")
    if req.width < 1400 or req.height < 1400:
        errors.append(f"Minimum DSP resolution is 1400x1400 px (recommended 3000x3000 px); received {req.width}x{req.height}.")
    elif req.width < 3000 or req.height < 3000:
        warnings.append(f"Resolution {req.width}x{req.height} is below Apple Music / Spotify ideal 3000x3000 px master spec.")

    cs = (req.color_space or "").upper()
    if cs != "RGB":
        errors.append(f"Color space must be RGB (received '{req.color_space}'). CMYK files are rejected by DSPs.")

    fmt = (req.file_format or "").upper()
    if fmt not in ("JPG", "JPEG", "PNG"):
        errors.append(f"Unsupported format '{req.file_format}'. Distributors require lossless PNG or high-quality JPG.")

    if req.file_size_mb > 10.0:
        errors.append(f"File size {req.file_size_mb:.1f} MB exceeds standard 10 MB DSP upload ceiling.")
    if req.contains_urls_or_logos:
        errors.append("Artwork contains store logos, social handles, or URLs prohibited by DSP style guidelines.")
    if req.contains_pricing_or_dates:
        errors.append("Artwork contains pricing, promotional badges, or release dates prohibited by DSPs.")
    if req.blurry_or_pixelated:
        errors.append("Artwork flagged as blurry, upscaled, or pixelated.")
    if req.explicit_text_mismatch:
        warnings.append("Parental Advisory badge should match the release explicit metadata flag.")

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "specs_checked": {
            "aspect_ratio": "1:1",
            "recommended_dimensions": "3000x3000",
            "required_color_space": "RGB",
            "allowed_formats": ["PNG", "JPG"],
        },
    }


# ---------------------------------------------------------------------------
# Projects CRUD
# ---------------------------------------------------------------------------

@router.get("/projects")
def list_projects(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Project).filter(Project.tenant_id == user.tenant_id).order_by(Project.updated_at.desc()).all()
    return {"projects": [p.to_dict() for p in rows]}


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    default_daw = payload.daw_state or {
        "bpm": payload.bpm,
        "time_signature": "4/4",
        "master_volume": 0.85,
        "channels": [
            {"id": "ch_1", "name": "Drums", "volume": 0.85, "pan": 0.0, "mute": False, "solo": False},
            {"id": "ch_2", "name": "Bass", "volume": 0.8, "pan": 0.0, "mute": False, "solo": False},
            {"id": "ch_3", "name": "Synths", "volume": 0.75, "pan": 0.0, "mute": False, "solo": False},
            {"id": "ch_4", "name": "Vocals", "volume": 0.9, "pan": 0.0, "mute": False, "solo": False},
        ],
    }
    project = Project(
        tenant_id=user.tenant_id,
        artist_id=payload.artist_id,
        title=payload.title,
        description=payload.description,
        genre=payload.genre,
        bpm=payload.bpm,
        musical_key=payload.musical_key,
        status=payload.status,
        daw_state=default_daw,
    )
    db.add(project)
    db.flush()
    record_audit(db, action="studio.project_create", resource_type="project", resource_id=project.id, user=user, request=request)
    db.commit()
    db.refresh(project)
    return {"project": project.to_dict()}


@router.put("/projects/{project_id}")
def update_project(
    project_id: str,
    payload: ProjectUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    assert_tenant_access(project.tenant_id, user)
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(project, k, v)
    record_audit(db, action="studio.project_update", resource_type="project", resource_id=project.id, user=user, request=request)
    db.commit()
    db.refresh(project)
    return {"project": project.to_dict()}


@router.delete("/projects/{project_id}")
def delete_project(
    project_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    assert_tenant_access(project.tenant_id, user)
    db.delete(project)
    record_audit(db, action="studio.project_delete", resource_type="project", resource_id=project_id, user=user, request=request)
    db.commit()
    return {"deleted": True, "id": project_id}


# ---------------------------------------------------------------------------
# Multi-Mode Generation (song_video | song_only | video_only)
# ---------------------------------------------------------------------------

@router.post("/generate", status_code=status.HTTP_201_CREATED)
def generate_studio_content(
    payload: GenerateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mode = payload.mode.strip().lower()
    if mode not in ("song_video", "song_only", "video_only"):
        raise HTTPException(status_code=400, detail="mode must be 'song_video', 'song_only', or 'video_only'.")

    if payload.preview_only and (mode != "song_only" or payload.require_provider_audio):
        raise HTTPException(status_code=400, detail="Free previews are song sketches only.")
    live_music, music_pid = has_live_music_provider(db, user.tenant_id, payload.provider_id)
    if payload.preview_only:
        live_music = False
        payload.vocal_style = "instrumental"
        payload.vocal_gender = "instrumental"
        payload.duration_sec = min(12, max(4, payload.duration_sec))
    if payload.require_provider_audio and (not live_music or (payload.provider_id and music_pid != payload.provider_id)):
        raise HTTPException(status_code=400, detail="Connect your selected music service before creating.")
    live_video, video_pid = has_live_video_provider(db, user.tenant_id, payload.provider_id)

    # Start conservative — ONLY upgrade to PROVIDER_AI if real verified provider audio/video bytes are produced!
    gen_source = "DEMO_SYNTH_PREVIEW"
    effective_provider = "local_synth"
    disclosure = DEMO_SYNTH_DISCLOSURE

    # Create or attach project
    project_id = payload.project_id
    if not project_id:
        project = Project(
            tenant_id=user.tenant_id,
            artist_id=payload.artist_id,
            title=payload.title,
            description=payload.prompt,
            genre=payload.genre,
            bpm=payload.bpm,
            musical_key=payload.musical_key,
            status="in_progress",
            daw_state={
                "bpm": payload.bpm,
                "time_signature": payload.time_signature or "4/4",
                "master_volume": 0.85,
                "channels": [
                    {"id": "ch_drums", "name": "Drums", "volume": 0.85, "pan": 0.0, "mute": False, "solo": False},
                    {"id": "ch_bass", "name": "Bass", "volume": 0.82, "pan": 0.0, "mute": False, "solo": False},
                    {"id": "ch_synth", "name": "Synths", "volume": 0.78, "pan": 0.0, "mute": False, "solo": False},
                    {"id": "ch_vox", "name": "Vocals", "volume": 0.9, "pan": 0.0, "mute": False, "solo": False},
                ],
            },
        )
        db.add(project)
        db.flush()
        project_id = project.id

    credits_cost = (8 if mode == "song_video" else 5 if mode == "song_only" else 4) * payload.batch_count
    if payload.preview_only:
        credits_cost = 0
    if user.credits_balance < credits_cost:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Insufficient credits ({user.credits_balance} available, {credits_cost} required). Top up a never-expire credit pack in Settings.",
        )
    user.credits_balance -= credits_cost
    credits_deducted = credits_cost

    job = GenerationJob(
        tenant_id=user.tenant_id,
        user_id=user.id,
        mode=mode,
        title=payload.title,
        status="processing",
        progress=25,
        generation_source=gen_source,
        provider_id=effective_provider,
        credits_used=credits_deducted,
        input_payload=payload.model_dump(),
        disclosure=disclosure,
    )
    db.add(job)
    db.flush()

    ws_manager.broadcast_sync(
        {"type": "job_progress", "job_id": job.id, "status": "processing", "progress": 25},
        tenant_id=user.tenant_id,
    )

    created_tracks: list[Track] = []
    video_project: VideoProject | None = None
    try:
        if payload.simulate_provider_failure:
            raise RuntimeError("Upstream generation provider returned an error (simulated failure).")

        if mode in ("song_video", "song_only"):
            for take_idx in range(payload.batch_count):
                take_title = payload.title if payload.batch_count == 1 else f"{payload.title} (Take {take_idx + 1})"
                effective_bpm = payload.bpm + (take_idx * 2)
                provider_res = None
                composed_prompt = _compose_generation_prompt(payload)
                if live_music:
                    provider_res = try_provider_music_generation(
                        db,
                        user.tenant_id,
                        payload.provider_id or music_pid,
                        composed_prompt,
                        payload.duration_sec,
                    )

                if provider_res:
                    wav_path = provider_res["path"]
                    sha256 = provider_res["sha256"]
                    actual_duration_sec = provider_res["duration_sec"]
                    track_source = "PROVIDER_AI"
                    track_provider = provider_res["provider_id"]
                    track_disclosure = (
                        f"Verified audio generated via configured provider '{track_provider}' "
                        f"(model: {provider_res['model']}, measured duration: {provider_res['actual_duration_sec']}s)."
                    )
                    gen_source = "PROVIDER_AI"
                    effective_provider = track_provider
                    disclosure = track_disclosure
                else:
                    if payload.require_provider_audio:
                        raise RuntimeError("The music service did not return playable audio. No preview was substituted.")
                    stem = f"trk_{uuid.uuid4().hex[:12]}"
                    wav_path, sha256 = synthesize_track_wav(
                        stem,
                        bpm=effective_bpm,
                        musical_key=payload.musical_key,
                        genre=payload.genre,
                        duration_sec=payload.duration_sec,
                        energy=payload.energy,
                    )
                    measured = measure_wav_duration(wav_path)
                    actual_duration_sec = max(1, int(round(measured))) if measured > 0 else min(12, max(4, payload.duration_sec))
                    track_source = "DEMO_SYNTH_PREVIEW"
                    track_provider = "local_synth"
                    track_disclosure = (
                        f"DEMO_SYNTH_PREVIEW ({actual_duration_sec}s measured WAV; requested {payload.duration_sec}s). "
                        + DEMO_SYNTH_DISCLOSURE
                    )
                    disclosure = track_disclosure

                track = Track(
                    tenant_id=user.tenant_id,
                    project_id=project_id,
                    artist_id=payload.artist_id,
                    title=take_title,
                    prompt=payload.prompt,
                    lyrics=payload.lyrics,
                    genre=payload.genre,
                    subgenre=payload.subgenre,
                    bpm=effective_bpm,
                    musical_key=payload.musical_key,
                    mood=payload.mood,
                    energy=payload.energy,
                    duration_sec=actual_duration_sec,
                    instruments=payload.instruments,
                    vocal_style=payload.vocal_style,
                    duet_mode=payload.duet_mode,
                    language=payload.language,
                    structure=payload.structure,
                    isrc=_generate_isrc(),
                    audio_file_path=str(wav_path),
                    audio_sha256=sha256,
                    generation_source=track_source,
                    provider_id=track_provider,
                    disclosure=track_disclosure,
                    explicit=bool(payload.explicit),
                    mix_settings={
                        "eq_low_db": 0.0,
                        "eq_mid_db": 0.0,
                        "eq_high_db": 1.0,
                        "lufs_target": -14.0,
                        "generation_setup": {
                            "style_prompt": payload.style_prompt,
                            "negative_prompt": payload.negative_prompt,
                            "time_signature": payload.time_signature,
                            "vocal_gender": payload.vocal_gender,
                            "vocal_style": payload.vocal_style,
                            "vocal_effect": payload.vocal_effect,
                            "voice_profile_id": payload.voice_profile_id,
                            "production_era": payload.production_era,
                            "groove_feel": payload.groove_feel,
                            "style_weight": payload.style_weight,
                            "weirdness": payload.weirdness,
                            "reference_influence": payload.reference_influence,
                            "seed": payload.seed,
                            "composed_prompt": composed_prompt,
                        },
                    },
                    version_number=1,
                    status="ready",
                )
                db.add(track)
                db.flush()

                db.add(
                    TrackVersion(
                        tenant_id=user.tenant_id,
                        track_id=track.id,
                        version_number=1,
                        label="Initial Generation",
                        notes=payload.section_edit_instruction or "Generated in MX13 Studio.",
                        audio_file_path=str(wav_path),
                        audio_sha256=sha256,
                        generation_source=track_source,
                        parameters={
                            "bpm": effective_bpm,
                            "musical_key": payload.musical_key,
                            "time_signature": payload.time_signature,
                            "genre": payload.genre,
                            "style_prompt": payload.style_prompt,
                            "negative_prompt": payload.negative_prompt,
                            "production_era": payload.production_era,
                            "groove_feel": payload.groove_feel,
                            "vocal_gender": payload.vocal_gender,
                            "vocal_style": payload.vocal_style,
                            "vocal_effect": payload.vocal_effect,
                            "style_weight": payload.style_weight,
                            "weirdness": payload.weirdness,
                            "seed": payload.seed,
                            "measured_duration_sec": actual_duration_sec,
                            "requested_duration_sec": payload.duration_sec,
                        },
                    )
                )
                db.add(
                    CreationRecord(
                        tenant_id=user.tenant_id,
                        track_id=track.id,
                        creator_name=user.display_name,
                        generation_source=track_source,
                        provider_id=track_provider,
                        prompt_snapshot=composed_prompt,
                        lyrics_snapshot=payload.lyrics,
                        parameters={
                            "mode": mode,
                            "bpm": effective_bpm,
                            "musical_key": payload.musical_key,
                            "time_signature": payload.time_signature,
                            "genre": payload.genre,
                            "style_prompt": payload.style_prompt,
                            "negative_prompt": payload.negative_prompt,
                            "production_era": payload.production_era,
                            "groove_feel": payload.groove_feel,
                            "vocal_gender": payload.vocal_gender,
                            "vocal_style": payload.vocal_style,
                            "vocal_effect": payload.vocal_effect,
                            "style_weight": payload.style_weight,
                            "weirdness": payload.weirdness,
                            "seed": payload.seed,
                            "measured_duration_sec": actual_duration_sec,
                            "isrc": track.isrc,
                            "source_track_id": payload.source_track_id,
                            "section_edit_instruction": payload.section_edit_instruction,
                        },
                        audio_sha256=sha256,
                    )
                )
                created_tracks.append(track)

        if mode in ("song_video", "video_only"):
            linked_track_id = created_tracks[0].id if created_tracks else payload.source_track_id
            scenes = _build_storyboard_scenes(payload.title, payload.prompt, payload.lyrics, payload.structure)
            video_project = VideoProject(
                tenant_id=user.tenant_id,
                project_id=project_id,
                track_id=linked_track_id,
                artist_id=payload.artist_id,
                title=f"{payload.title} — Music Video",
                concept=payload.prompt or f"Music video concept for {payload.title}",
                aspect_ratio="16:9",
                style=f"{payload.genre} / {payload.mood}",
                scenes=scenes,
                generation_source="DEMO_SYNTH_PREVIEW",
                provider_id="local_storyboard" if not live_video else video_pid,
                disclosure=(
                    "Storyboard & beat-reactive canvas preview generated locally (DEMO_SYNTH_PREVIEW). "
                    "Connect a licensed generative video provider in AI Model Manager for rendered video clips."
                ),
                status="storyboard_ready",
            )
            db.add(video_project)
            db.flush()
    except Exception as exc:
        # Automatic credit refund on generation failure
        if credits_deducted > 0:
            user.credits_balance += credits_deducted
        job.status = "failed"
        job.progress = 0
        job.credits_used = 0
        job.result_summary = {"error": str(exc), "credits_refunded": credits_deducted}
        record_audit(
            db,
            action="studio.generate_failed_refunded",
            resource_type="generation_job",
            resource_id=job.id,
            user=user,
            status_text="failed",
            details={"error": str(exc), "credits_refunded": credits_deducted},
            request=request,
        )
        db.commit()
        ws_manager.broadcast_sync(
            {"type": "job_failed", "job_id": job.id, "status": "failed", "credits_refunded": credits_deducted},
            tenant_id=user.tenant_id,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "message": f"Generation failed: {exc}",
                "job_id": job.id,
                "credits_refunded": credits_deducted,
                "credits_balance": user.credits_balance,
            },
        ) from exc

    job.generation_source = gen_source
    job.provider_id = effective_provider
    job.disclosure = disclosure
    job.status = "completed"
    job.progress = 100
    job.completed_at = datetime.now(timezone.utc)
    job.result_summary = {
        "project_id": project_id,
        "track_ids": [t.id for t in created_tracks],
        "video_project_id": video_project.id if video_project else None,
        "generation_source": gen_source,
    }

    record_audit(
        db,
        action="studio.generate",
        resource_type="generation_job",
        resource_id=job.id,
        user=user,
        details={"mode": mode, "generation_source": gen_source, "tracks_created": len(created_tracks)},
        request=request,
    )
    db.commit()

    ws_manager.broadcast_sync(
        {
            "type": "job_completed",
            "job_id": job.id,
            "status": "completed",
            "progress": 100,
            "generation_source": gen_source,
        },
        tenant_id=user.tenant_id,
    )

    return {
        "job": job.to_dict(),
        "tracks": [t.to_dict() for t in created_tracks],
        "video_project": video_project.to_dict() if video_project else None,
        "disclosure": disclosure,
    }


@router.get("/jobs")
def list_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(GenerationJob).filter(GenerationJob.tenant_id == user.tenant_id).order_by(GenerationJob.created_at.desc()).limit(50).all()
    return {"jobs": [j.to_dict() for j in rows]}


# ---------------------------------------------------------------------------
# Tracks, Versions & Playable Audio
# ---------------------------------------------------------------------------

@router.get("/tracks")
def list_tracks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Track).filter(Track.tenant_id == user.tenant_id).order_by(Track.created_at.desc()).all()
    return {"tracks": [t.to_dict() for t in rows]}


@router.post("/tracks/import", status_code=201)
async def import_audio_track(
    request: Request, file: UploadFile = File(...),
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Create a playable library track from a user recording or audio file."""
    raw_name = file.filename or "Recording.webm"
    if Path(raw_name).name != raw_name or "/" in raw_name or chr(92) in raw_name:
        raise HTTPException(400, "Invalid filename.")
    ext = Path(raw_name).suffix.lower()
    if ext not in {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".webm", ".mp4", ".aiff"}:
        raise HTTPException(400, "Choose a supported audio file.")
    data = await file.read(50 * 1024 * 1024 + 1)
    if not data or len(data) > 50 * 1024 * 1024:
        raise HTTPException(400, "Choose a non-empty audio file under 50 MB.")
    ffmpeg = resolve_ffmpeg_bin()
    if not ffmpeg:
        raise HTTPException(503, "Audio conversion is unavailable.")
    ensure_directories()
    target = AUDIO_DIR / f"import_{uuid.uuid4().hex}.wav"
    try:
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / ("source" + ext)
            source.write_bytes(data)
            result = subprocess.run(
                [ffmpeg, "-nostdin", "-v", "error", "-i", str(source), "-map", "0:a:0",
                 "-t", "600", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", str(target)],
                capture_output=True, timeout=90,
            )
            if result.returncode or not target.is_file():
                raise ValueError("Could not read audio.")
        duration = measure_wav_duration(target)
        if duration <= 0:
            raise ValueError("No audio found.")
    except (ValueError, OSError, subprocess.TimeoutExpired) as exc:
        target.unlink(missing_ok=True)
        raise HTTPException(422, "Could not read this audio file.") from exc
    title = Path(raw_name).stem[:200] or "Recording"
    project = Project(tenant_id=user.tenant_id, title=title, description="Imported audio", genre="Other")
    db.add(project)
    db.flush()
    track = Track(
        tenant_id=user.tenant_id, project_id=project.id, title=title, genre="Other",
        duration_sec=max(1, round(duration)), audio_file_path=str(target),
        audio_sha256=hashlib.sha256(target.read_bytes()).hexdigest(), generation_source="USER_UPLOAD",
        provider_id="user_upload", disclosure="User-provided recording.",
        cover_art_url="/assets/mx13-music-logo.png", status="ready",
    )
    db.add(track)
    db.flush()
    db.add(TrackVersion(tenant_id=user.tenant_id, track_id=track.id, version_number=1,
                        label="Original recording", audio_file_path=str(target), audio_sha256=track.audio_sha256,
                        generation_source="USER_UPLOAD"))
    record_audit(db, action="studio.track_import", resource_type="track", resource_id=track.id, user=user, request=request)
    db.commit()
    return {"track": track.to_dict()}


@router.get("/tracks/{track_id}")
def get_track(track_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)
    versions = (
        db.query(TrackVersion)
        .filter(TrackVersion.track_id == track.id)
        .order_by(TrackVersion.version_number.desc())
        .all()
    )
    return {"track": track.to_dict(), "versions": [v.to_dict() for v in versions]}


@router.put("/tracks/{track_id}")
def update_track(
    track_id: str,
    payload: TrackUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(track, k, v)
    record_audit(db, action="studio.track_update", resource_type="track", resource_id=track.id, user=user, request=request)
    db.commit()
    db.refresh(track)
    return {"track": track.to_dict()}


@router.post("/tracks/{track_id}/versions", status_code=status.HTTP_201_CREATED)
def create_track_version(
    track_id: str,
    payload: TrackVersionCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)

    next_ver = track.version_number + 1
    new_bpm = payload.bpm or track.bpm
    new_key = payload.musical_key or track.musical_key
    wav_path_str = track.audio_file_path
    sha256 = track.audio_sha256

    if payload.re_synthesize:
        wav_path, sha256 = synthesize_track_wav(
            f"trk_{track.id[:8]}_v{next_ver}",
            bpm=new_bpm,
            musical_key=new_key,
            genre=track.genre,
            duration_sec=track.duration_sec,
            energy=track.energy,
        )
        wav_path_str = str(wav_path)
        track.audio_file_path = wav_path_str
        track.audio_sha256 = sha256
        track.bpm = new_bpm
        track.musical_key = new_key

    track.version_number = next_ver
    version = TrackVersion(
        tenant_id=user.tenant_id,
        track_id=track.id,
        version_number=next_ver,
        label=payload.label,
        notes=payload.notes,
        audio_file_path=wav_path_str,
        audio_sha256=sha256,
        generation_source=track.generation_source,
        parameters={"bpm": new_bpm, "musical_key": new_key},
    )
    db.add(version)
    record_audit(db, action="studio.track_version_create", resource_type="track", resource_id=track.id, user=user, details={"version": next_ver}, request=request)
    db.commit()
    db.refresh(version)
    db.refresh(track)
    return {"version": version.to_dict(), "track": track.to_dict()}


@router.get("/tracks/{track_id}/audio.wav")
def download_track_audio(
    track_id: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    if user is not None:
        assert_tenant_access(track.tenant_id, user)

    path = Path(track.audio_file_path) if track.audio_file_path else None
    if not path or not path.exists():
        if track.generation_source != "DEMO_SYNTH_PREVIEW":
            raise HTTPException(404, "Saved audio file is missing.")
        path, sha = synthesize_track_wav(
            f"regen_{track.id[:12]}",
            bpm=track.bpm,
            musical_key=track.musical_key,
            genre=track.genre,
            duration_sec=track.duration_sec,
            energy=track.energy,
        )
        track.audio_file_path = str(path)
        track.audio_sha256 = sha
        db.commit()

    return FileResponse(
        path=str(path),
        media_type="audio/mpeg" if path.suffix == ".mp3" else "audio/wav",
        filename=f"{track.title.replace(' ', '_')}{path.suffix}",
    )


# ---------------------------------------------------------------------------
# DAW State Persistence
# ---------------------------------------------------------------------------

@router.get("/daw/{project_id}")
def get_daw_state(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    assert_tenant_access(project.tenant_id, user)
    return {"project_id": project.id, "daw_state": project.daw_state}


@router.put("/daw/{project_id}")
def save_daw_state(
    project_id: str,
    payload: DawStateUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    assert_tenant_access(project.tenant_id, user)
    project.daw_state = payload.daw_state
    record_audit(db, action="studio.daw_save", resource_type="project", resource_id=project.id, user=user, request=request)
    db.commit()
    db.refresh(project)
    return {"project_id": project.id, "daw_state": project.daw_state, "updated_at": project.to_dict()["updated_at"]}


# ---------------------------------------------------------------------------
# Video Projects & Per-Scene Regeneration
# ---------------------------------------------------------------------------

@router.get("/videos")
def list_videos(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(VideoProject).filter(VideoProject.tenant_id == user.tenant_id).order_by(VideoProject.created_at.desc()).all()
    return {"videos": [v.to_dict() for v in rows]}


@router.post("/videos", status_code=status.HTTP_201_CREATED)
def create_video(
    payload: VideoProjectCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scenes = payload.scenes or _build_storyboard_scenes(payload.title, payload.concept, "", ["Intro", "Verse 1", "Chorus", "Outro"])
    live_video, video_pid = has_live_video_provider(db, user.tenant_id)
    gen_source = "DEMO_SYNTH_PREVIEW"  # storyboard only; no verified provider video bytes yet
    video = VideoProject(
        tenant_id=user.tenant_id,
        project_id=payload.project_id,
        track_id=payload.track_id,
        artist_id=payload.artist_id,
        title=payload.title,
        concept=payload.concept,
        aspect_ratio=payload.aspect_ratio,
        style=payload.style,
        scenes=scenes,
        generation_source=gen_source,
        provider_id="local_storyboard",
        disclosure=DEMO_SYNTH_DISCLOSURE,
    )
    db.add(video)
    db.flush()
    record_audit(db, action="studio.video_create", resource_type="video_project", resource_id=video.id, user=user, request=request)
    db.commit()
    db.refresh(video)
    return {"video": video.to_dict()}


@router.put("/videos/{video_id}")
def update_video(
    video_id: str,
    payload: VideoProjectUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.get(VideoProject, video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video project not found.")
    assert_tenant_access(video.tenant_id, user)
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(video, k, v)
    record_audit(db, action="studio.video_update", resource_type="video_project", resource_id=video.id, user=user, request=request)
    db.commit()
    db.refresh(video)
    return {"video": video.to_dict()}


@router.post("/videos/{video_id}/scenes/{scene_index}/regenerate")
def regenerate_video_scene(
    video_id: str,
    scene_index: int,
    payload: SceneRegenRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.get(VideoProject, video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video project not found.")
    assert_tenant_access(video.tenant_id, user)

    scenes = list(video.scenes or [])
    if scene_index < 0 or scene_index >= len(scenes):
        raise HTTPException(status_code=404, detail=f"Scene index {scene_index} out of range (0..{max(0, len(scenes) - 1)}).")

    scene = dict(scenes[scene_index])
    rev = int(scene.get("revision", 1)) + 1
    scene["revision"] = rev
    if payload.prompt_override:
        scene["prompt"] = payload.prompt_override
    else:
        scene["prompt"] = f"{scene.get('prompt', '')} [Regen v{rev}: enhanced cinematic lighting & camera motion]"
    if payload.camera:
        scene["camera"] = payload.camera
    if payload.duration_sec:
        scene["duration_sec"] = payload.duration_sec
    scene["regenerated_at"] = datetime.now(timezone.utc).isoformat()

    scenes[scene_index] = scene
    video.scenes = scenes

    live_video, _ = has_live_video_provider(db, user.tenant_id)
    gen_source = "DEMO_SYNTH_PREVIEW"  # storyboard only; no verified provider video bytes yet
    record_audit(
        db,
        action="studio.video_scene_regenerate",
        resource_type="video_project",
        resource_id=video.id,
        user=user,
        details={"scene_index": scene_index, "revision": rev},
        request=request,
    )
    db.commit()
    db.refresh(video)
    return {
        "video": video.to_dict(),
        "scene": scene,
        "generation_source": gen_source,
        "disclosure": DEMO_SYNTH_DISCLOSURE if gen_source != "PROVIDER_AI" else "Regenerated via configured video provider.",
    }


class RenderMp4Request(BaseModel):
    aspect_ratio: str | None = None


@router.post("/videos/{video_id}/render-mp4")
def render_video_mp4(
    video_id: str,
    payload: RenderMp4Request,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.get(VideoProject, video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video project not found.")
    assert_tenant_access(video.tenant_id, user)

    track = db.get(Track, video.track_id) if video.track_id else None
    if not track:
        track = (
            db.query(Track)
            .filter(Track.tenant_id == user.tenant_id)
            .order_by(Track.created_at.desc())
            .first()
        )
    if not track or not track.audio_file_path or not Path(track.audio_file_path).is_file():
        raise HTTPException(status_code=404, detail="No linked audio track WAV found on disk for MP4 rendering.")

    ratio = payload.aspect_ratio or video.aspect_ratio or "9:16"
    try:
        rendered = render_music_video_mp4(
            video_id=video.id,
            title=video.title,
            audio_wav_path=Path(track.audio_file_path),
            cover_url=track.cover_art_url,
            aspect_ratio=ratio,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    record_audit(
        db,
        action="studio.video_render_mp4",
        resource_type="video_project",
        resource_id=video.id,
        user=user,
        details={"aspect_ratio": ratio, "filename": rendered["filename"], "size_bytes": rendered["size_bytes"]},
        request=request,
    )
    db.commit()
    return rendered


@router.get("/videos/{video_id}/mp4/{filename}")
def download_video_mp4(
    video_id: str,
    filename: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    video = db.get(VideoProject, video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video project not found.")
    if user:
        assert_tenant_access(video.tenant_id, user)
    target = (STORAGE_DIR / "videos" / video_id / filename).resolve()
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Rendered MP4 file not found.")
    return FileResponse(str(target), media_type="video/mp4", filename=filename)


# ---------------------------------------------------------------------------
# Artwork & DSP Spec Validator
# ---------------------------------------------------------------------------

@router.get("/artwork")
def list_artwork(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(ArtworkAsset).filter(ArtworkAsset.tenant_id == user.tenant_id).order_by(ArtworkAsset.created_at.desc()).all()
    return {"artwork": [a.to_dict() for a in rows]}


@router.post("/artwork", status_code=status.HTTP_201_CREATED)
def create_artwork(
    payload: ArtworkCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = _validate_artwork_specs(
        ArtworkValidateRequest(
            width=payload.width,
            height=payload.height,
            color_space=payload.color_space,
            file_format=payload.file_format,
            contains_urls_or_logos=payload.contains_urls_or_logos,
        )
    )
    asset = ArtworkAsset(
        tenant_id=user.tenant_id,
        project_id=payload.project_id,
        artist_id=payload.artist_id,
        title=payload.title,
        prompt=payload.prompt,
        width=payload.width,
        height=payload.height,
        color_space=payload.color_space,
        file_format=payload.file_format,
        image_url=payload.image_url,
        distributor_valid=report["valid"],
        validation_report=report,
        generation_source="DEMO_SYNTH_PREVIEW",
    )
    db.add(asset)
    db.flush()
    record_audit(db, action="studio.artwork_create", resource_type="artwork", resource_id=asset.id, user=user, request=request)
    db.commit()
    db.refresh(asset)
    return {"artwork": asset.to_dict()}


@router.post("/artwork/validate")
def validate_artwork(payload: ArtworkValidateRequest, _user: User = Depends(get_current_user)):
    return _validate_artwork_specs(payload)


# ---------------------------------------------------------------------------
# Sound Effects (SFX)
# ---------------------------------------------------------------------------

@router.get("/sfx")
def list_sfx(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(SoundEffect).filter(SoundEffect.tenant_id == user.tenant_id).order_by(SoundEffect.created_at.desc()).all()
    return {"sfx": [s.to_dict() for s in rows]}


@router.post("/sfx", status_code=status.HTTP_201_CREATED)
def create_sfx(
    payload: SfxCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    wav_path = synthesize_sfx_wav(f"sfx_{uuid.uuid4().hex[:10]}", category=payload.category, duration_sec=payload.duration_sec)
    item = SoundEffect(
        tenant_id=user.tenant_id,
        title=payload.title,
        category=payload.category,
        prompt=payload.prompt,
        duration_sec=payload.duration_sec,
        audio_file_path=str(wav_path),
        generation_source="DEMO_SYNTH_PREVIEW",
    )
    db.add(item)
    db.flush()
    record_audit(db, action="studio.sfx_create", resource_type="sound_effect", resource_id=item.id, user=user, request=request)
    db.commit()
    db.refresh(item)
    return {"sfx": item.to_dict()}


# ---------------------------------------------------------------------------
# Voice Profiles (Mandatory Consent Gate for Voice Cloning!)
# ---------------------------------------------------------------------------

@router.get("/voices")
def list_voices(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(VoiceProfile).filter(VoiceProfile.tenant_id == user.tenant_id).order_by(VoiceProfile.created_at.desc()).all()
    return {"voices": [v.to_dict() for v in rows]}


@router.post("/voices", status_code=status.HTTP_201_CREATED)
def create_voice(
    payload: VoiceProfileCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cloning_requested = payload.is_cloned or payload.voice_type.strip().lower() == "cloned"
    if cloning_requested:
        has_holder = bool(payload.consent_holder_name and payload.consent_holder_name.strip())
        has_proof = bool(payload.consent_statement_signed or (payload.consent_document_ref and payload.consent_document_ref.strip()))
        if not (payload.consent_verified and has_holder and has_proof):
            record_audit(
                db,
                action="studio.voice_clone_blocked_no_consent",
                resource_type="voice_profile",
                user=user,
                status_text="denied",
                details={"name": payload.name},
                request=request,
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Voice cloning requires verified rights-holder consent: set consent_verified=true, "
                    "provide consent_holder_name, and include consent_statement_signed=true or consent_document_ref."
                ),
            )

    voice = VoiceProfile(
        tenant_id=user.tenant_id,
        artist_id=payload.artist_id,
        name=payload.name,
        voice_type="cloned" if cloning_requested else payload.voice_type,
        timbre=payload.timbre,
        language=payload.language,
        provider_id=payload.provider_id,
        is_cloned=cloning_requested,
        consent_verified=payload.consent_verified if cloning_requested else True,
        consent_holder_name=payload.consent_holder_name,
        consent_document_ref=payload.consent_document_ref,
        consent_recorded_at=datetime.now(timezone.utc) if payload.consent_verified else None,
    )
    db.add(voice)
    db.flush()
    record_audit(
        db,
        action="studio.voice_create",
        resource_type="voice_profile",
        resource_id=voice.id,
        user=user,
        details={"is_cloned": cloning_requested, "consent_verified": voice.consent_verified},
        request=request,
    )
    db.commit()
    db.refresh(voice)
    return {"voice": voice.to_dict()}


# ---------------------------------------------------------------------------
# Hardened File Upload Validation (Section 25/27)
# ---------------------------------------------------------------------------

ALLOWED_UPLOAD_RULES: dict[str, set[str]] = {
    "audio": {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"},
    "image": {".png", ".jpg", ".jpeg", ".webp"},
    "video": {".mp4", ".mov", ".webm"},
    "document": {".txt", ".md", ".lrc", ".json"},
}
ALLOWED_MIME_PREFIXES = ("audio/", "image/", "video/", "text/", "application/json")
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB


@router.get("/uploads")
def list_uploaded_media(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """List uploaded media files owned by the current tenant."""
    ensure_directories()
    logs = (
        db.query(AuditLog)
        .filter(AuditLog.tenant_id == user.tenant_id, AuditLog.action == "studio.file_upload")
        .order_by(AuditLog.created_at.desc())
        .limit(100)
        .all()
    )
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for log in logs:
        fname = log.resource_id or ""
        if not fname or fname in seen:
            continue
        p = UPLOADS_DIR / fname
        if not p.is_file():
            continue
        seen.add(fname)
        details = log.details or {}
        items.append(
            {
                "id": fname,
                "stored_filename": fname,
                "original_filename": details.get("original_filename") or fname,
                "media_kind": details.get("media_kind") or "audio",
                "content_type": details.get("mime") or "application/octet-stream",
                "size_bytes": p.stat().st_size,
                "sha256": details.get("sha256") or "",
                "download_url": f"/api/v1/studio/uploads/{fname}",
                "uploaded_at": log.created_at.isoformat() if log.created_at else None,
            }
        )
    return {"uploads": items}


@router.get("/uploads/{filename}")
def get_uploaded_media(
    filename: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if "/" in filename or "\\" in filename or ".." in filename or "\x00" in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    target = (UPLOADS_DIR / filename).resolve()
    try:
        target.relative_to(UPLOADS_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid path.")
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Uploaded media file not found.")
    if user:
        log = (
            db.query(AuditLog)
            .filter(AuditLog.action == "studio.file_upload", AuditLog.resource_id == filename)
            .first()
        )
        if log and log.tenant_id != user.tenant_id and user.role != "admin":
            raise HTTPException(status_code=403, detail="Access denied.")
    return FileResponse(str(target), filename=filename)


@router.post("/uploads", status_code=status.HTTP_201_CREATED)
async def upload_media_file(
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Validate and safely store uploaded audio/image/video/lyrics media files."""
    raw_name = (file.filename or "").strip()
    if not raw_name:
        raise HTTPException(status_code=400, detail="Filename is required.")
    if ".." in raw_name or "/" in raw_name or "\\" in raw_name or "\x00" in raw_name:
        raise HTTPException(status_code=400, detail="Unsafe filename detected (path traversal characters are not allowed).")

    ext = Path(raw_name).suffix.lower()
    mime = (file.content_type or "").lower().split(";")[0].strip()

    media_kind = None
    for kind, exts in ALLOWED_UPLOAD_RULES.items():
        if ext in exts:
            media_kind = kind
            break

    if media_kind is None:
        raise HTTPException(
            status_code=400,
            detail=f"Disallowed file extension '{ext}'. Allowed: audio (.wav/.mp3/.flac/.ogg/.m4a/.aac), image (.png/.jpg/.jpeg/.webp), video (.mp4/.mov/.webm), document (.txt/.md/.lrc/.json).",
        )

    valid_mime = (
        mime.startswith(f"{media_kind}/")
        if media_kind != "document"
        else (mime.startswith("text/") or mime in ("application/json", "application/octet-stream", ""))
    )
    if not valid_mime:
        raise HTTPException(
            status_code=400,
            detail=f"MIME type '{mime or 'unknown'}' does not match {media_kind} extension '{ext}'.",
        )

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"File exceeds maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")

    ensure_directories()
    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(raw_name).stem).strip("_")[:60] or "upload"
    unique_name = f"{uuid.uuid4().hex[:10]}_{safe_stem}{ext}"
    dest = UPLOADS_DIR / unique_name
    dest.write_bytes(data)
    sha256 = hashlib.sha256(data).hexdigest()

    record_audit(
        db,
        action="studio.file_upload",
        resource_type="media_upload",
        resource_id=unique_name,
        user=user,
        details={
            "original_filename": raw_name,
            "media_kind": media_kind,
            "mime": mime or "application/octet-stream",
            "size_bytes": len(data),
            "sha256": sha256,
        },
        request=request,
    )
    db.commit()

    return {
        "upload": {
            "id": unique_name,
            "original_filename": raw_name,
            "stored_filename": unique_name,
            "media_kind": media_kind,
            "content_type": mime or "application/octet-stream",
            "size_bytes": len(data),
            "sha256": sha256,
            "download_url": f"/api/v1/studio/uploads/{unique_name}",
            "validated": True,
        }
    }


# ---------------------------------------------------------------------------
# Real DSP 6-Stem Separation & Offline Master Rendering
# ---------------------------------------------------------------------------

class RenderMasterRequest(BaseModel):
    format: str = "wav"
    preset: str = "streaming_warm"
    eq_low_db: float = 0.0
    eq_high_db: float = 0.0
    stereo_width: float = 1.0
    limiter_ceiling_db: float = -1.0
    master_gain_db: float = 0.0


@router.post("/tracks/{track_id}/separate-stems")
def separate_track_stems(
    track_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)
    if not track.audio_file_path or not Path(track.audio_file_path).exists():
        raise HTTPException(status_code=404, detail="Track WAV file not found on disk.")

    result = separate_wav_stems(Path(track.audio_file_path), track_id=track.id)
    record_audit(
        db,
        action="studio.separate_stems",
        resource_type="track",
        resource_id=track.id,
        user=user,
        details={"method": result["separation_method"], "stem_count": len(result["stems"])},
        request=request,
    )
    db.commit()
    return result


@router.get("/tracks/{track_id}/stems/{stem_name}.wav")
def download_track_stem(
    track_id: str,
    stem_name: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)
    if stem_name not in ("vocals", "drums", "bass", "guitar", "piano", "other"):
        raise HTTPException(status_code=400, detail="Invalid stem name.")
    stem_path = STEMS_DIR / track_id / f"{stem_name}.wav"
    if not stem_path.exists():
        raise HTTPException(status_code=404, detail="Stem not separated yet; run POST /separate-stems first.")
    return FileResponse(str(stem_path), media_type="audio/wav", filename=f"{track.title}_{stem_name}.wav")


@router.post("/tracks/{track_id}/render-master")
def render_track_master(
    track_id: str,
    payload: RenderMasterRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)
    if not track.audio_file_path or not Path(track.audio_file_path).exists():
        raise HTTPException(status_code=404, detail="Track WAV file not found on disk.")

    try:
        result = render_mastered_audio(
            Path(track.audio_file_path),
            track_id=track.id,
            bpm=track.bpm or 120,
            mix_settings=payload.model_dump(),
            target_format=payload.format,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    track.mix_settings = {**(track.mix_settings or {}), **payload.model_dump(), "last_master_peak_dbfs": result["peak_dbfs"], "last_master_lufs": result["lufs_approx"]}
    record_audit(
        db,
        action="studio.render_master",
        resource_type="track",
        resource_id=track.id,
        user=user,
        details={"format": result["format"], "preset": payload.preset, "peak_dbfs": result["peak_dbfs"]},
        request=request,
    )
    db.commit()
    return {"master": result}


@router.get("/tracks/{track_id}/masters/{filename}")
def download_rendered_master(
    track_id: str,
    filename: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)
    if ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    file_path = MASTERS_DIR / track_id / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Rendered master file not found.")
    media_type = "audio/midi" if filename.endswith(".mid") else "application/octet-stream"
    if filename.endswith(".wav"):
        media_type = "audio/wav"
    elif filename.endswith(".mp3"):
        media_type = "audio/mpeg"
    elif filename.endswith(".flac"):
        media_type = "audio/flac"
    return FileResponse(str(file_path), media_type=media_type, filename=filename)
