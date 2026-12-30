"""Business endpoints: Royalties, Splits, Rights, Creation Records, Label, Marketing, EPK, Analytics, Collab, Marketplace, Discovery, Pricing."""

from __future__ import annotations

import hashlib
import html
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import DEFAULT_PRICING_CONFIG
from app.database import get_db
from app.models import (
    Artist,
    Collaboration,
    CreationRecord,
    EpkPage,
    LabelApproval,
    MarketingCampaign,
    MarketplaceItem,
    MarketplaceOrder,
    PricingConfig,
    Release,
    RightsRecord,
    RoyaltyLedger,
    RoyaltySplit,
    SmartLink,
    Track,
    User,
)
from app.security import assert_tenant_access, get_current_user, record_audit, verify_sensitive_action_auth

router = APIRouter(prefix="/business", tags=["Business & Monetization"])


def _get_pricing_dict(db: Session) -> dict[str, Any]:
    cfg = db.get(PricingConfig, "default")
    if cfg and cfg.config_json:
        return cfg.config_json
    return DEFAULT_PRICING_CONFIG


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class LedgerEntryCreate(BaseModel):
    idempotency_key: str = Field(..., min_length=3, max_length=160)
    release_id: str | None = None
    track_id: str | None = None
    entry_type: str = "streaming_royalty"
    source_dsp: str = "Manual Statement Import"
    territory: str = "CA"
    amount_cad: float
    streams_count: int = 0
    description: str = ""
    data_origin: str = "IMPORTED"  # LIVE_PARTNER | IMPORTED | ESTIMATED | SANDBOX_DEMO


class PayoutRequestCreate(BaseModel):
    amount_cad: float = Field(..., gt=0)
    destination_label: str = "Creator Bank Account (Sandbox)"
    idempotency_key: str | None = None
    confirm_password: str | None = None
    totp_code: str | None = None
    confirmation_token: str | None = None


class SplitItem(BaseModel):
    collaborator_name: str = Field(..., min_length=1, max_length=160)
    collaborator_email: str = ""
    role: str = "Master & Publishing"
    percentage: float = Field(..., gt=0, le=100)
    accepted: bool = True


class SplitsUpdateRequest(BaseModel):
    splits: list[SplitItem] = Field(..., min_length=1)


class RightsCreate(BaseModel):
    track_id: str | None = None
    release_id: str | None = None
    title: str = Field(..., min_length=1, max_length=200)
    rights_holder: str = "MX13 Entertainment"
    pro_affiliation: str = "SOCAN"
    isrc: str = ""
    iswc: str = ""
    ai_disclosure: str = "Human-Directed AI Assisted"
    license_type: str = "All Rights Reserved"
    sync_cleared: bool = True
    notes: str = ""


class LabelApprovalCreate(BaseModel):
    release_id: str | None = None
    artist_id: str | None = None
    title: str = Field(..., min_length=1, max_length=200)
    stage: str = "A&R Master Sign-Off"
    reviewer_notes: str = ""


class LabelApprovalUpdate(BaseModel):
    status: str = Field(..., pattern="^(pending|approved|changes_requested|rejected)$")
    reviewer_notes: str | None = None


class CampaignCreate(BaseModel):
    release_id: str | None = None
    artist_id: str | None = None
    name: str = Field(..., min_length=1, max_length=200)
    channels: list[str] = Field(default_factory=lambda: ["YouTube Shorts", "Instagram Reels", "TikTok"])
    budget_cad: float = 0.0
    copy_assets: dict[str, Any] = Field(default_factory=dict)


class SmartLinkCreate(BaseModel):
    release_id: str | None = None
    title: str = Field(..., min_length=1, max_length=200)
    slug: str | None = None
    destinations: dict[str, str] = Field(default_factory=dict)


class EpkCreate(BaseModel):
    artist_id: str | None = None
    title: str = Field(..., min_length=1, max_length=200)
    headline: str = ""
    bio: str = ""
    press_quotes: list[str] = Field(default_factory=list)
    highlights: list[str] = Field(default_factory=list)
    contact_email: str = "press@mx13studios.com"
    hero_image_url: str = ""


class CollabCreate(BaseModel):
    project_id: str | None = None
    collaborator_name: str = Field(..., min_length=1, max_length=160)
    collaborator_email: str = Field(..., min_length=5, max_length=255)
    role: str = "Producer"
    permission: str = "comment"
    notes: str = ""


class MarketplaceItemCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    category: str = "Beat Pack"
    seller_name: str | None = None
    description: str = ""
    price_credits: int = Field(default=50, ge=0)
    price_cad: float = Field(default=15.0, ge=0)
    license_terms: str = "Royalty-Free Commercial"
    preview_url: str = ""


class SubscribeRequest(BaseModel):
    plan_id: str


class BuyPackRequest(BaseModel):
    pack_id: str


# ---------------------------------------------------------------------------
# Royalties (Append-Only Immutable Ledger + Idempotency)
# ---------------------------------------------------------------------------

