"""Distribution releases, validation, user-approved sandbox packaging, ZIP export, and catalogue."""

from __future__ import annotations

import io
import json
import uuid
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Artist,
    ArtworkAsset,
    CreationRecord,
    Release,
    RoyaltySplit,
    StoreDelivery,
    Track,
    User,
)
from app.security import assert_tenant_access, get_current_user, record_audit, verify_sensitive_action_auth

router = APIRouter(prefix="/distribution", tags=["Distribution & Catalogue"])


class ReleaseCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    artist_id: str | None = None
    release_type: str = "single"  # single | ep | album
    upc: str = ""
    label_name: str = "MX13 Entertainment"
    genre: str = "Electronic"
    language: str = "en"
    release_date: str = "2026-07-01"
    explicit: bool = False
    copyright_c: str = "© 2026 MX13 Entertainment"
    copyright_p: str = "℗ 2026 MX13 Entertainment"
    artwork_id: str | None = None
    cover_art_url: str = ""
    track_ids: list[str] = Field(default_factory=list)
    target_dsps: list[str] = Field(default_factory=lambda: ["Spotify", "Apple Music", "YouTube Music", "Amazon Music"])
    territories: list[str] = Field(default_factory=lambda: ["Worldwide"])


class ReleaseUpdate(BaseModel):
    title: str | None = None
    artist_id: str | None = None
    release_type: str | None = None
    upc: str | None = None
    label_name: str | None = None
    genre: str | None = None
    language: str | None = None
    release_date: str | None = None
    explicit: bool | None = None
    copyright_c: str | None = None
    copyright_p: str | None = None
    artwork_id: str | None = None
    cover_art_url: str | None = None
    track_ids: list[str] | None = None
    target_dsps: list[str] | None = None
    territories: list[str] | None = None


class ReleaseSubmitRequest(BaseModel):
    user_approved: bool = False
    confirm_password: str | None = None
    totp_code: str | None = None
    confirmation_token: str | None = None


def _generate_upc() -> str:
    return f"198013{uuid.uuid4().int % 1000000:06d}"


def _run_release_validation(db: Session, release: Release) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []

    if not release.title or not release.title.strip():
        errors.append("Release title is required.")
    if not release.release_date or not release.release_date.strip():
        errors.append("Release date (YYYY-MM-DD) is required.")
    if not release.genre or not release.genre.strip():
        errors.append("Primary genre is required.")
    if not release.target_dsps:
        errors.append("Select at least one target DSP store.")
    if not release.track_ids:
        errors.append("Release must include at least one track.")

    tracks: list[Track] = []
    for tid in release.track_ids or []:
        t = db.get(Track, tid)
        if not t or t.tenant_id != release.tenant_id:
            errors.append(f"Track '{tid}' not found in workspace.")
        else:
            tracks.append(t)
            if not t.isrc:
                warnings.append(f"Track '{t.title}' has no ISRC assigned yet; one will be needed for DSP delivery.")
            if t.generation_source == "DEMO_SYNTH_PREVIEW":
                warnings.append(
                    f"Track '{t.title}' uses DEMO_SYNTH_PREVIEW procedural audio and is blocked from live commercial DSP delivery; "
                    "replace with a real recorded/mastered or licensed AI master before partner submission."
                )
            if not t.audio_file_path or not Path(t.audio_file_path).exists():
                errors.append(f"Track '{t.title}' is missing its master WAV audio file.")

    if release.artwork_id:
        art = db.get(ArtworkAsset, release.artwork_id)
        if art and not art.distributor_valid:
            errors.append("Linked cover artwork failed DSP specification checks.")
    elif not release.cover_art_url:
        warnings.append("No cover artwork URL linked; attach a 3000x3000 RGB master cover before partner delivery.")

    splits = db.query(RoyaltySplit).filter(RoyaltySplit.release_id == release.id).all()
    if splits:
        total_pct = round(sum(s.percentage for s in splits), 3)
        if abs(total_pct - 100.0) > 0.01:
            errors.append(f"Royalty splits must total 100% (currently {total_pct}%).")
    else:
        warnings.append("No collaborator splits configured; defaulting to 100% primary rights holder.")

    rtype = (release.release_type or "single").lower()
    fee_cad = 14 if rtype == "single" else (29 if rtype == "ep" else 49)

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "pricing_summary": {
            "release_type": rtype,
            "track_count": len(tracks),
            "optional_distribution_fee_cad": fee_cad,
            "sandbox_packaging_fee_cad": 0,
            "royalty_retention_percent": 100,
            "note": "Sandbox ZIP/DDEX packaging is CAD $0. Optional live partner distribution fee applies only when an authorized aggregator partner is connected.",
        },
    }


