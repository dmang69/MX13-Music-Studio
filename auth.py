"""Auth, MFA, workspace role switching, and user audit log endpoints."""

from __future__ import annotations

import re
import uuid

from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Artist, AuditLog, Project, Release, RightsRecord, RoyaltyLedger, Tenant, Track, User
from app.security import (
    create_access_token,
    decrypt_secret,
    encrypt_secret,
    generate_mfa_secret,
    get_current_user,
    get_otpauth_uri,
    hash_password,
    record_audit,
    verify_password,
    verify_totp_code,
)

router = APIRouter(prefix="/auth", tags=["Auth & Security"])

ALLOWED_PUBLIC_ROLES = {"creator", "studio", "label"}
ALLOWED_WORKSPACE_MODES = {"creator", "studio", "label", "admin"}


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    display_name: str = Field(..., min_length=1, max_length=160)
    role: str = Field(default="creator")


class LoginRequest(BaseModel):
    email: str
    password: str
    totp_code: str | None = None


class WorkspaceRoleRequest(BaseModel):
    workspace_mode: str


class MfaEnableRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=12)


class PrivacyUpdateRequest(BaseModel):
    ai_training_opt_out: bool | None = None
    telemetry_opt_in: bool | None = None
    public_profile: bool | None = None
    marketing_emails: bool | None = None
    data_retention_days: int | None = Field(default=None, ge=30, le=3650)


class AccountDeleteRequest(BaseModel):
    password: str = Field(..., min_length=1)
    confirmation_text: str | None = None


def _slugify(value: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "workspace"
    return f"{base}-{uuid.uuid4().hex[:6]}"


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    requested_role = (payload.role or "creator").strip().lower()
    # Prevent self-escalation to admin on public registration
    assigned_role = requested_role if requested_role in ALLOWED_PUBLIC_ROLES else "creator"

    tenant = Tenant(
        name=f"{payload.display_name.strip()} Studios",
        slug=_slugify(payload.display_name),
        plan="free",
        processing_mode="hybrid",
    )
    db.add(tenant)
    db.flush()

    user = User(
        tenant_id=tenant.id,
        email=email,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        role=assigned_role,
        workspace_mode=assigned_role,
        plan="free",
        credits_balance=100,
    )
    db.add(user)
    db.flush()

    record_audit(
        db,
        action="auth.register",
        resource_type="user",
        resource_id=user.id,
        user=user,
        details={"role": assigned_role},
        request=request,
    )
    db.commit()

    token = create_access_token(user)
    return {"access_token": token, "token_type": "bearer", "user": user.to_dict()}


@router.post("/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit(
            db,
            action="auth.login_failed",
            resource_type="user",
            details={"email": email},
            status_text="denied",
            request=request,
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")

    if user.mfa_enabled:
        secret = decrypt_secret(user.mfa_secret_encrypted)
        if not payload.totp_code:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="TOTP MFA code required for this account.",
            )
        if not secret or not verify_totp_code(secret, payload.totp_code):
            record_audit(
                db,
                action="auth.mfa_failed",
                resource_type="user",
                resource_id=user.id,
                user=user,
                status_text="denied",
                request=request,
            )
            db.commit()
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid TOTP MFA code.")

    record_audit(
        db,
        action="auth.login",
        resource_type="user",
        resource_id=user.id,
        user=user,
        request=request,
    )
    db.commit()

    token = create_access_token(user)
    return {"access_token": token, "token_type": "bearer", "user": user.to_dict()}


@router.post("/local-session")
def local_studio_session(request: Request, db: Session = Depends(get_db)):
    """Open straight into the local studio without any login or setup wall."""
    user = db.query(User).filter(User.email == "dan@mx13studios.com").first()
    if not user:
        user = db.query(User).order_by(User.created_at.asc()).first()
    if not user:
        raise HTTPException(status_code=404, detail="Local studio workspace profile not initialized.")
    token = create_access_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "mode": "local_studio",
        "user": user.to_dict(),
    }


@router.post("/demo-login")
def demo_login(request: Request, db: Session = Depends(get_db)):
    import os
    if os.getenv("APP_ENV", "development").strip().lower() == "production":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo login is disabled in production mode. Sign in with registered credentials.",
        )
    user = db.query(User).filter(User.email == "dan@mx13studios.com").first()
    if not user:
        raise HTTPException(status_code=404, detail="Seeded demo account not found.")
    record_audit(
        db,
        action="auth.demo_login",
        resource_type="user",
        resource_id=user.id,
        user=user,
        request=request,
    )
    db.commit()
    token = create_access_token(user)
    return {"access_token": token, "token_type": "bearer", "user": user.to_dict()}


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return {"user": user.to_dict()}


