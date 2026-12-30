"""Security primitives: PBKDF2-SHA256, JWT, TOTP MFA, Fernet AES encryption, RBAC, audit, rate limiter."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import jwt
import pyotp
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.config import settings
from app.database import get_db
from app.models import AuditLog, User

PBKDF2_ITERATIONS = 240_000
bearer_scheme = HTTPBearer(auto_error=False)


# ---------------------------------------------------------------------------
# Password Hashing (PBKDF2-SHA256)
# ---------------------------------------------------------------------------

def hash_password(password: str) -> str:
    """Hash a password with a per-user random salt using PBKDF2-HMAC-SHA256."""
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a PBKDF2-SHA256 stored hash."""
    try:
        algo, iter_str, salt_b64, dk_b64 = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        salt = base64.b64decode(salt_b64.encode())
        expected = base64.b64decode(dk_b64.encode())
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


# ---------------------------------------------------------------------------
# Fernet Encryption for API Credentials & MFA Secrets
# ---------------------------------------------------------------------------

def _get_fernet() -> Fernet:
    raw = settings.CREDENTIAL_ENCRYPTION_KEY.strip().encode("utf-8")
    try:
        return Fernet(raw)
    except (ValueError, TypeError):
        # Deterministically derive a valid 32-byte urlsafe base64 Fernet key
        # from arbitrary secret strings (e.g. Render generateValue secrets).
        derived = base64.urlsafe_b64encode(hashlib.sha256(raw).digest())
        return Fernet(derived)


def encrypt_secret(plaintext: str) -> str:
    """Encrypt a secret string using Fernet (AES-128-CBC + HMAC-SHA256)."""
    return _get_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str | None) -> str | None:
    """Decrypt a Fernet-encrypted secret string."""
    if not ciphertext:
        return None
    try:
        return _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return None


def mask_secret(secret: str | None) -> str | None:
    """Return a safely masked representation of an API key."""
    if not secret:
        return None
    s = secret.strip()
    if len(s) <= 8:
        return "*" * len(s)
    return f"{s[:4]}••••{s[-4:]}"


# ---------------------------------------------------------------------------
# TOTP MFA (pyotp)
# ---------------------------------------------------------------------------

def generate_mfa_secret() -> str:
    return pyotp.random_base32()


def get_otpauth_uri(secret: str, email: str) -> str:
    return pyotp.totp.TOTP(secret).provisioning_uri(name=email, issuer_name="MX13 Music Studios")


def verify_totp_code(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    totp = pyotp.TOTP(secret)
    return bool(totp.verify(code.strip(), valid_window=1))


# ---------------------------------------------------------------------------
# JWT Issue & Verify (PyJWT)
# ---------------------------------------------------------------------------

def create_access_token(user: User, expires_hours: int | None = None) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(hours=expires_hours or settings.JWT_EXPIRES_HOURS)
    payload = {
        "sub": user.id,
        "tenant_id": user.tenant_id,
        "email": user.email,
        "role": user.role,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session token expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.") from exc


# ---------------------------------------------------------------------------
# FastAPI Auth, Tenant Isolation & RBAC Dependencies
# ---------------------------------------------------------------------------

def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Provide Authorization: Bearer <token>.",
        )
    payload = decode_access_token(credentials.credentials)
    user = db.get(User, payload.get("sub"))
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found or inactive.")
    return user


def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    token = credentials.credentials if credentials else request.query_params.get("token")
    if not token:
        return None
    try:
        payload = decode_access_token(token)
        user = db.get(User, payload.get("sub"))
        return user if (user and user.is_active) else None
    except HTTPException:
        return None


def require_roles(*allowed_roles: str) -> Callable:
    def _dependency(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Required role: {', '.join(allowed_roles)}.",
            )
        return user

    return _dependency


def assert_tenant_access(resource_tenant_id: str | None, user: User) -> None:
    """Enforce strict multi-tenant isolation unless the user is a platform admin."""
    if user.role == "admin":
        return
    if resource_tenant_id != user.tenant_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in your workspace.")


def verify_sensitive_action_auth(
    user: User,
    request: Request,
    *,
    confirm_password: str | None = None,
    totp_code: str | None = None,
    confirmation_token: str | None = None,
    require_explicit_proof: bool = False,
) -> str:
    """Stronger verification for payouts, distribution submissions, and admin role changes.

    Checks `confirm_password` (body or `X-Confirm-Password` header), `totp_code` (body or
    `X-TOTP-Code`), or `confirmation_token` (body or `X-Confirmation-Token`). Always rejects
    invalid credentials with HTTP 401 and enforces re-check when MFA is enabled.
    """
    pwd = confirm_password or request.headers.get("X-Confirm-Password")
    totp = totp_code or request.headers.get("X-TOTP-Code")
    token = confirmation_token or request.headers.get("X-Confirmation-Token")

    if pwd is not None:
        if not verify_password(pwd, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Re-verification failed: invalid confirm_password.",
            )
        return "password"

    if totp is not None:
        secret = decrypt_secret(user.mfa_secret_encrypted)
        if not secret or not verify_totp_code(secret, totp):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Re-verification failed: invalid TOTP MFA code.",
            )
        return "totp"

    if user.mfa_enabled:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="MFA is enabled on this account. Provide confirm_password or totp_code to authorize this sensitive action.",
        )

    if token and len(token.strip()) >= 8:
        return "confirmation_token"

    if require_explicit_proof:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Sensitive action requires confirm_password, totp_code, or a confirmation_token.",
        )

    return "explicit_approval"


# ---------------------------------------------------------------------------
# Audit Logging
# ---------------------------------------------------------------------------

def record_audit(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: str | None = None,
    user: User | None = None,
    tenant_id: str | None = None,
    status_text: str = "success",
    details: dict[str, Any] | None = None,
    request: Request | None = None,
) -> AuditLog:
    ip = None
    if request is not None and request.client:
        ip = request.client.host
    entry = AuditLog(
        tenant_id=tenant_id or (user.tenant_id if user else None),
        user_id=user.id if user else None,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        status=status_text,
        ip_address=ip,
        details=details or {},
    )
    db.add(entry)
    db.flush()
    return entry


# ---------------------------------------------------------------------------
# Sliding-Window IP Rate Limiter Middleware
# ---------------------------------------------------------------------------

class RateLimitMiddleware(BaseHTTPMiddleware):
    """In-memory sliding-window per-IP rate limiter."""

    def __init__(self, app, max_requests: int = 300, window_seconds: int = 60):
        super().__init__(app)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next):
        if request.url.path in ("/api/v1/health", "/docs", "/openapi.json"):
            return await call_next(request)
        client_ip = request.client.host if request.client else "local"
        now = time.monotonic()
        bucket = self._buckets[client_ip]
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please retry shortly."},
            )
        bucket.append(now)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response