def _build_ddex_xml(release: Release, artist_name: str, tracks: list[Track]) -> str:
    track_nodes = []
    for idx, t in enumerate(tracks, start=1):
        track_nodes.append(
            f"    <SoundRecording>\n"
            f"      <SequenceNumber>{idx}</SequenceNumber>\n"
            f"      <ISRC>{escape(t.isrc or 'UNASSIGNED')}</ISRC>\n"
            f"      <Title>{escape(t.title)}</Title>\n"
            f"      <Genre>{escape(t.genre)}</Genre>\n"
            f"      <DurationSeconds>{t.duration_sec}</DurationSeconds>\n"
            f"      <GenerationSource>{escape(t.generation_source)}</GenerationSource>\n"
            f"      <AudioSHA256>{escape(t.audio_sha256)}</AudioSHA256>\n"
            f"    </SoundRecording>"
        )
    tracks_xml = "\n".join(track_nodes)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<NewReleaseMessage xmlns="http://ddex.net/xml/ern/43" ReleaseMode="SANDBOX_PREVIEW">\n'
        "  <MessageHeader>\n"
        f"    <MessageId>MX13-{escape(release.id)}</MessageId>\n"
        "    <Sender>MX13 Music Studios &amp; Distribution</Sender>\n"
        f"    <DistributionMode>{escape(release.distribution_mode)}</DistributionMode>\n"
        f"    <CreatedAt>{datetime.now(timezone.utc).isoformat()}</CreatedAt>\n"
        "  </MessageHeader>\n"
        "  <ReleaseSummary>\n"
        f"    <ReleaseId>{escape(release.id)}</ReleaseId>\n"
        f"    <UPC>{escape(release.upc)}</UPC>\n"
        f"    <Title>{escape(release.title)}</Title>\n"
        f"    <DisplayArtist>{escape(artist_name)}</DisplayArtist>\n"
        f"    <LabelName>{escape(release.label_name)}</LabelName>\n"
        f"    <ReleaseDate>{escape(release.release_date)}</ReleaseDate>\n"
        f"    <CLine>{escape(release.copyright_c)}</CLine>\n"
        f"    <PLine>{escape(release.copyright_p)}</PLine>\n"
        "  </ReleaseSummary>\n"
        "  <ResourceList>\n"
        f"{tracks_xml}\n"
        "  </ResourceList>\n"
        "</NewReleaseMessage>\n"
    )