@router.post("/workspace-role")
def switch_workspace_role(
    payload: WorkspaceRoleRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mode = payload.workspace_mode.strip().lower()
    if mode not in ALLOWED_WORKSPACE_MODES:
        raise HTTPException(status_code=400, detail=f"Invalid workspace_mode. Allowed: {sorted(ALLOWED_WORKSPACE_MODES)}")
    if mode == "admin" and user.role != "admin":
        raise HTTPException(status_code=403, detail="Only admin accounts may switch to admin workspace mode.")
    user.workspace_mode = mode
    record_audit(
        db,
        action="auth.workspace_mode_changed",
        resource_type="user",
        resource_id=user.id,
        user=user,
        details={"workspace_mode": mode},
        request=request,
    )
    db.commit()
    db.refresh(user)
    return {"user": user.to_dict()}


@router.post("/mfa/setup")
def mfa_setup(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    secret = generate_mfa_secret()
    user.mfa_secret_encrypted = encrypt_secret(secret)
    otpauth_uri = get_otpauth_uri(secret, user.email)
    record_audit(
        db,
        action="auth.mfa_setup_initiated",
        resource_type="user",
        resource_id=user.id,
        user=user,
        request=request,
    )
    db.commit()
    return {"secret": secret, "otpauth_uri": otpauth_uri}


@router.post("/mfa/enable")
def mfa_enable(
    payload: MfaEnableRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    secret = decrypt_secret(user.mfa_secret_encrypted)
    if not secret:
        raise HTTPException(status_code=400, detail="Run /api/v1/auth/mfa/setup before enabling MFA.")
    if not verify_totp_code(secret, payload.code):
        raise HTTPException(status_code=400, detail="Invalid TOTP verification code.")
    user.mfa_enabled = True
    record_audit(
        db,
        action="auth.mfa_enabled",
        resource_type="user",
        resource_id=user.id,
        user=user,
        request=request,
    )
    db.commit()
    return {"mfa_enabled": True}


@router.get("/audit-logs")
def get_user_audit_logs(
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(AuditLog)
    if user.role != "admin":
        q = q.filter(AuditLog.tenant_id == user.tenant_id)
    rows = q.order_by(AuditLog.created_at.desc()).limit(max(1, min(200, limit))).all()
    return {"logs": [r.to_dict() for r in rows]}


@router.get("/export-data")
def export_user_data(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """GDPR/PIPEDA-ready full workspace and profile data export for the authenticated user."""
    artists = db.query(Artist).filter(Artist.tenant_id == user.tenant_id).all()
    projects = db.query(Project).filter(Project.tenant_id == user.tenant_id).all()
    tracks = db.query(Track).filter(Track.tenant_id == user.tenant_id).all()
    releases = db.query(Release).filter(Release.tenant_id == user.tenant_id).all()
    rights = db.query(RightsRecord).filter(RightsRecord.tenant_id == user.tenant_id).all()
    ledger = db.query(RoyaltyLedger).filter(RoyaltyLedger.tenant_id == user.tenant_id).all()
    audits = db.query(AuditLog).filter(AuditLog.user_id == user.id).order_by(AuditLog.created_at.desc()).limit(200).all()

    record_audit(
        db,
        action="auth.export_data",
        resource_type="user",
        resource_id=user.id,
        user=user,
        request=request,
    )
    db.commit()

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "format": "MX13_USER_DATA_EXPORT_V1",
        "user": user.to_dict(),
        "privacy_settings": user.privacy_settings,
        "artists": [a.to_dict() for a in artists],
        "projects": [p.to_dict() for p in projects],
        "tracks": [t.to_dict() for t in tracks],
        "releases": [r.to_dict() for r in releases],
        "rights": [rg.to_dict() for rg in rights],
        "royalty_ledger": [l.to_dict() for l in ledger],
        "audit_logs": [al.to_dict() for al in audits],
    }


@router.put("/privacy")
def update_privacy_settings(
    payload: PrivacyUpdateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current = dict(user.privacy_settings or {})
    updates = payload.model_dump(exclude_none=True)
    current.update(updates)
    user.privacy_settings = current
    record_audit(
        db,
        action="auth.privacy_update",
        resource_type="user",
        resource_id=user.id,
        user=user,
        details={"updated_keys": list(updates.keys())},
        request=request,
    )
    db.commit()
    db.refresh(user)
    return {"privacy_settings": user.privacy_settings, "user": user.to_dict()}


@router.delete("/account")
def delete_account(
    request: Request,
    payload: AccountDeleteRequest = Body(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Permanently delete or deactivate the authenticated user's account after password verification."""
    if not verify_password(payload.password, user.password_hash):
        record_audit(
            db,
            action="auth.account_delete_denied",
            resource_type="user",
            resource_id=user.id,
            user=user,
            status_text="denied",
            request=request,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account deletion rejected: password verification failed.",
        )

    user_id = user.id
    email = user.email
    tenant_id = user.tenant_id
    record_audit(
        db,
        action="auth.account_deleted",
        resource_type="user",
        resource_id=user_id,
        tenant_id=tenant_id,
        details={"email": email},
        request=request,
    )
    db.delete(user)
    db.commit()
    return {"deleted": True, "user_id": user_id, "email": email}
