"""Configuration management for MX13 Music Studios & Distribution."""

from __future__ import annotations

import os
import secrets
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet


BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
DATA_DIR = Path(os.getenv("MX13_DATA_DIR", str(BACKEND_DIR / "data")))
STORAGE_DIR = Path(os.getenv("MX13_STORAGE_DIR") or os.getenv("STORAGE_ROOT") or str(DATA_DIR / "storage"))
AUDIO_DIR = STORAGE_DIR / "audio"
ARTWORK_DIR = STORAGE_DIR / "artwork"
SFX_DIR = STORAGE_DIR / "sfx"
UPLOADS_DIR = STORAGE_DIR / "uploads"
PACKAGES_DIR = STORAGE_DIR / "packages"
EPK_DIR = STORAGE_DIR / "epks"
BACKUPS_DIR = DATA_DIR / "backups"
FRONTEND_DIST_DIR = Path(os.getenv("MX13_FRONTEND_DIR", str(PROJECT_ROOT / "frontend" / "dist")))


def ensure_directories() -> None:
    """Create all local data and media storage directories."""
    for folder in (DATA_DIR, STORAGE_DIR, AUDIO_DIR, ARTWORK_DIR, SFX_DIR, UPLOADS_DIR, PACKAGES_DIR, EPK_DIR, BACKUPS_DIR):
        folder.mkdir(parents=True, exist_ok=True)


def _load_or_create_secret(env_names: str | tuple[str, ...], filename: str, generator) -> str:
    names = (env_names,) if isinstance(env_names, str) else env_names
    for env_name in names:
        env_val = os.getenv(env_name, "").strip()
        if env_val:
            return env_val
    ensure_directories()
    secret_path = DATA_DIR / filename
    if secret_path.exists():
        stored = secret_path.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = generator()
    secret_path.write_text(generated, encoding="utf-8")
    return generated