@router.get("/releases")
def list_releases(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    releases = db.query(Release).filter(Release.tenant_id == user.tenant_id).order_by(Release.created_at.desc()).all()
    results = []
    for rel in releases:
        deliveries = db.query(StoreDelivery).filter(StoreDelivery.release_id == rel.id).all()
        item = rel.to_dict()
        item["store_deliveries"] = [d.to_dict() for d in deliveries]
        results.append(item)
    return {"releases": results}


@router.post("/releases", status_code=status.HTTP_201_CREATED)
def create_release(
    payload: ReleaseCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    release = Release(
        tenant_id=user.tenant_id,
        artist_id=payload.artist_id,
        title=payload.title,
        release_type=payload.release_type,
        upc=payload.upc or _generate_upc(),
        label_name=payload.label_name,
        genre=payload.genre,
        language=payload.language,
        release_date=payload.release_date,
        explicit=payload.explicit,
        copyright_c=payload.copyright_c,
        copyright_p=payload.copyright_p,
        artwork_id=payload.artwork_id,
        cover_art_url=payload.cover_art_url,
        track_ids=payload.track_ids,
        target_dsps=payload.target_dsps,
        territories=payload.territories,
        distribution_mode="sandbox",
        status="draft",
        user_approved=False,
    )
    db.add(release)
    db.flush()
    record_audit(db, action="distribution.release_create", resource_type="release", resource_id=release.id, user=user, request=request)
    db.commit()
    db.refresh(release)
    return {"release": release.to_dict()}


@router.put("/releases/{release_id}")
def update_release(
    release_id: str,
    payload: ReleaseUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    release = db.get(Release, release_id)
    if not release:
        raise HTTPException(status_code=404, detail="Release not found.")
    assert_tenant_access(release.tenant_id, user)
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(release, k, v)
    record_audit(db, action="distribution.release_update", resource_type="release", resource_id=release.id, user=user, request=request)
    db.commit()
    db.refresh(release)
    return {"release": release.to_dict()}


@router.post("/releases/{release_id}/validate")
def validate_release(
    release_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    release = db.get(Release, release_id)
    if not release:
        raise HTTPException(status_code=404, detail="Release not found.")
    assert_tenant_access(release.tenant_id, user)
    report = _run_release_validation(db, release)
    if report["valid"] and release.status == "draft":
        release.status = "validated"
        db.commit()
    return report


@router.post("/releases/{release_id}/submit")
def submit_release(
    release_id: str,
    payload: ReleaseSubmitRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    release = db.get(Release, release_id)
    if not release:
        raise HTTPException(status_code=404, detail="Release not found.")
    assert_tenant_access(release.tenant_id, user)

    if not payload.user_approved:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit user approval required (`user_approved: true`) before submitting or packaging a release.",
        )

    verification_method = verify_sensitive_action_auth(
        user,
        request,
        confirm_password=payload.confirm_password,
        totp_code=payload.totp_code,
        confirmation_token=payload.confirmation_token,
    )

    validation = _run_release_validation(db, release)
    if not validation["valid"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"message": "Release failed pre-submission validation.", "errors": validation["errors"]},
        )

    # Honest execution guarantee: default to sandbox_packaged unless an authorized partner connector exists.
    release.user_approved = True
    release.distribution_mode = "sandbox"
    release.status = "sandbox_packaged"
    release.submitted_at = datetime.now(timezone.utc)

    # Refresh StoreDeliveries honestly as sandbox_staged (NEVER "live")
    db.query(StoreDelivery).filter(StoreDelivery.release_id == release.id).delete()
    deliveries: list[StoreDelivery] = []
    for dsp in release.target_dsps or []:
        sd = StoreDelivery(
            tenant_id=user.tenant_id,
            release_id=release.id,
            dsp_name=dsp,
            distribution_mode="sandbox",
            status="sandbox_staged",
            external_reference=f"SANDBOX-{release.upc}-{dsp[:3].upper()}",
        )
        db.add(sd)
        deliveries.append(sd)

    record_audit(
        db,
        action="distribution.release_submit_sandbox",
        resource_type="release",
        resource_id=release.id,
        user=user,
        details={"distribution_mode": "sandbox", "status": "sandbox_packaged", "dsps": release.target_dsps, "verification_method": verification_method},
        request=request,
    )
    db.commit()
    db.refresh(release)

    rel_dict = release.to_dict()
    rel_dict["store_deliveries"] = [d.to_dict() for d in deliveries]
    notice = (
        "Release validated and packaged in SANDBOX mode (`status: sandbox_packaged`). "
        "It has NOT been pushed live to Spotify, Apple Music, or other DSPs because no authorized "
        "distribution partner credential is configured. Download the complete ZIP release package at "
        f"/api/v1/distribution/releases/{release.id}/package."
    )
    return {"release": rel_dict, "notice": notice}


@router.get("/releases/{release_id}/package")
def download_release_package(
    release_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    release = db.get(Release, release_id)
    if not release:
        raise HTTPException(status_code=404, detail="Release not found.")
    assert_tenant_access(release.tenant_id, user)

    artist = db.get(Artist, release.artist_id) if release.artist_id else None
    artist_name = artist.name if artist else release.label_name

    tracks: list[Track] = []
    creation_records: list[dict[str, Any]] = []
    for tid in release.track_ids or []:
        t = db.get(Track, tid)
        if t and t.tenant_id == release.tenant_id:
            tracks.append(t)
            cr = db.query(CreationRecord).filter(CreationRecord.track_id == t.id).first()
            if cr:
                creation_records.append(cr.to_dict())

    splits = [s.to_dict() for s in db.query(RoyaltySplit).filter(RoyaltySplit.release_id == release.id).all()]

    manifest = {
        "package_format": "MX13_RELEASE_PACKAGE_V1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "distribution_mode": release.distribution_mode,
        "status": release.status,
        "honest_disclosure": "Sandbox release package ready for inspection or manual aggregator upload. Not live on DSPs.",
        "release": release.to_dict(),
        "artist": artist.to_dict() if artist else {"name": artist_name},
        "tracks": [t.to_dict() for t in tracks],
        "royalty_splits": splits,
    }

    ddex_xml = _build_ddex_xml(release, artist_name, tracks)
    readme = (
        f"MX13 Music Studios & Distribution — Release Package\n"
        f"===================================================\n"
        f"Title: {release.title}\n"
        f"Artist: {artist_name}\n"
        f"UPC: {release.upc}\n"
        f"Status: {release.status} (Mode: {release.distribution_mode})\n"
        f"Target DSPs: {', '.join(release.target_dsps or [])}\n\n"
        f"DISCLOSURE:\n"
        f"This package was generated locally by MX13 in sandbox mode. No tracks have been\n"
        f"delivered live to external streaming platforms unless an authorized partner API\n"
        f"connector is configured and approved.\n"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, indent=2))
        zf.writestr("ddex_ern_preview.xml", ddex_xml)
        zf.writestr("README_DISTRIBUTION.txt", readme)
        zf.writestr("rights/royalty_splits.json", json.dumps(splits, indent=2))
        zf.writestr("rights/creation_records.json", json.dumps(creation_records, indent=2))
        zf.writestr(
            "artwork/cover_info.json",
            json.dumps(
                {
                    "artwork_id": release.artwork_id,
                    "cover_art_url": release.cover_art_url,
                    "required_spec": "3000x3000 RGB PNG/JPG",
                },
                indent=2,
            ),
        )
        for idx, t in enumerate(tracks, start=1):
            wav_path = Path(t.audio_file_path) if t.audio_file_path else None
            if wav_path and wav_path.exists():
                slug = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in t.title)[:48]
                zf.write(wav_path, arcname=f"tracks/{idx:02d}_{slug}.wav")

    safe_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in release.title)[:48] or "mx13_release"
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}_release_package.zip"'},
    )


