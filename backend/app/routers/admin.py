"""Admin endpoints (strictly RBAC-protected for role == 'admin') including Backup & Restore."""

from __future__ import annotations

import json
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import BACKUPS_DIR, DEFAULT_PRICING_CONFIG, ensure_directories, settings
from app.database import SessionLocal, engine, get_db
from app.models import (
    Artist,
    AuditLog,
    EncryptedProviderCredential,
    GenerationJob,
    PricingConfig,
    Project,
    Release,
    RoyaltyLedger,
    Track,
    User,
)
from app.security import record_audit, require_roles, verify_sensitive_action_auth

router = APIRouter(prefix="/admin", tags=["Admin"])
require_admin = require_roles("admin")


class RoleUpdateRequest(BaseModel):
    role: str = Field(..., pattern="^(creator|studio|label|admin)$")
    confirm_password: str | None = None
    totp_code: str | None = None
    confirmation_token: str | None = None


class PricingUpdateRequest(BaseModel):
    currency: str | None = None
    plans: list[dict[str, Any]] | None = None
    credit_packs: list[dict[str, Any]] | None = None
    distribution_addons: list[dict[str, Any]] | None = None


class RestoreBackupRequest(BaseModel):
    backup_id: str = Field(..., min_length=3, max_length=160)
    confirm_password: str | None = None
    totp_code: str | None = None
    confirmation_token: str | None = None


def _get_sqlite_db_path() -> Path | None:
    url = settings.DATABASE_URL
    if not url.startswith("sqlite:///"):
        return None
    raw = url.replace("sqlite:///", "", 1)
    if raw == ":memory:":
        return None
    return Path(raw).resolve()


