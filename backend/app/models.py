"""Normalized SQLAlchemy 2.0 ORM models for MX13 Music Studios & Distribution."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


def iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


class Tenant(Base):
    __tablename__ = "tenants"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(160), unique=True, nullable=False, index=True)
    plan: Mapped[str] = mapped_column(String(40), default="studio", nullable=False)
    processing_mode: Mapped[str] = mapped_column(String(32), default="hybrid", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "slug": self.slug,
            "plan": self.plan,
            "processing_mode": self.processing_mode,
            "created_at": iso(self.created_at),
        }


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(160), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="creator", nullable=False)  # creator|studio|label|admin
    workspace_mode: Mapped[str] = mapped_column(String(32), default="creator", nullable=False)
    plan: Mapped[str] = mapped_column(String(32), default="free", nullable=False)
    credits_balance: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mfa_secret_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    privacy_settings: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        default=lambda: {
            "ai_training_opt_out": True,
            "telemetry_opt_in": False,
            "public_profile": False,
            "marketing_emails": False,
            "data_retention_days": 365,
        },
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "email": self.email,
            "display_name": self.display_name,
            "role": self.role,
            "workspace_mode": self.workspace_mode,
            "plan": self.plan,
            "credits_balance": self.credits_balance,
            "mfa_enabled": self.mfa_enabled,
            "privacy_settings": self.privacy_settings,
            "is_active": self.is_active,
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    user_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    action: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    resource_type: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="success", nullable=False)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "action": self.action,
            "resource_type": self.resource_type,
            "resource_id": self.resource_id,
            "status": self.status,
            "ip_address": self.ip_address,
            "details": self.details,
            "created_at": iso(self.created_at),
        }


class EncryptedProviderCredential(Base):
    __tablename__ = "encrypted_provider_credentials"
    __table_args__ = (UniqueConstraint("tenant_id", "provider_id", name="uq_tenant_provider"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    provider_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    encrypted_api_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    api_key_masked: Mapped[str | None] = mapped_column(String(64), nullable=True)
    base_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    default_model: Mapped[str | None] = mapped_column(String(200), nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    processing_mode: Mapped[str] = mapped_column(String(32), default="hybrid", nullable=False)
    fallback_priority: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_test_status: Mapped[str | None] = mapped_column(String(64), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Artist(Base):
    __tablename__ = "artists"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    persona_title: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    genre: Mapped[str] = mapped_column(String(100), default="Electronic / Rock", nullable=False)
    subgenre: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    bio: Mapped[str] = mapped_column(Text, default="", nullable=False)
    visual_identity: Mapped[str] = mapped_column(Text, default="", nullable=False)
    vocal_profile_summary: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    avatar_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    banner_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    brand_colors: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    social_links: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    roster_status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "name": self.name,
            "persona_title": self.persona_title,
            "genre": self.genre,
            "subgenre": self.subgenre,
            "bio": self.bio,
            "visual_identity": self.visual_identity,
            "vocal_profile_summary": self.vocal_profile_summary,
            "avatar_url": self.avatar_url,
            "banner_url": self.banner_url,
            "brand_colors": self.brand_colors,
            "tags": self.tags,
            "social_links": self.social_links,
            "roster_status": self.roster_status,
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("artists.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    genre: Mapped[str] = mapped_column(String(100), default="Cyber-Metal", nullable=False)
    bpm: Mapped[int] = mapped_column(Integer, default=124, nullable=False)
    musical_key: Mapped[str] = mapped_column(String(32), default="D minor", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="in_progress", nullable=False)
    daw_state: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "description": self.description,
            "genre": self.genre,
            "bpm": self.bpm,
            "musical_key": self.musical_key,
            "status": self.status,
            "daw_state": self.daw_state,
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class Track(Base):
    __tablename__ = "tracks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("artists.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, default="", nullable=False)
    lyrics: Mapped[str] = mapped_column(Text, default="", nullable=False)
    genre: Mapped[str] = mapped_column(String(100), default="Electronic", nullable=False)
    subgenre: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    bpm: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    musical_key: Mapped[str] = mapped_column(String(32), default="A minor", nullable=False)
    mood: Mapped[str] = mapped_column(String(80), default="Dark Cinematic", nullable=False)
    energy: Mapped[int] = mapped_column(Integer, default=75, nullable=False)
    duration_sec: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    instruments: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    vocal_style: Mapped[str] = mapped_column(String(100), default="gritty_baritone", nullable=False)
    duet_mode: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    language: Mapped[str] = mapped_column(String(40), default="en", nullable=False)
    structure: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    isrc: Mapped[str] = mapped_column(String(32), default="", nullable=False, index=True)
    explicit: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    audio_file_path: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    audio_sha256: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    cover_art_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    provider_id: Mapped[str] = mapped_column(String(64), default="local_synth", nullable=False)
    disclosure: Mapped[str] = mapped_column(Text, default="", nullable=False)
    mix_settings: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="ready", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "project_id": self.project_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "prompt": self.prompt,
            "lyrics": self.lyrics,
            "genre": self.genre,
            "subgenre": self.subgenre,
            "bpm": self.bpm,
            "musical_key": self.musical_key,
            "mood": self.mood,
            "energy": self.energy,
            "duration_sec": self.duration_sec,
            "instruments": self.instruments,
            "vocal_style": self.vocal_style,
            "duet_mode": self.duet_mode,
            "language": self.language,
            "structure": self.structure,
            "isrc": self.isrc,
            "explicit": self.explicit,
            "audio_url": f"/api/v1/studio/tracks/{self.id}/audio.wav",
            "audio_sha256": self.audio_sha256,
            "cover_art_url": self.cover_art_url,
            "generation_source": self.generation_source,
            "provider_id": self.provider_id,
            "disclosure": self.disclosure,
            "mix_settings": self.mix_settings,
            "version_number": self.version_number,
            "status": self.status,
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class TrackVersion(Base):
    __tablename__ = "track_versions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    track_id: Mapped[str] = mapped_column(String(36), ForeignKey("tracks.id", ondelete="CASCADE"), index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str] = mapped_column(String(120), default="Mix Revision", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    audio_file_path: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    audio_sha256: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "track_id": self.track_id,
            "version_number": self.version_number,
            "label": self.label,
            "notes": self.notes,
            "audio_sha256": self.audio_sha256,
            "generation_source": self.generation_source,
            "parameters": self.parameters,
            "created_at": iso(self.created_at),
        }


class VideoProject(Base):
    __tablename__ = "video_projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    track_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("tracks.id", ondelete="SET NULL"), nullable=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("artists.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    concept: Mapped[str] = mapped_column(Text, default="", nullable=False)
    aspect_ratio: Mapped[str] = mapped_column(String(16), default="16:9", nullable=False)
    style: Mapped[str] = mapped_column(String(100), default="Neo-Noir Cyberpunk", nullable=False)
    scenes: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    provider_id: Mapped[str] = mapped_column(String(64), default="local_storyboard", nullable=False)
    disclosure: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="storyboard_ready", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "project_id": self.project_id,
            "track_id": self.track_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "concept": self.concept,
            "aspect_ratio": self.aspect_ratio,
            "style": self.style,
            "scenes": self.scenes,
            "generation_source": self.generation_source,
            "provider_id": self.provider_id,
            "disclosure": self.disclosure,
            "status": self.status,
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class ArtworkAsset(Base):
    __tablename__ = "artwork_assets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, default="", nullable=False)
    width: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    height: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    color_space: Mapped[str] = mapped_column(String(16), default="RGB", nullable=False)
    file_format: Mapped[str] = mapped_column(String(16), default="PNG", nullable=False)
    image_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    distributor_valid: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    validation_report: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "project_id": self.project_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "prompt": self.prompt,
            "width": self.width,
            "height": self.height,
            "color_space": self.color_space,
            "file_format": self.file_format,
            "image_url": self.image_url,
            "distributor_valid": self.distributor_valid,
            "validation_report": self.validation_report,
            "generation_source": self.generation_source,
            "created_at": iso(self.created_at),
        }


class SoundEffect(Base):
    __tablename__ = "sound_effects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(80), default="Cinematic Impact", nullable=False)
    prompt: Mapped[str] = mapped_column(Text, default="", nullable=False)
    duration_sec: Mapped[float] = mapped_column(Float, default=3.0, nullable=False)
    audio_file_path: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "title": self.title,
            "category": self.category,
            "prompt": self.prompt,
            "duration_sec": self.duration_sec,
            "audio_file_path": self.audio_file_path,
            "generation_source": self.generation_source,
            "created_at": iso(self.created_at),
        }


class VoiceProfile(Base):
    __tablename__ = "voice_profiles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("artists.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    voice_type: Mapped[str] = mapped_column(String(40), default="synthetic", nullable=False)  # synthetic|cloned|licensed_preset
    timbre: Mapped[str] = mapped_column(String(160), default="Warm Baritone", nullable=False)
    language: Mapped[str] = mapped_column(String(40), default="en", nullable=False)
    provider_id: Mapped[str] = mapped_column(String(64), default="elevenlabs", nullable=False)
    is_cloned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_holder_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    consent_document_ref: Mapped[str | None] = mapped_column(String(255), nullable=True)
    consent_recorded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "artist_id": self.artist_id,
            "name": self.name,
            "voice_type": self.voice_type,
            "timbre": self.timbre,
            "language": self.language,
            "provider_id": self.provider_id,
            "is_cloned": self.is_cloned,
            "consent_verified": self.consent_verified,
            "consent_holder_name": self.consent_holder_name,
            "consent_document_ref": self.consent_document_ref,
            "consent_recorded_at": iso(self.consent_recorded_at),
            "created_at": iso(self.created_at),
        }


class GenerationJob(Base):
    __tablename__ = "generation_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    mode: Mapped[str] = mapped_column(String(32), default="song_video", nullable=False)  # song_video|song_only|video_only
    title: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="completed", nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    provider_id: Mapped[str] = mapped_column(String(64), default="local_synth", nullable=False)
    credits_used: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    input_payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    result_summary: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    disclosure: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "mode": self.mode,
            "title": self.title,
            "status": self.status,
            "progress": self.progress,
            "generation_source": self.generation_source,
            "provider_id": self.provider_id,
            "credits_used": self.credits_used,
            "input_payload": self.input_payload,
            "result_summary": self.result_summary,
            "disclosure": self.disclosure,
            "created_at": iso(self.created_at),
            "completed_at": iso(self.completed_at),
        }


class Release(Base):
    __tablename__ = "releases"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("artists.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    release_type: Mapped[str] = mapped_column(String(32), default="single", nullable=False)  # single|ep|album
    upc: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    label_name: Mapped[str] = mapped_column(String(160), default="MX13 Entertainment", nullable=False)
    genre: Mapped[str] = mapped_column(String(100), default="Electronic", nullable=False)
    language: Mapped[str] = mapped_column(String(40), default="en", nullable=False)
    release_date: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    explicit: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    copyright_c: Mapped[str] = mapped_column(String(200), default="© 2026 MX13 Entertainment", nullable=False)
    copyright_p: Mapped[str] = mapped_column(String(200), default="℗ 2026 MX13 Entertainment", nullable=False)
    artwork_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    cover_art_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    track_ids: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    target_dsps: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    territories: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    distribution_mode: Mapped[str] = mapped_column(String(32), default="sandbox", nullable=False)  # sandbox|partner_live
    status: Mapped[str] = mapped_column(String(40), default="draft", nullable=False)  # draft|validated|sandbox_packaged|submitted_partner
    user_approved: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "release_type": self.release_type,
            "upc": self.upc,
            "label_name": self.label_name,
            "genre": self.genre,
            "language": self.language,
            "release_date": self.release_date,
            "explicit": self.explicit,
            "copyright_c": self.copyright_c,
            "copyright_p": self.copyright_p,
            "artwork_id": self.artwork_id,
            "cover_art_url": self.cover_art_url,
            "track_ids": self.track_ids,
            "target_dsps": self.target_dsps,
            "territories": self.territories,
            "distribution_mode": self.distribution_mode,
            "status": self.status,
            "user_approved": self.user_approved,
            "package_url": f"/api/v1/distribution/releases/{self.id}/package",
            "submitted_at": iso(self.submitted_at),
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class StoreDelivery(Base):
    __tablename__ = "store_deliveries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    release_id: Mapped[str] = mapped_column(String(36), ForeignKey("releases.id", ondelete="CASCADE"), index=True)
    dsp_name: Mapped[str] = mapped_column(String(100), nullable=False)
    distribution_mode: Mapped[str] = mapped_column(String(32), default="sandbox", nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="sandbox_staged", nullable=False)
    external_reference: Mapped[str | None] = mapped_column(String(160), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "release_id": self.release_id,
            "dsp_name": self.dsp_name,
            "distribution_mode": self.distribution_mode,
            "status": self.status,
            "external_reference": self.external_reference,
            "updated_at": iso(self.updated_at),
        }


class RoyaltyLedger(Base):
    """Append-only immutable royalty accounting ledger."""

    __tablename__ = "royalty_ledger"
    __table_args__ = (UniqueConstraint("tenant_id", "idempotency_key", name="uq_royalty_idempotency"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    idempotency_key: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    release_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    track_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    entry_type: Mapped[str] = mapped_column(String(40), default="streaming_royalty", nullable=False)  # streaming_royalty|sync_license|marketplace_sale|payout_request|adjustment
    source_dsp: Mapped[str] = mapped_column(String(80), default="Sandbox DSP Statement", nullable=False)
    territory: Mapped[str] = mapped_column(String(16), default="CA", nullable=False)
    amount_cad: Mapped[float] = mapped_column(Float, nullable=False)
    streams_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    data_origin: Mapped[str] = mapped_column(String(32), default="IMPORTED", nullable=False)  # LIVE_PARTNER|IMPORTED|ESTIMATED|SANDBOX_DEMO
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    def to_dict(self, fx_rate: float = 1.0, currency: str = "CAD") -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "idempotency_key": self.idempotency_key,
            "release_id": self.release_id,
            "track_id": self.track_id,
            "entry_type": self.entry_type,
            "source_dsp": self.source_dsp,
            "territory": self.territory,
            "amount_cad": round(self.amount_cad, 4),
            "amount_display": round(self.amount_cad * fx_rate, 2),
            "currency": currency,
            "streams_count": self.streams_count,
            "description": self.description,
            "data_origin": self.data_origin,
            "created_at": iso(self.created_at),
        }


class RoyaltySplit(Base):
    __tablename__ = "royalty_splits"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    release_id: Mapped[str] = mapped_column(String(36), ForeignKey("releases.id", ondelete="CASCADE"), index=True)
    collaborator_name: Mapped[str] = mapped_column(String(160), nullable=False)
    collaborator_email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    role: Mapped[str] = mapped_column(String(80), default="Master & Publishing", nullable=False)
    percentage: Mapped[float] = mapped_column(Float, nullable=False)
    accepted: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "release_id": self.release_id,
            "collaborator_name": self.collaborator_name,
            "collaborator_email": self.collaborator_email,
            "role": self.role,
            "percentage": self.percentage,
            "accepted": self.accepted,
            "created_at": iso(self.created_at),
        }


class RightsRecord(Base):
    __tablename__ = "rights_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    track_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    release_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    rights_holder: Mapped[str] = mapped_column(String(160), default="MX13 Entertainment", nullable=False)
    pro_affiliation: Mapped[str] = mapped_column(String(80), default="SOCAN", nullable=False)
    isrc: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    iswc: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    ai_disclosure: Mapped[str] = mapped_column(String(120), default="Human-Directed AI Assisted", nullable=False)
    license_type: Mapped[str] = mapped_column(String(80), default="All Rights Reserved", nullable=False)
    sync_cleared: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "track_id": self.track_id,
            "release_id": self.release_id,
            "title": self.title,
            "rights_holder": self.rights_holder,
            "pro_affiliation": self.pro_affiliation,
            "isrc": self.isrc,
            "iswc": self.iswc,
            "ai_disclosure": self.ai_disclosure,
            "license_type": self.license_type,
            "sync_cleared": self.sync_cleared,
            "notes": self.notes,
            "created_at": iso(self.created_at),
        }


class CreationRecord(Base):
    """Provenance record capturing how a track was created, edited, and hashed."""

    __tablename__ = "creation_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    track_id: Mapped[str] = mapped_column(String(36), ForeignKey("tracks.id", ondelete="CASCADE"), unique=True, index=True)
    creator_name: Mapped[str] = mapped_column(String(160), default="Dan Owings", nullable=False)
    generation_source: Mapped[str] = mapped_column(String(40), default="DEMO_SYNTH_PREVIEW", nullable=False)
    provider_id: Mapped[str] = mapped_column(String(64), default="local_synth", nullable=False)
    prompt_snapshot: Mapped[str] = mapped_column(Text, default="", nullable=False)
    lyrics_snapshot: Mapped[str] = mapped_column(Text, default="", nullable=False)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    audio_sha256: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    human_authorship_notes: Mapped[str] = mapped_column(Text, default="Creative direction, lyrics, arrangement, and mastering decisions authored by creator.", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "track_id": self.track_id,
            "creator_name": self.creator_name,
            "generation_source": self.generation_source,
            "provider_id": self.provider_id,
            "prompt_snapshot": self.prompt_snapshot,
            "lyrics_snapshot": self.lyrics_snapshot,
            "parameters": self.parameters,
            "audio_sha256": self.audio_sha256,
            "human_authorship_notes": self.human_authorship_notes,
            "created_at": iso(self.created_at),
        }


class LabelApproval(Base):
    __tablename__ = "label_approvals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    release_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    stage: Mapped[str] = mapped_column(String(64), default="A&R Master Sign-Off", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)  # pending|approved|changes_requested|rejected
    reviewer_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    requested_by: Mapped[str] = mapped_column(String(160), default="Studio Producer", nullable=False)
    decided_by: Mapped[str | None] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "release_id": self.release_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "stage": self.stage,
            "status": self.status,
            "reviewer_notes": self.reviewer_notes,
            "requested_by": self.requested_by,
            "decided_by": self.decided_by,
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }


class MarketingCampaign(Base):
    __tablename__ = "marketing_campaigns"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    release_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    channels: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    budget_cad: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    copy_assets: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)  # draft|approved|scheduled_sandbox
    user_approved: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "release_id": self.release_id,
            "artist_id": self.artist_id,
            "name": self.name,
            "channels": self.channels,
            "budget_cad": self.budget_cad,
            "copy_assets": self.copy_assets,
            "status": self.status,
            "user_approved": self.user_approved,
            "created_at": iso(self.created_at),
        }


class SmartLink(Base):
    __tablename__ = "smart_links"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    release_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    slug: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    destinations: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    clicks_demo: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    data_origin: Mapped[str] = mapped_column(String(32), default="SANDBOX_DEMO", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "release_id": self.release_id,
            "slug": self.slug,
            "url": f"https://mx13.link/{self.slug}",
            "title": self.title,
            "destinations": self.destinations,
            "clicks_demo": self.clicks_demo,
            "data_origin": self.data_origin,
            "created_at": iso(self.created_at),
        }


class EpkPage(Base):
    __tablename__ = "epk_pages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    headline: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    bio: Mapped[str] = mapped_column(Text, default="", nullable=False)
    press_quotes: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    highlights: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    contact_email: Mapped[str] = mapped_column(String(255), default="press@mx13studios.com", nullable=False)
    hero_image_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "artist_id": self.artist_id,
            "title": self.title,
            "headline": self.headline,
            "bio": self.bio,
            "press_quotes": self.press_quotes,
            "highlights": self.highlights,
            "contact_email": self.contact_email,
            "hero_image_url": self.hero_image_url,
            "export_url": f"/api/v1/business/epks/{self.id}/export.html",
            "created_at": iso(self.created_at),
        }


class Collaboration(Base):
    __tablename__ = "collaborations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    collaborator_name: Mapped[str] = mapped_column(String(160), nullable=False)
    collaborator_email: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(80), default="Producer", nullable=False)
    permission: Mapped[str] = mapped_column(String(32), default="comment", nullable=False)  # view|comment|edit|owner
    status: Mapped[str] = mapped_column(String(32), default="invited", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "project_id": self.project_id,
            "collaborator_name": self.collaborator_name,
            "collaborator_email": self.collaborator_email,
            "role": self.role,
            "permission": self.permission,
            "status": self.status,
            "notes": self.notes,
            "created_at": iso(self.created_at),
        }


class MarketplaceItem(Base):
    __tablename__ = "marketplace_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(64), default="Beat Pack", nullable=False)  # Beat Pack|Stems|Voice Preset|Video LUT|Sync License
    seller_name: Mapped[str] = mapped_column(String(160), default="MX13 Sound Lab", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    price_credits: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    price_cad: Mapped[float] = mapped_column(Float, default=15.0, nullable=False)
    license_terms: Mapped[str] = mapped_column(String(160), default="Royalty-Free Commercial", nullable=False)
    preview_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    sales_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "title": self.title,
            "category": self.category,
            "seller_name": self.seller_name,
            "description": self.description,
            "price_credits": self.price_credits,
            "price_cad": self.price_cad,
            "license_terms": self.license_terms,
            "preview_url": self.preview_url,
            "sales_count": self.sales_count,
            "created_at": iso(self.created_at),
        }


class MarketplaceOrder(Base):
    __tablename__ = "marketplace_orders"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    item_id: Mapped[str] = mapped_column(String(36), ForeignKey("marketplace_items.id", ondelete="CASCADE"), index=True)
    credits_spent: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    license_code: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="fulfilled", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "item_id": self.item_id,
            "credits_spent": self.credits_spent,
            "license_code": self.license_code,
            "status": self.status,
            "created_at": iso(self.created_at),
        }


class PricingConfig(Base):
    __tablename__ = "pricing_config"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default="default")
    config_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ProductionPipelineRun(Base):
    """Durable 18-agent song+video production DAG with 3 mandatory creator approval gates."""

    __tablename__ = "production_pipeline_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    artist_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("artists.id", ondelete="SET NULL"), nullable=True)
    project_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    track_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("tracks.id", ondelete="SET NULL"), nullable=True)
    video_project_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("video_projects.id", ondelete="SET NULL"), nullable=True)
    release_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("releases.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="awaiting_gate_1", nullable=False)
    current_stage: Mapped[str] = mapped_column(String(80), default="gate_1_lyrics_arrangement", nullable=False)
    brief_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    stages_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    messages_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    approvals_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    artifacts_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "artist_id": self.artist_id,
            "project_id": self.project_id,
            "track_id": self.track_id,
            "video_project_id": self.video_project_id,
            "release_id": self.release_id,
            "title": self.title,
            "status": self.status,
            "current_stage": self.current_stage,
            "brief": self.brief_json or {},
            "stages": self.stages_json or [],
            "messages": self.messages_json or [],
            "approvals": self.approvals_json or {},
            "artifacts": self.artifacts_json or {},
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }
