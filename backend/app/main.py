"""MX13 Music Studios & Distribution — Main FastAPI Application."""

from __future__ import annotations

import shutil
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import FRONTEND_DIST_DIR, ensure_directories, settings
from app.database import SessionLocal, init_db
from app.providers.ffmpeg_util import resolve_ffmpeg_bin
from app.providers.hardware import get_hardware_profile
from app.routers import admin, ai_hub, artists, auth, business, distribution, studio
from app.security import RateLimitMiddleware, decode_access_token
from app.seed import seed_database
from app.ws_manager import ws_manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_directories()
    init_db()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Operational AI Music & Video Production, Distribution Packaging, Royalties, and Label Management API.",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Security & Rate-Limiting Middleware
app.add_middleware(
    RateLimitMiddleware,
    max_requests=settings.RATE_LIMIT_REQUESTS,
    window_seconds=settings.RATE_LIMIT_WINDOW_SEC,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# System Health & Hardware Endpoints
# ---------------------------------------------------------------------------

@app.get(f"{settings.API_PREFIX}/health", tags=["System"])
def health_check():
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "db_backend": settings.DB_BACKEND,
        "ffmpeg_available": bool(resolve_ffmpeg_bin()),
        "processing_mode": settings.PROCESSING_MODE_DEFAULT,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get(f"{settings.API_PREFIX}/system/hardware", tags=["System"])
def system_hardware():
    return get_hardware_profile()


# ---------------------------------------------------------------------------
# Real-Time Generation Jobs WebSocket
# ---------------------------------------------------------------------------

@app.websocket("/ws/jobs")
async def jobs_websocket(websocket: WebSocket, token: str | None = Query(default=None)):
    raw_token = token
    if not raw_token:
        auth_hdr = websocket.headers.get("authorization", "")
        if auth_hdr.lower().startswith("bearer "):
            raw_token = auth_hdr.split(" ", 1)[1].strip()
    if not raw_token:
        await websocket.close(code=1008, reason="Authentication token required for job stream.")
        return
    try:
        claims = decode_access_token(raw_token)
        tenant_id = str(claims.get("tenant_id") or "")
        if not tenant_id:
            await websocket.close(code=1008, reason="Invalid tenant claims.")
            return
    except Exception:
        await websocket.close(code=1008, reason="Invalid or expired token.")
        return

    await ws_manager.connect(websocket, tenant_id=tenant_id)
    await websocket.send_json(
        {
            "type": "connected",
            "app": settings.APP_NAME,
            "tenant_id": tenant_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )
    try:
        while True:
            msg = await websocket.receive_text()
            await websocket.send_json({"type": "ack", "echo": msg})
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


# ---------------------------------------------------------------------------
# API v1 Routers
# ---------------------------------------------------------------------------

for router_module in (auth, artists, studio, distribution, business, ai_hub, admin):
    app.include_router(router_module.router, prefix=settings.API_PREFIX)


# ---------------------------------------------------------------------------
# Optional Built Frontend Static Hosting & Full PWA Asset Support (../frontend/dist)
# ---------------------------------------------------------------------------

if FRONTEND_DIST_DIR.exists() and (FRONTEND_DIST_DIR / "index.html").exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend_assets")

    icons_dir = FRONTEND_DIST_DIR / "icons"
    if icons_dir.exists():
        app.mount("/icons", StaticFiles(directory=str(icons_dir)), name="frontend_icons")

    @app.get("/manifest.webmanifest", include_in_schema=False)
    def serve_manifest():
        return FileResponse(
            str(FRONTEND_DIST_DIR / "manifest.webmanifest"),
            media_type="application/manifest+json",
        )

    @app.get("/sw.js", include_in_schema=False)
    def serve_service_worker():
        return FileResponse(
            str(FRONTEND_DIST_DIR / "sw.js"),
            media_type="application/javascript",
            headers={"Service-Worker-Allowed": "/"},
        )

    @app.get("/", include_in_schema=False)
    def serve_frontend_root():
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_fallback(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("ws/") or full_path in ("docs", "redoc", "openapi.json"):
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        try:
            candidate.relative_to(FRONTEND_DIST_DIR.resolve())
            if candidate.is_file():
                return FileResponse(str(candidate))
        except ValueError:
            pass
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))