def normalize_database_url(raw_url: str) -> str:
    """Normalize Render/Heroku-style postgres:// or postgresql:// URLs to psycopg v3."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


def get_database_url() -> str:
    env_url = os.getenv("DATABASE_URL", "").strip()
    if env_url:
        return normalize_database_url(env_url)
    ensure_directories()
    db_path = (DATA_DIR / "mx13_studios.db").resolve()
    return f"sqlite:///{db_path.as_posix()}"


def _resolve_jwt_expires_hours() -> int:
    if os.getenv("JWT_EXPIRES_HOURS"):
        return int(os.getenv("JWT_EXPIRES_HOURS", "24"))
    if os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES"):
        minutes = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "720"))
        return max(1, (minutes + 59) // 60)
    return 24


class Settings:
    """Application settings loaded from environment with safe local defaults."""

    APP_NAME: str = os.getenv("APP_NAME", "MX13 Music Studios & Distribution")
    APP_VERSION: str = "1.0.0"
    API_PREFIX: str = "/api/v1"
    HOST: str = os.getenv("MX13_HOST") or os.getenv("APP_HOST", "127.0.0.1")
    PORT: int = int(os.getenv("MX13_PORT") or os.getenv("APP_PORT", "8013"))
    PROCESSING_MODE_DEFAULT: str = os.getenv("MX13_PROCESSING_MODE") or os.getenv("PROCESSING_MODE", "hybrid")

    @property
    def DATABASE_URL(self) -> str:
        return get_database_url()

    @property
    def DB_BACKEND(self) -> str:
        url = self.DATABASE_URL.lower()
        if url.startswith("postgresql"):
            return "postgresql"
        if url.startswith("sqlite"):
            return "sqlite"
        return url.split(":")[0]

    @property
    def JWT_SECRET(self) -> str:
        return _load_or_create_secret(("JWT_SECRET", "JWT_SECRET_KEY"), ".jwt.key", lambda: secrets.token_urlsafe(48))

    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRES_HOURS: int = _resolve_jwt_expires_hours()

    @property
    def CREDENTIAL_ENCRYPTION_KEY(self) -> str:
        return _load_or_create_secret(
            "CREDENTIAL_ENCRYPTION_KEY",
            ".fernet.key",
            lambda: Fernet.generate_key().decode("utf-8"),
        )

    RATE_LIMIT_REQUESTS: int = int(
        os.getenv("RATE_LIMIT_REQUESTS") or os.getenv("RATE_LIMIT_REQUESTS_PER_MINUTE", "300")
    )
    RATE_LIMIT_WINDOW_SEC: int = int(os.getenv("RATE_LIMIT_WINDOW_SEC", "60"))
    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8013",
        "http://127.0.0.1:8013",
        "https://localhost",
        "capacitor://localhost",
        "ionic://localhost",
        "app://.",
        "file://",
        "null",
    ]


DEFAULT_PRICING_CONFIG: dict[str, Any] = {
    "currency": "CAD",
    "fx_rates": {
        "CAD": 1.0,
        "USD": 0.73,
        "EUR": 0.67,
        "GBP": 0.57,
    },
    "plans": [
        {
            "id": "free",
            "name": "Free",
            "price_cad": 0,
            "interval": "month",
            "monthly_credits": 100,
            "rollover_credits": True,
            "max_artists": 2,
            "features": [
                "Own every song & monetize — zero download caps",
                "100 rollover studio credits/mo",
                "Song & Lyric Studio + Local Synth Preview",
                "Bring-Your-Own API Keys (15 AI Providers)",
                "Sandbox Distribution Packaging & Validation",
            ],
        },
        {
            "id": "creator",
            "name": "Creator",
            "price_cad": 12,
            "interval": "month",
            "monthly_credits": 600,
            "rollover_credits": True,
            "max_artists": 10,
            "features": [
                "600 rollover credits/mo (never expire)",
                "Multi-track DAW & Version History",
                "Music Video Storyboards & Per-Scene Regen",
                "Creation Provenance Records & Split Sheets",
            ],
        },
        {
            "id": "studio",
            "name": "Studio",
            "price_cad": 29,
            "interval": "month",
            "monthly_credits": 2000,
            "rollover_credits": True,
            "max_artists": 50,
            "popular": True,
            "features": [
                "2,000 rollover credits/mo (never expire)",
                "Unlimited Artists, Voices (Consent-Gated) & Stems",
                "Priority Hybrid Local + Cloud AI Routing",
                "EPK Builder, Smart Links & Marketing Hub",
            ],
        },
        {
            "id": "label",
            "name": "Record Label",
            "price_cad": None,
            "price_display": "Custom",
            "interval": "custom",
            "monthly_credits": 10000,
            "rollover_credits": True,
            "max_artists": 500,
            "features": [
                "Custom pooled rollover credit volumes",
                "Multi-tenant Label Roster & Approval Workflows",
                "White-label DDEX / Aggregator Partner Connectors",
                "Dedicated Compliance, Audit & Royalty Accounting",
            ],
        },
    ],
    "credit_packs": [
        {
            "id": "pack_250",
            "name": "Session Pack",
            "credits": 250,
            "price_cad": 9,
            "never_expires": True,
        },
        {
            "id": "pack_1000",
            "name": "Producer Pack",
            "credits": 1000,
            "price_cad": 29,
            "never_expires": True,
            "popular": True,
        },
        {
            "id": "pack_3500",
            "name": "Mastering Vault",
            "credits": 3500,
            "price_cad": 89,
            "never_expires": True,
        },
    ],
    "distribution_addons": [
        {
            "id": "dist_single",
            "name": "Single Release Package (Optional)",
            "price_cad": 14,
            "unit": "per release",
            "description": "ISRC assignment, metadata QA, DDEX package, optional partner delivery.",
        },
        {
            "id": "dist_ep",
            "name": "EP Release Package (2–6 Tracks)",
            "price_cad": 29,
            "unit": "per release",
            "description": "UPC + ISRCs, split accounting, multi-DSP delivery package.",
        },
        {
            "id": "dist_album",
            "name": "Full Album Release Package (7+ Tracks)",
            "price_cad": 49,
            "unit": "per release",
            "description": "Full album UPC/ISRC suite, Dolby/HD master checks, release campaign kit.",
        },
        {
            "id": "dist_annual_unlimited",
            "name": "Annual Unlimited Distribution Pass",
            "price_cad": 39,
            "unit": "per year",
            "description": "Unlimited single, EP, and album deliveries with 100% creator royalty retention.",
        },
    ],
}

settings = Settings()