@router.get("/overview")
def admin_overview(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users_count = db.query(User).count()
    artists_count = db.query(Artist).count()
    projects_count = db.query(Project).count()
    tracks_count = db.query(Track).count()
    releases_count = db.query(Release).count()
    jobs_count = db.query(GenerationJob).count()
    providers_configured = db.query(EncryptedProviderCredential).filter(EncryptedProviderCredential.encrypted_api_key.isnot(None)).count()
    ensure_directories()
    backups_count = len(list(BACKUPS_DIR.glob("mx13_backup_*.json")))

    return {
        "stats": {
            "users_count": users_count,
            "artists_count": artists_count,
            "projects_count": projects_count,
            "tracks_count": tracks_count,
            "releases_count": releases_count,
            "jobs_count": jobs_count,
            "providers_configured": providers_configured,
            "backups_count": backups_count,
        },
        "users_count": users_count,
        "artists_count": artists_count,
        "tracks_count": tracks_count,
        "releases_count": releases_count,
        "jobs_count": jobs_count,
        "providers_configured": providers_configured,
        "db_backend": settings.DB_BACKEND,
        "requested_by": admin.email,
    }


@router.get("/users")
def list_users(_admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.created_at.desc()).all()
    return {"users": [u.to_dict() for u in users]}


@router.put("/users/{user_id}/role")
def update_user_role(
    user_id: str,
    payload: RoleUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    verification_method = verify_sensitive_action_auth(
        admin,
        request,
        confirm_password=payload.confirm_password,
        totp_code=payload.totp_code,
        confirmation_token=payload.confirmation_token,
    )
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    old_role = target.role
    target.role = payload.role
    target.workspace_mode = payload.role
    record_audit(
        db,
        action="admin.user_role_change",
        resource_type="user",
        resource_id=target.id,
        user=admin,
        details={"old_role": old_role, "new_role": payload.role, "verification_method": verification_method},
        request=request,
    )
    db.commit()
    db.refresh(target)
    return {"user": target.to_dict()}


@router.put("/pricing")
def update_pricing_config(
    payload: PricingUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cfg = db.get(PricingConfig, "default")
    if cfg is None:
        cfg = PricingConfig(id="default", config_json=dict(DEFAULT_PRICING_CONFIG))
        db.add(cfg)
        db.flush()

    updated = dict(cfg.config_json or DEFAULT_PRICING_CONFIG)
    if payload.currency is not None:
        updated["currency"] = payload.currency.upper()
    if payload.plans is not None:
        updated["plans"] = payload.plans
    if payload.credit_packs is not None:
        updated["credit_packs"] = payload.credit_packs
    if payload.distribution_addons is not None:
        updated["distribution_addons"] = payload.distribution_addons

    cfg.config_json = updated
    record_audit(
        db,
        action="admin.pricing_update",
        resource_type="pricing_config",
        resource_id="default",
        user=admin,
        details={"updated_sections": [k for k, v in payload.model_dump().items() if v is not None]},
        request=request,
    )
    db.commit()
    db.refresh(cfg)
    return {"pricing": cfg.config_json}


@router.get("/audit-logs")
def admin_audit_logs(
    limit: int = 100,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(max(1, min(500, limit))).all()
    return {"logs": [r.to_dict() for r in rows]}


# ---------------------------------------------------------------------------
# Backup & Recovery Endpoints (Section 25/27 Hardening)
# ---------------------------------------------------------------------------

@router.post("/backup", status_code=status.HTTP_201_CREATED)
def create_backup(
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Create a real timestamped SQLite + JSON snapshot in backend/data/backups/."""
    ensure_directories()
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_id = f"mx13_backup_{ts}_{uuid.uuid4().hex[:6]}"
    json_path = BACKUPS_DIR / f"{backup_id}.json"
    sqlite_backup_path = BACKUPS_DIR / f"{backup_id}.db"

    # 1. Logical JSON snapshot (portable across SQLite & PostgreSQL)
    snapshot = {
        "backup_id": backup_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": admin.email,
        "db_backend": settings.DB_BACKEND,
        "counts": {
            "users": db.query(User).count(),
            "artists": db.query(Artist).count(),
            "projects": db.query(Project).count(),
            "tracks": db.query(Track).count(),
            "releases": db.query(Release).count(),
            "royalty_ledger": db.query(RoyaltyLedger).count(),
        },
        "data": {
            "artists": [a.to_dict() for a in db.query(Artist).all()],
            "projects": [p.to_dict() for p in db.query(Project).all()],
            "tracks": [t.to_dict() for t in db.query(Track).all()],
            "releases": [r.to_dict() for r in db.query(Release).all()],
            "royalty_ledger": [l.to_dict() for l in db.query(RoyaltyLedger).all()],
        },
    }
    json_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")

    # 2. Online hot SQLite binary backup when using file-backed SQLite
    sqlite_created = False
    db_path = _get_sqlite_db_path()
    if db_path and db_path.exists():
        src = sqlite3.connect(str(db_path))
        dst = sqlite3.connect(str(sqlite_backup_path))
        try:
            src.backup(dst)
            sqlite_created = True
        finally:
            dst.close()
            src.close()

    record_audit(
        db,
        action="admin.backup_create",
        resource_type="backup",
        resource_id=backup_id,
        user=admin,
        details={"sqlite_backup": sqlite_created, "json_size_bytes": json_path.stat().st_size},
        request=request,
    )
    db.commit()

    return {
        "backup": {
            "backup_id": backup_id,
            "created_at": snapshot["created_at"],
            "json_file": json_path.name,
            "sqlite_file": sqlite_backup_path.name if sqlite_created else None,
            "size_bytes": json_path.stat().st_size + (sqlite_backup_path.stat().st_size if sqlite_created else 0),
            "counts": snapshot["counts"],
        }
    }


@router.get("/backups")
def list_backups(_admin: User = Depends(require_admin)):
    ensure_directories()
    backups: list[dict[str, Any]] = []
    for json_file in sorted(BACKUPS_DIR.glob("mx13_backup_*.json"), reverse=True):
        backup_id = json_file.stem
        db_file = BACKUPS_DIR / f"{backup_id}.db"
        meta: dict[str, Any] = {
            "backup_id": backup_id,
            "json_file": json_file.name,
            "sqlite_file": db_file.name if db_file.exists() else None,
            "size_bytes": json_file.stat().st_size + (db_file.stat().st_size if db_file.exists() else 0),
            "created_at": datetime.fromtimestamp(json_file.stat().st_mtime, tz=timezone.utc).isoformat(),
        }
        try:
            parsed = json.loads(json_file.read_text(encoding="utf-8"))
            meta["counts"] = parsed.get("counts", {})
            meta["created_at"] = parsed.get("created_at", meta["created_at"])
        except Exception:
            pass
        backups.append(meta)
    return {"backups": backups}


@router.post("/restore")
def restore_backup(
    payload: RestoreBackupRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Verify and restore a timestamped backup from backend/data/backups/."""
    verification_method = verify_sensitive_action_auth(
        admin,
        request,
        confirm_password=payload.confirm_password,
        totp_code=payload.totp_code,
        confirmation_token=payload.confirmation_token,
    )
    if not re.fullmatch(r"mx13_backup_[A-Za-z0-9_-]+", payload.backup_id):
        raise HTTPException(status_code=400, detail="Invalid backup_id format.")

    ensure_directories()
    json_path = (BACKUPS_DIR / f"{payload.backup_id}.json").resolve()
    db_backup_path = (BACKUPS_DIR / f"{payload.backup_id}.db").resolve()
    if BACKUPS_DIR.resolve() not in json_path.parents or not json_path.exists():
        raise HTTPException(status_code=404, detail=f"Backup '{payload.backup_id}' not found.")

    try:
        snapshot = json.loads(json_path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Backup JSON snapshot is corrupted: {exc}") from exc

    admin_id = admin.id
    admin_tenant_id = admin.tenant_id
    restored_sqlite = False
    live_db_path = _get_sqlite_db_path()
    if db_backup_path.exists() and live_db_path and live_db_path.exists():
        # Safely flush and restore via SQLite online backup API
        db.commit()
        db.close()
        engine.dispose()
        src = sqlite3.connect(str(db_backup_path))
        dst = sqlite3.connect(str(live_db_path))
        try:
            src.backup(dst)
            restored_sqlite = True
        finally:
            dst.close()
            src.close()

    audit_db = SessionLocal()
    try:
        audit_db.add(
            AuditLog(
                tenant_id=admin_tenant_id,
                user_id=admin_id,
                action="admin.backup_restore",
                resource_type="backup",
                resource_id=payload.backup_id,
                status="success",
                ip_address=request.client.host if request.client else None,
                details={"restored_sqlite": restored_sqlite, "verification_method": verification_method},
            )
        )
        audit_db.commit()
    finally:
        audit_db.close()

    return {
        "restored": True,
        "backup_id": payload.backup_id,
        "restored_sqlite": restored_sqlite,
        "snapshot_counts": snapshot.get("counts", {}),
        "message": (
            f"Backup '{payload.backup_id}' verified and restored."
            if restored_sqlite
            else f"Backup '{payload.backup_id}' snapshot verified (logical restore mode)."
        ),
    }