@router.get("/catalogue")
def get_catalogue(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tracks = db.query(Track).filter(Track.tenant_id == user.tenant_id).order_by(Track.created_at.desc()).all()
    releases = db.query(Release).filter(Release.tenant_id == user.tenant_id).all()
    artists = {a.id: a.name for a in db.query(Artist).filter(Artist.tenant_id == user.tenant_id).all()}

    release_by_track: dict[str, Release] = {}
    for rel in releases:
        for tid in rel.track_ids or []:
            release_by_track[tid] = rel

    isrc_counts = Counter(t.isrc for t in tracks if t.isrc)
    title_artist_counts = Counter((t.title.strip().lower(), t.artist_id or "") for t in tracks)

    items: list[dict[str, Any]] = []
    duplicates: list[dict[str, Any]] = []

    for t in tracks:
        rel = release_by_track.get(t.id)
        is_dup_isrc = bool(t.isrc and isrc_counts[t.isrc] > 1)
        is_dup_title = title_artist_counts[(t.title.strip().lower(), t.artist_id or "")] > 1
        entry = {
            "track_id": t.id,
            "title": t.title,
            "artist_id": t.artist_id,
            "artist_name": artists.get(t.artist_id or "", "MX13 Studio Artist"),
            "genre": t.genre,
            "bpm": t.bpm,
            "musical_key": t.musical_key,
            "isrc": t.isrc,
            "upc": rel.upc if rel else None,
            "release_id": rel.id if rel else None,
            "release_status": rel.status if rel else "unassigned",
            "generation_source": t.generation_source,
            "version_number": t.version_number,
            "duplicate_warning": is_dup_isrc or is_dup_title,
        }
        items.append(entry)
        if is_dup_isrc or is_dup_title:
            duplicates.append(
                {
                    "track_id": t.id,
                    "title": t.title,
                    "isrc": t.isrc,
                    "reason": "Duplicate ISRC" if is_dup_isrc else "Duplicate Title & Artist",
                }
            )

    return {
        "items": items,
        "duplicates": duplicates,
        "totals": {
            "tracks": len(tracks),
            "releases": len(releases),
            "assigned_isrcs": sum(1 for t in tracks if t.isrc),
            "duplicate_flags": len(duplicates),
        },
    }