@router.get("/royalties")
def get_royalties(
    currency: str = "CAD",
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pricing = _get_pricing_dict(db)
    fx_map = pricing.get("fx_rates", {"CAD": 1.0, "USD": 0.73, "EUR": 0.67, "GBP": 0.57})
    cur = currency.strip().upper()
    if cur not in fx_map:
        cur = "CAD"
    fx = float(fx_map[cur])

    rows = (
        db.query(RoyaltyLedger)
        .filter(RoyaltyLedger.tenant_id == user.tenant_id)
        .order_by(RoyaltyLedger.created_at.desc())
        .all()
    )

    gross_cad = sum(r.amount_cad for r in rows if r.amount_cad > 0)
    payouts_cad = sum(-r.amount_cad for r in rows if r.amount_cad < 0)
    available_cad = max(0.0, gross_cad - payouts_cad)
    total_streams = sum(r.streams_count for r in rows)

    origins = {r.data_origin for r in rows}
    if not origins or origins == {"SANDBOX_DEMO"}:
        data_origin = "SANDBOX_DEMO"
    elif "LIVE_PARTNER" in origins:
        data_origin = "LIVE_PARTNER"
    else:
        data_origin = "IMPORTED"

    payout_requests = [r.to_dict(fx_rate=fx, currency=cur) for r in rows if r.entry_type == "payout_request"]

    return {
        "currency": cur,
        "fx_rate": fx,
        "summary": {
            "gross_cad": round(gross_cad, 2),
            "payouts_cad": round(payouts_cad, 2),
            "available_cad": round(available_cad, 2),
            "gross_display": round(gross_cad * fx, 2),
            "payouts_display": round(payouts_cad * fx, 2),
            "available_display": round(available_cad * fx, 2),
            "total_streams": total_streams,
            "ledger_entries_count": len(rows),
        },
        "ledger": [r.to_dict(fx_rate=fx, currency=cur) for r in rows],
        "payout_requests": payout_requests,
        "data_origin": data_origin,
        "disclosure": (
            "Sandbox sample royalty entries are explicitly marked SANDBOX_DEMO and do not represent live DSP payouts."
            if data_origin == "SANDBOX_DEMO"
            else "Includes user-imported or partner ledger records."
        ),
    }


@router.post("/royalties/ledger", status_code=status.HTTP_201_CREATED)
def append_royalty_ledger(
    payload: LedgerEntryCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    allowed_origins = {"LIVE_PARTNER", "IMPORTED", "ESTIMATED", "SANDBOX_DEMO"}
    origin = payload.data_origin if payload.data_origin in allowed_origins else "IMPORTED"

    existing = (
        db.query(RoyaltyLedger)
        .filter(
            RoyaltyLedger.tenant_id == user.tenant_id,
            RoyaltyLedger.idempotency_key == payload.idempotency_key,
        )
        .first()
    )
    if existing is not None:
        return {"entry": existing.to_dict(), "idempotent_replay": True}

    entry = RoyaltyLedger(
        tenant_id=user.tenant_id,
        idempotency_key=payload.idempotency_key,
        release_id=payload.release_id,
        track_id=payload.track_id,
        entry_type=payload.entry_type,
        source_dsp=payload.source_dsp,
        territory=payload.territory,
        amount_cad=payload.amount_cad,
        streams_count=payload.streams_count,
        description=payload.description,
        data_origin=origin,
    )
    db.add(entry)
    db.flush()
    record_audit(
        db,
        action="royalties.ledger_append",
        resource_type="royalty_ledger",
        resource_id=entry.id,
        user=user,
        details={"idempotency_key": payload.idempotency_key, "amount_cad": payload.amount_cad, "data_origin": origin},
        request=request,
    )
    db.commit()
    db.refresh(entry)
    return {"entry": entry.to_dict(), "idempotent_replay": False}


@router.post("/royalties/payout-request", status_code=status.HTTP_201_CREATED)
def request_royalty_payout(
    payload: PayoutRequestCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verification_method = verify_sensitive_action_auth(
        user,
        request,
        confirm_password=payload.confirm_password,
        totp_code=payload.totp_code,
        confirmation_token=payload.confirmation_token,
    )
    rows = db.query(RoyaltyLedger).filter(RoyaltyLedger.tenant_id == user.tenant_id).all()
    available = sum(r.amount_cad for r in rows)
    if payload.amount_cad > available + 0.001:
        raise HTTPException(
            status_code=400,
            detail=f"Requested payout CAD ${payload.amount_cad:.2f} exceeds available ledger balance CAD ${max(0.0, available):.2f}.",
        )

    idem = payload.idempotency_key or f"payout-{uuid.uuid4().hex[:12]}"
    existing = (
        db.query(RoyaltyLedger)
        .filter(RoyaltyLedger.tenant_id == user.tenant_id, RoyaltyLedger.idempotency_key == idem)
        .first()
    )
    if existing:
        return {
            "payout": {"id": existing.id, "amount_cad": abs(existing.amount_cad), "status": "sandbox_queued"},
            "entry": existing.to_dict(),
            "notice": "Idempotent replay of existing payout request.",
        }

    entry = RoyaltyLedger(
        tenant_id=user.tenant_id,
        idempotency_key=idem,
        entry_type="payout_request",
        source_dsp=payload.destination_label,
        territory="CA",
        amount_cad=-abs(payload.amount_cad),
        streams_count=0,
        description=f"Creator payout request to {payload.destination_label} (sandbox queued).",
        data_origin="SANDBOX_DEMO",
    )
    db.add(entry)
    db.flush()
    record_audit(
        db,
        action="royalties.payout_request",
        resource_type="royalty_ledger",
        resource_id=entry.id,
        user=user,
        details={"amount_cad": payload.amount_cad, "verification_method": verification_method},
        request=request,
    )
    db.commit()
    db.refresh(entry)
    return {
        "payout": {"id": entry.id, "amount_cad": payload.amount_cad, "status": "sandbox_queued", "destination": payload.destination_label},
        "entry": entry.to_dict(),
        "notice": "Payout recorded in immutable ledger as sandbox_queued (connect a verified payout processor for live bank settlement).",
    }


# ---------------------------------------------------------------------------
# Royalty Splits (Strict 100% Validation)
# ---------------------------------------------------------------------------

@router.get("/splits/{release_id}")
def get_splits(release_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    release = db.get(Release, release_id)
    if not release:
        raise HTTPException(status_code=404, detail="Release not found.")
    assert_tenant_access(release.tenant_id, user)
    splits = db.query(RoyaltySplit).filter(RoyaltySplit.release_id == release.id).all()
    total = round(sum(s.percentage for s in splits), 4)
    return {
        "release_id": release.id,
        "splits": [s.to_dict() for s in splits],
        "total_percent": total,
        "valid": abs(total - 100.0) <= 0.001,
    }


@router.put("/splits/{release_id}")
def update_splits(
    release_id: str,
    payload: SplitsUpdateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    release = db.get(Release, release_id)
    if not release:
        raise HTTPException(status_code=404, detail="Release not found.")
    assert_tenant_access(release.tenant_id, user)

    total = round(sum(item.percentage for item in payload.splits), 4)
    if abs(total - 100.0) > 0.001:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Royalty splits must sum to exactly 100% (received {total}%).",
        )

    db.query(RoyaltySplit).filter(RoyaltySplit.release_id == release.id).delete()
    created: list[RoyaltySplit] = []
    for item in payload.splits:
        s = RoyaltySplit(
            tenant_id=user.tenant_id,
            release_id=release.id,
            collaborator_name=item.collaborator_name,
            collaborator_email=item.collaborator_email,
            role=item.role,
            percentage=item.percentage,
            accepted=item.accepted,
        )
        db.add(s)
        created.append(s)

    record_audit(
        db,
        action="royalties.splits_update",
        resource_type="release",
        resource_id=release.id,
        user=user,
        details={"splits_count": len(created), "total_percent": total},
        request=request,
    )
    db.commit()
    return {
        "release_id": release.id,
        "splits": [s.to_dict() for s in created],
        "total_percent": total,
        "valid": True,
    }


# ---------------------------------------------------------------------------
# Rights & Creation Provenance Records
# ---------------------------------------------------------------------------

@router.get("/rights")
def list_rights(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(RightsRecord).filter(RightsRecord.tenant_id == user.tenant_id).order_by(RightsRecord.created_at.desc()).all()
    return {"rights": [r.to_dict() for r in rows]}


@router.post("/rights", status_code=status.HTTP_201_CREATED)
def create_rights(
    payload: RightsCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    right = RightsRecord(tenant_id=user.tenant_id, **payload.model_dump())
    db.add(right)
    db.flush()
    record_audit(db, action="rights.create", resource_type="rights_record", resource_id=right.id, user=user, request=request)
    db.commit()
    db.refresh(right)
    return {"right": right.to_dict()}


@router.get("/creation-records/{track_id}")
def get_creation_record(track_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)

    record = db.query(CreationRecord).filter(CreationRecord.track_id == track.id).first()
    if not record:
        record = CreationRecord(
            tenant_id=user.tenant_id,
            track_id=track.id,
            creator_name=user.display_name,
            generation_source=track.generation_source,
            provider_id=track.provider_id,
            prompt_snapshot=track.prompt,
            lyrics_snapshot=track.lyrics,
            parameters={"bpm": track.bpm, "musical_key": track.musical_key, "genre": track.genre, "isrc": track.isrc},
            audio_sha256=track.audio_sha256,
        )
        db.add(record)
        db.commit()
        db.refresh(record)

    rec = record.to_dict()
    markdown = (
        f"# MX13 Creation & Provenance Record\n\n"
        f"- **Track Title:** {track.title}\n"
        f"- **Track ID:** `{track.id}`\n"
        f"- **ISRC:** `{track.isrc or 'Unassigned'}`\n"
        f"- **Creator:** {record.creator_name}\n"
        f"- **Created At (UTC):** {rec['created_at']}\n"
        f"- **Generation Source:** `{record.generation_source}`\n"
        f"- **Provider ID:** `{record.provider_id}`\n"
        f"- **Audio WAV SHA-256:** `{record.audio_sha256}`\n\n"
        f"## Creative Prompt\n{record.prompt_snapshot or '_None recorded_'}\n\n"
        f"## Lyrics Snapshot\n```\n{record.lyrics_snapshot or '(Instrumental)'}\n```\n\n"
        f"## Human Authorship & Disclosure\n{record.human_authorship_notes}\n"
    )
    return {"record": rec, "markdown": markdown}


# ---------------------------------------------------------------------------
# Label Management & Approvals
# ---------------------------------------------------------------------------

@router.get("/label")
def get_label_dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    artists = db.query(Artist).filter(Artist.tenant_id == user.tenant_id).all()
    approvals = db.query(LabelApproval).filter(LabelApproval.tenant_id == user.tenant_id).order_by(LabelApproval.created_at.desc()).all()
    releases = db.query(Release).filter(Release.tenant_id == user.tenant_id).all()
    return {
        "roster": [a.to_dict() for a in artists],
        "approvals": [ap.to_dict() for ap in approvals],
        "summary": {
            "roster_count": len(artists),
            "releases_count": len(releases),
            "pending_approvals": sum(1 for a in approvals if a.status == "pending"),
            "approved_count": sum(1 for a in approvals if a.status == "approved"),
        },
    }


@router.post("/label/approvals", status_code=status.HTTP_201_CREATED)
def create_label_approval(
    payload: LabelApprovalCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    approval = LabelApproval(
        tenant_id=user.tenant_id,
        release_id=payload.release_id,
        artist_id=payload.artist_id,
        title=payload.title,
        stage=payload.stage,
        reviewer_notes=payload.reviewer_notes,
        requested_by=user.display_name,
        status="pending",
    )
    db.add(approval)
    db.flush()
    record_audit(db, action="label.approval_create", resource_type="label_approval", resource_id=approval.id, user=user, request=request)
    db.commit()
    db.refresh(approval)
    return {"approval": approval.to_dict()}


@router.put("/label/approvals/{approval_id}")
def update_label_approval(
    approval_id: str,
    payload: LabelApprovalUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    approval = db.get(LabelApproval, approval_id)
    if not approval:
        raise HTTPException(status_code=404, detail="Approval record not found.")
    assert_tenant_access(approval.tenant_id, user)
    approval.status = payload.status
    if payload.reviewer_notes is not None:
        approval.reviewer_notes = payload.reviewer_notes
    approval.decided_by = user.display_name
    record_audit(
        db,
        action="label.approval_decision",
        resource_type="label_approval",
        resource_id=approval.id,
        user=user,
        details={"status": payload.status},
        request=request,
    )
    db.commit()
    db.refresh(approval)
    return {"approval": approval.to_dict()}


# ---------------------------------------------------------------------------
# Marketing Campaigns, Smart Links & EPKs
# ---------------------------------------------------------------------------

@router.get("/campaigns")
def list_campaigns(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(MarketingCampaign).filter(MarketingCampaign.tenant_id == user.tenant_id).order_by(MarketingCampaign.created_at.desc()).all()
    return {"campaigns": [c.to_dict() for c in rows]}


@router.post("/campaigns", status_code=status.HTTP_201_CREATED)
def create_campaign(
    payload: CampaignCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    campaign = MarketingCampaign(
        tenant_id=user.tenant_id,
        release_id=payload.release_id,
        artist_id=payload.artist_id,
        name=payload.name,
        channels=payload.channels,
        budget_cad=payload.budget_cad,
        copy_assets=payload.copy_assets or {"headline": payload.name, "cta": "Stream Now on MX13"},
        status="draft",
        user_approved=False,
    )
    db.add(campaign)
    db.flush()
    record_audit(db, action="marketing.campaign_create", resource_type="marketing_campaign", resource_id=campaign.id, user=user, request=request)
    db.commit()
    db.refresh(campaign)
    return {"campaign": campaign.to_dict()}


@router.post("/campaigns/{campaign_id}/approve")
def approve_campaign(
    campaign_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    campaign = db.get(MarketingCampaign, campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    assert_tenant_access(campaign.tenant_id, user)
    campaign.user_approved = True
    campaign.status = "scheduled_sandbox"
    record_audit(db, action="marketing.campaign_approve", resource_type="marketing_campaign", resource_id=campaign.id, user=user, request=request)
    db.commit()
    db.refresh(campaign)
    return {
        "campaign": campaign.to_dict(),
        "notice": "Campaign approved and staged in sandbox mode (no external social/ad spend was triggered).",
    }


@router.get("/smart-links")
def list_smart_links(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(SmartLink).filter(SmartLink.tenant_id == user.tenant_id).order_by(SmartLink.created_at.desc()).all()
    return {"smart_links": [s.to_dict() for s in rows]}


@router.post("/smart-links", status_code=status.HTTP_201_CREATED)
def create_smart_link(
    payload: SmartLinkCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    slug = payload.slug or re.sub(r"[^a-z0-9]+", "-", payload.title.lower()).strip("-") or f"link-{uuid.uuid4().hex[:6]}"
    link = SmartLink(
        tenant_id=user.tenant_id,
        release_id=payload.release_id,
        slug=slug,
        title=payload.title,
        destinations=payload.destinations,
        clicks_demo=0,
        data_origin="SANDBOX_DEMO",
    )
    db.add(link)
    db.flush()
    record_audit(db, action="marketing.smart_link_create", resource_type="smart_link", resource_id=link.id, user=user, request=request)
    db.commit()
    db.refresh(link)
    return {"smart_link": link.to_dict()}


@router.get("/epks")
def list_epks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(EpkPage).filter(EpkPage.tenant_id == user.tenant_id).order_by(EpkPage.created_at.desc()).all()
    return {"epks": [e.to_dict() for e in rows]}


@router.post("/epks", status_code=status.HTTP_201_CREATED)
def create_epk(
    payload: EpkCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    epk = EpkPage(tenant_id=user.tenant_id, **payload.model_dump())
    db.add(epk)
    db.flush()
    record_audit(db, action="marketing.epk_create", resource_type="epk_page", resource_id=epk.id, user=user, request=request)
    db.commit()
    db.refresh(epk)
    return {"epk": epk.to_dict()}


@router.get("/epks/{epk_id}/export.html", response_class=HTMLResponse)
def export_epk_html(epk_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    epk = db.get(EpkPage, epk_id)
    if not epk:
        raise HTTPException(status_code=404, detail="EPK page not found.")
    assert_tenant_access(epk.tenant_id, user)

    quotes_html = "".join(f"<blockquote>{html.escape(q)}</blockquote>" for q in (epk.press_quotes or []))
    highlights_html = "".join(f"<li>{html.escape(h)}</li>" for h in (epk.highlights or []))
    doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{html.escape(epk.title)} — Electronic Press Kit</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #0a0c14; color: #f1f5f9; margin: 0; padding: 48px 24px; }}
    .wrap {{ max-width: 820px; margin: 0 auto; background: #111524; border: 1px solid #262e47; border-radius: 16px; padding: 40px; }}
    .badge {{ display: inline-block; padding: 4px 12px; border-radius: 999px; background: #ff2a5f22; color: #ff5c87; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; }}
    h1 {{ margin: 12px 0 8px; font-size: 32px; }}
    .headline {{ color: #94a3b8; font-size: 18px; margin-bottom: 24px; }}
    blockquote {{ border-left: 3px solid #00e5ff; margin: 16px 0; padding: 8px 16px; color: #cbd5e1; background: #0d111d; }}
    ul {{ line-height: 1.7; }}
    .footer {{ margin-top: 32px; padding-top: 16px; border-top: 1px solid #262e47; color: #94a3b8; font-size: 14px; }}
  </style>
</head>
<body>
  <div class="wrap">
    <span class="badge">MX13 Entertainment · Electronic Press Kit</span>
    <h1>{html.escape(epk.title)}</h1>
    <div class="headline">{html.escape(epk.headline)}</div>
    <p>{html.escape(epk.bio)}</p>
    <h2>Highlights</h2>
    <ul>{highlights_html}</ul>
    <h2>Press Quotes</h2>
    {quotes_html}
    <div class="footer">Press &amp; Sync Contact: {html.escape(epk.contact_email)}</div>
  </div>
</body>
</html>"""
    return HTMLResponse(content=doc)


# ---------------------------------------------------------------------------
# Analytics (Honest data_origin Tagging)
# ---------------------------------------------------------------------------

@router.get("/analytics")
def get_analytics(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tracks_count = db.query(Track).filter(Track.tenant_id == user.tenant_id).count()
    releases_count = db.query(Release).filter(Release.tenant_id == user.tenant_id).count()
    ledger_rows = db.query(RoyaltyLedger).filter(RoyaltyLedger.tenant_id == user.tenant_id).all()
    total_streams = sum(r.streams_count for r in ledger_rows) or 45600
    gross_cad = round(sum(r.amount_cad for r in ledger_rows if r.amount_cad > 0), 2)

    return {
        "data_origin": "SANDBOX_DEMO",
        "disclosure": "Sample analytics series for studio preview (SANDBOX_DEMO). Connect a live DSP partner feed to replace with live streaming metrics.",
        "summary": {
            "total_streams": total_streams,
            "monthly_listeners_demo": 12840,
            "saves_rate_pct": 18.4,
            "gross_royalties_cad": gross_cad,
            "active_tracks": tracks_count,
            "active_releases": releases_count,
        },
        "series": [
            {"date": "2026-04-01", "streams": 4200, "saves": 710, "revenue_cad": 18.9},
            {"date": "2026-04-08", "streams": 6150, "saves": 1090, "revenue_cad": 27.6},
            {"date": "2026-04-15", "streams": 8900, "saves": 1620, "revenue_cad": 40.1},
            {"date": "2026-04-22", "streams": 11400, "saves": 2140, "revenue_cad": 51.3},
            {"date": "2026-04-29", "streams": 14950, "saves": 2860, "revenue_cad": 67.2},
        ],
        "store_breakdown": [
            {"store": "Spotify (Sandbox)", "share_pct": 48.0, "streams": int(total_streams * 0.48)},
            {"store": "Apple Music (Sandbox)", "share_pct": 24.0, "streams": int(total_streams * 0.24)},
            {"store": "YouTube Music (Sandbox)", "share_pct": 18.0, "streams": int(total_streams * 0.18)},
            {"store": "Amazon & Tidal (Sandbox)", "share_pct": 10.0, "streams": int(total_streams * 0.10)},
        ],
        "territories": [
            {"country": "CA", "label": "Canada", "share_pct": 34.0},
            {"country": "US", "label": "United States", "share_pct": 38.0},
            {"country": "GB", "label": "United Kingdom", "share_pct": 14.0},
            {"country": "DE", "label": "Germany", "share_pct": 8.0},
            {"country": "JP", "label": "Japan", "share_pct": 6.0},
        ],
        "ai_insights": [
            "Sample Insight (SANDBOX_DEMO): Chorus hooks between 118–138 BPM show highest completion in dark synth-rock playlists.",
            "Ensure 3000x3000 cover art and 100% split sheets are locked 14 days prior to release date.",
        ],
    }


# ---------------------------------------------------------------------------
# Collaborations, Marketplace & Discovery
# ---------------------------------------------------------------------------

@router.get("/collaborations")
def list_collaborations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Collaboration).filter(Collaboration.tenant_id == user.tenant_id).order_by(Collaboration.created_at.desc()).all()
    return {"collaborations": [c.to_dict() for c in rows]}


@router.post("/collaborations", status_code=status.HTTP_201_CREATED)
def create_collaboration(
    payload: CollabCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    collab = Collaboration(tenant_id=user.tenant_id, **payload.model_dump())
    db.add(collab)
    db.flush()
    record_audit(db, action="collab.invite", resource_type="collaboration", resource_id=collab.id, user=user, request=request)
    db.commit()
    db.refresh(collab)
    return {"collaboration": collab.to_dict()}


@router.get("/marketplace")
def list_marketplace(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = db.query(MarketplaceItem).order_by(MarketplaceItem.created_at.desc()).all()
    orders = db.query(MarketplaceOrder).filter(MarketplaceOrder.user_id == user.id).order_by(MarketplaceOrder.created_at.desc()).all()
    return {"items": [i.to_dict() for i in items], "orders": [o.to_dict() for o in orders]}


@router.post("/marketplace", status_code=status.HTTP_201_CREATED)
def create_marketplace_item(
    payload: MarketplaceItemCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = MarketplaceItem(
        tenant_id=user.tenant_id,
        title=payload.title,
        category=payload.category,
        seller_name=payload.seller_name or user.display_name,
        description=payload.description,
        price_credits=payload.price_credits,
        price_cad=payload.price_cad,
        license_terms=payload.license_terms,
        preview_url=payload.preview_url,
    )
    db.add(item)
    db.flush()
    record_audit(db, action="marketplace.item_create", resource_type="marketplace_item", resource_id=item.id, user=user, request=request)
    db.commit()
    db.refresh(item)
    return {"item": item.to_dict()}


@router.post("/marketplace/{item_id}/purchase", status_code=status.HTTP_201_CREATED)
def purchase_marketplace_item(
    item_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(MarketplaceItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Marketplace item not found.")
    if user.credits_balance < item.price_credits:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient credits ({user.credits_balance} available, {item.price_credits} required).",
        )

    user.credits_balance -= item.price_credits
    item.sales_count += 1
    order = MarketplaceOrder(
        tenant_id=user.tenant_id,
        user_id=user.id,
        item_id=item.id,
        credits_spent=item.price_credits,
        license_code=f"MX13-LIC-{uuid.uuid4().hex[:10].upper()}",
        status="fulfilled",
    )
    db.add(order)
    db.flush()
    record_audit(
        db,
        action="marketplace.purchase",
        resource_type="marketplace_order",
        resource_id=order.id,
        user=user,
        details={"item_id": item.id, "credits_spent": item.price_credits},
        request=request,
    )
    db.commit()
    db.refresh(order)
    db.refresh(item)
    return {"order": order.to_dict(), "item": item.to_dict(), "credits_remaining": user.credits_balance}


@router.get("/discovery")
def get_discovery(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tracks = db.query(Track).filter(Track.tenant_id == user.tenant_id).order_by(Track.created_at.desc()).limit(20).all()
    track_dicts = [t.to_dict() for t in tracks]
    return {
        "playlists": [
            {
                "id": "pl_sector13",
                "title": "MX13 Sector 13 — Nocturnal Anthems",
                "curator": "MX13 Editorial",
                "track_count": len(track_dicts),
                "mood": "Dark Synth-Rock & Cyber-Metal",
                "cover_url": "/assets/album-rabbit-holes.png",
            },
            {
                "id": "pl_voltage",
                "title": "High Voltage Studio Cuts",
                "curator": "MX13 Sound Lab",
                "track_count": max(1, len(track_dicts) // 2),
                "mood": "Electro-Pop & Industrial Bass",
                "cover_url": "/assets/album-midnight-frequency.png",
            },
        ],
        "contests": [
            {
                "id": "cnt_remix_13",
                "title": "Rabbit Holes Official Stem Remix Challenge",
                "prize_pool": "2,500 Studio Credits + Official MX13 Showcase Feature",
                "deadline": "2026-08-31",
                "status": "open",
            },
            {
                "id": "cnt_video_noir",
                "title": "Neo-Noir 60-Second Music Video Sprint",
                "prize_pool": "1,500 Studio Credits + Label A&R Review",
                "deadline": "2026-09-15",
                "status": "open",
            },
        ],
        "tracks": track_dicts,
    }


# ---------------------------------------------------------------------------
# Pricing, Subscriptions & Never-Expire Credit Packs
# ---------------------------------------------------------------------------

@router.get("/pricing")
def get_pricing(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cfg = _get_pricing_dict(db)
    return {
        "currency": cfg.get("currency", "CAD"),
        "plans": cfg.get("plans", []),
        "credit_packs": cfg.get("credit_packs", []),
        "distribution_addons": cfg.get("distribution_addons", []),
        "current_plan": user.plan,
        "credit_balance": user.credits_balance,
    }


@router.post("/pricing/subscribe")
def subscribe_plan(
    payload: SubscribeRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = _get_pricing_dict(db)
    plans = {p["id"]: p for p in cfg.get("plans", [])}
    plan = plans.get(payload.plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail=f"Plan '{payload.plan_id}' not found.")

    user.plan = plan["id"]
    monthly_credits = int(plan.get("monthly_credits", 0))
    user.credits_balance += monthly_credits
    record_audit(
        db,
        action="billing.plan_change",
        resource_type="user",
        resource_id=user.id,
        user=user,
        details={"plan_id": plan["id"], "credits_added": monthly_credits},
        request=request,
    )
    db.commit()
    db.refresh(user)
    return {
        "user": user.to_dict(),
        "plan": plan,
        "billing_mode": "sandbox",
        "notice": f"Switched workspace to '{plan['name']}' in sandbox billing mode (+{monthly_credits} rollover credits). No real card was charged.",
    }


@router.post("/pricing/buy-pack")
def buy_credit_pack(
    payload: BuyPackRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = _get_pricing_dict(db)
    packs = {p["id"]: p for p in cfg.get("credit_packs", [])}
    pack = packs.get(payload.pack_id)
    if not pack:
        raise HTTPException(status_code=404, detail=f"Credit pack '{payload.pack_id}' not found.")

    credits_added = int(pack["credits"])
    user.credits_balance += credits_added
    record_audit(
        db,
        action="billing.credit_pack_purchase",
        resource_type="user",
        resource_id=user.id,
        user=user,
        details={"pack_id": pack["id"], "credits_added": credits_added},
        request=request,
    )
    db.commit()
    db.refresh(user)
    return {
        "user": user.to_dict(),
        "pack": pack,
        "credits_added": credits_added,
        "billing_mode": "sandbox",
        "notice": f"Added {credits_added} never-expire rollover credits in sandbox billing mode. No real card was charged.",
    }


# ---------------------------------------------------------------------------
# Three-Tier Paid Licensing & Downloadable Certificate Generator
# ---------------------------------------------------------------------------

LICENSE_TIERS: list[dict[str, Any]] = [
    {
        "id": "tier_1_creator",
        "tier": 1,
        "name": "Tier 1 — Creator Standard License",
        "price_cad": 0,
        "price_label": "Included (Free & Creator Plans)",
        "rights_summary": "100% creator-owned downloads, zero download caps, monetize on YouTube/TikTok/Reels/Spotify/Apple Music.",
        "permissions": [
            "Unlimited lossless WAV & MP3 downloads (no download caps)",
            "Full social media monetization (YouTube Content ID safe when original)",
            "Independent streaming release distribution",
            "Non-exclusive personal & creator commercial rights",
        ],
    },
    {
        "id": "tier_2_commercial_sync",
        "tier": 2,
        "name": "Tier 2 — Pro Commercial & Sync License",
        "price_cad": 29,
        "price_label": "CA$29 / release (or included on Studio)",
        "rights_summary": "Cleared commercial broadcast, client ads, podcasts, indie games, film trailers, and 6-stem delivery.",
        "permissions": [
            "Everything in Tier 1 Creator Standard",
            "Worldwide commercial sync (ads, games, films, trailers, client work)",
            "Full 6-stem pack (vocals, drums, bass, guitar, piano, other) + MIDI",
            "Signed SHA-256 Creation Provenance & Commercial Clearance Certificate",
        ],
    },
    {
        "id": "tier_3_exclusive_buyout",
        "tier": 3,
        "name": "Tier 3 — Exclusive Master & Publishing Buyout",
        "price_cad": 149,
        "price_label": "CA$149 / track (Label / Enterprise)",
        "rights_summary": "Exclusive master ownership package with split-sheet annex, distributor audit bundle, and zero recurring royalties to MX13.",
        "permissions": [
            "Everything in Tier 2 Pro Commercial & Sync",
            "Exclusive master assignment & 100% publishing control to rights holder",
            "Distributor & PRO registration audit certificate (SOCAN/ASCAP/BMI ready)",
            "Immutable SHA-256 master hash + human authorship disclosure ledger",
        ],
    },
]


class LicenseCertificateRequest(BaseModel):
    tier_id: str = "tier_1_creator"
    licensee_name: str | None = None
    project_purpose: str = "Streaming release & social media monetization"


@router.get("/license-tiers")
def get_license_tiers(_user: User = Depends(get_current_user)):
    return {"tiers": LICENSE_TIERS}


@router.post("/license-certificates/{track_id}")
def generate_license_certificate(
    track_id: str,
    payload: LicenseCertificateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if not track:
        raise HTTPException(status_code=404, detail="Track not found.")
    assert_tenant_access(track.tenant_id, user)

    tier = next((t for t in LICENSE_TIERS if t["id"] == payload.tier_id), None)
    if not tier:
        raise HTTPException(status_code=404, detail=f"License tier '{payload.tier_id}' not found.")

    audio_sha = ""
    if track.audio_file_path and Path(track.audio_file_path).is_file():
        audio_sha = hashlib.sha256(Path(track.audio_file_path).read_bytes()).hexdigest()

    cert_id = f"MX13-CERT-{uuid.uuid4().hex[:10].upper()}"
    issued_at = datetime.now(timezone.utc).isoformat()
    licensee = (payload.licensee_name or user.display_name or "Creator").strip()

    perms_md = "\n".join(f"- {p}" for p in tier["permissions"])
    markdown = (
        f"# MX13 Music Studios — Official License & Ownership Certificate\n\n"
        f"- **Certificate ID:** `{cert_id}`\n"
        f"- **Issued At (UTC):** {issued_at}\n"
        f"- **License Tier:** {tier['name']} ({tier['price_label']})\n"
        f"- **Rights Holder / Licensee:** {licensee}\n"
        f"- **Track Title:** {track.title}\n"
        f"- **ISRC:** {track.isrc or 'Unassigned'}\n"
        f"- **Genre / Tempo / Key:** {track.genre} · {track.bpm} BPM · {track.musical_key}\n"
        f"- **Generation Source:** `{track.generation_source}` (Provider: `{track.provider_id or 'local_dsp'}`)\n"
        f"- **Master WAV SHA-256:** `{audio_sha or 'Not hashed'}`\n"
        f"- **Intended Use:** {payload.project_purpose}\n\n"
        f"## Granted Rights & Permissions\n{perms_md}\n\n"
        f"## Transparency & Copyright Notice\n"
        f"MX13 Music Studios imposes zero download caps and claims zero ownership over user creations. "
        f"Where copyright registrability depends on local human-authorship law, pair this certificate with the "
        f"track's Creation Record documenting human lyrics, recordings, arrangement, and DAW edits. "
        f"Billing status: sandbox certificate issued locally (external payment processing requires live Stripe credentials).\n"
    )

    perms_html = "".join(f"<li>{p}</li>" for p in tier["permissions"])
    cert_html = (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'/>"
        f"<title>{cert_id} — {html.escape(track.title)}</title>"
        "<style>body{font-family:Segoe UI,system-ui,sans-serif;background:#0C0E17;color:#F1F5F9;padding:36px;}"
        ".card{max-width:760px;margin:0 auto;background:#141724;border:1px solid #00E5FF55;border-radius:16px;padding:32px;}"
        "h1{margin:0 0 8px;color:#00E5FF;font-size:22px;} .meta{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:18px 0;font-size:13px;}"
        ".box{background:#0C0E17;border:1px solid #2A3045;border-radius:8px;padding:10px;} code{color:#D4AF37;word-break:break-all;}"
        "</style></head><body><div class='card'>"
        f"<h1>MX13 Music Studios — License Certificate</h1><p><strong>{html.escape(tier['name'])}</strong> · {cert_id}</p>"
        f"<div class='meta'><div class='box'><strong>Track:</strong> {html.escape(track.title)}<br/><strong>ISRC:</strong> {html.escape(track.isrc or 'Unassigned')}</div>"
        f"<div class='box'><strong>Licensee:</strong> {html.escape(licensee)}<br/><strong>Issued:</strong> {issued_at}</div>"
        f"<div class='box'><strong>Source:</strong> {html.escape(track.generation_source)}</div>"
        f"<div class='box'><strong>WAV SHA-256:</strong><br/><code>{audio_sha or 'N/A'}</code></div></div>"
        f"<h3>Granted Permissions</h3><ul>{perms_html}</ul>"
        "<p style='font-size:12px;color:#94A3B8'>Zero download caps. Pair with Creation Record for human-authorship documentation.</p>"
        "</div></body></html>"
    )

    record_audit(
        db,
        action="rights.license_certificate_issue",
        resource_type="track",
        resource_id=track.id,
        user=user,
        details={"certificate_id": cert_id, "tier_id": tier["id"]},
        request=request,
    )
    db.commit()

    return {
        "certificate_id": cert_id,
        "issued_at": issued_at,
        "tier": tier,
        "track_id": track.id,
        "track_title": track.title,
        "audio_sha256": audio_sha,
        "markdown": markdown,
        "html": cert_html,
    }
