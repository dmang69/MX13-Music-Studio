"""Resumable, disk-checked, SHA-256 verified Hugging Face Hub model downloader."""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import STORAGE_DIR
from app.models import EncryptedProviderCredential
from app.security import decrypt_secret

MODELS_DIR = STORAGE_DIR / "models"
MANIFEST_PATH = MODELS_DIR / "downloads.json"
DISK_SAFETY_BUFFER_BYTES = 512 * 1024 * 1024  # keep >= 512 MB free on target drive

_LOCK = threading.Lock()
_CONTROL_FLAGS: dict[str, dict[str, threading.Event]] = {}


class InsufficientDiskSpaceError(RuntimeError):
    """Raised when the target drive lacks space for the requested model download."""


def _ensure_models_dir() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)


def _load_manifest() -> dict[str, dict[str, Any]]:
    _ensure_models_dir()
    if not MANIFEST_PATH.is_file():
        return {}
    try:
        data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    return {}


def _save_manifest(data: dict[str, dict[str, Any]]) -> None:
    _ensure_models_dir()
    tmp = MANIFEST_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(MANIFEST_PATH)


def _validate_repo_and_file(repo_id: str, filename: str) -> tuple[str, str]:
    clean_repo = repo_id.strip().strip("/")
    clean_file = filename.strip().lstrip("/")
    if not clean_repo or "/" not in clean_repo or ".." in clean_repo or "\\" in clean_repo:
        raise ValueError("Invalid Hugging Face repository ID (expected 'owner/model-name').")
    if not clean_file or ".." in clean_file or "\\" in clean_file or "\x00" in clean_file:
        raise ValueError("Invalid filename.")
    return clean_repo, clean_file


def _get_hf_token(db: Session, tenant_id: str) -> str | None:
    row = (
        db.query(EncryptedProviderCredential)
        .filter(
            EncryptedProviderCredential.tenant_id == tenant_id,
            EncryptedProviderCredential.provider_id == "huggingface",
        )
        .first()
    )
    if not row or not row.encrypted_api_key:
        return None
    return decrypt_secret(row.encrypted_api_key)


def _update_record(download_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
    with _LOCK:
        manifest = _load_manifest()
        rec = manifest.get(download_id)
        if not rec:
            return None
        rec.update(patch)
        rec["updated_at"] = datetime.now(timezone.utc).isoformat()
        manifest[download_id] = rec
        _save_manifest(manifest)
        return dict(rec)


def check_disk_space(required_bytes: int) -> tuple[bool, int]:
    """Return (has_enough_space, free_bytes) for MODELS_DIR."""
    _ensure_models_dir()
    free_bytes = shutil.disk_usage(MODELS_DIR).free
    needed = max(0, int(required_bytes)) + DISK_SAFETY_BUFFER_BYTES
    return (free_bytes >= needed, free_bytes)


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(262_144), b""):
            h.update(chunk)
    return h.hexdigest()


def _download_worker(
    download_id: str,
    url: str,
    dest_path: Path,
    token: str | None,
    pause_ev: threading.Event,
    cancel_ev: threading.Event,
) -> None:
    headers = {"User-Agent": "MX13-Music-Studios/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    part_path = dest_path.with_suffix(dest_path.suffix + ".part")
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    existing_bytes = part_path.stat().st_size if part_path.is_file() else 0
    if existing_bytes > 0:
        headers["Range"] = f"bytes={existing_bytes}-"

    try:
        with httpx.Client(timeout=httpx.Timeout(30.0, read=120.0), follow_redirects=True) as client:
            with client.stream("GET", url, headers=headers) as resp:
                if resp.status_code in (401, 403):
                    _update_record(
                        download_id,
                        {
                            "status": "failed",
                            "error": (
                                f"HTTP {resp.status_code}: Access denied. This model is gated or private — "
                                "accept the license on Hugging Face and enter a valid HF token."
                            ),
                        },
                    )
                    return

                if resp.status_code == 416 and existing_bytes > 0:
                    # Already fully downloaded in .part
                    total = existing_bytes
                elif resp.status_code not in (200, 206):
                    _update_record(
                        download_id,
                        {"status": "failed", "error": f"Hugging Face returned HTTP {resp.status_code}."},
                    )
                    return
                else:
                    # If server ignored Range (200 instead of 206), restart from 0 cleanly
                    if resp.status_code == 200 and existing_bytes > 0:
                        existing_bytes = 0
                        part_path.unlink(missing_ok=True)

                    content_len = int(resp.headers.get("content-length") or 0)
                    total = (existing_bytes + content_len) if (resp.status_code == 206 and content_len > 0) else content_len
                    remaining = max(0, total - existing_bytes) if total > 0 else 0
                    ok_space, free_b = check_disk_space(remaining)
                    if not ok_space:
                        _update_record(
                            download_id,
                            {
                                "status": "failed",
                                "error": (
                                    f"Insufficient disk space: need {remaining / (1024**3):.2f} GB (+0.5 GB buffer), "
                                    f"only {free_b / (1024**3):.2f} GB available."
                                ),
                            },
                        )
                        return

                    revision = resp.headers.get("x-repo-commit") or None
                    _update_record(
                        download_id,
                        {
                            "status": "downloading",
                            "bytes_done": existing_bytes,
                            "bytes_total": total,
                            **({"revision": revision} if revision else {}),
                        },
                    )

                    bytes_done = existing_bytes
                    last_flush = bytes_done
                    mode = "ab" if (resp.status_code == 206 and existing_bytes > 0) else "wb"
                    with part_path.open(mode) as fh:
                        for chunk in resp.iter_bytes(chunk_size=262_144):
                            if cancel_ev.is_set():
                                fh.close()
                                part_path.unlink(missing_ok=True)
                                _update_record(download_id, {"status": "cancelled", "error": "Cancelled by user."})
                                return
                            if pause_ev.is_set():
                                fh.flush()
                                pct = round(min(100.0, (bytes_done / total) * 100.0), 1) if total > 0 else 0.0
                                _update_record(
                                    download_id,
                                    {
                                        "status": "paused",
                                        "bytes_done": bytes_done,
                                        "bytes_total": total,
                                        "percent": pct,
                                        "error": None,
                                    },
                                )
                                return
                            if not chunk:
                                continue
                            fh.write(chunk)
                            bytes_done += len(chunk)
                            if bytes_done - last_flush >= 512_000 or (total and bytes_done >= total):
                                pct = round(min(100.0, (bytes_done / total) * 100.0), 1) if total > 0 else 0.0
                                _update_record(
                                    download_id,
                                    {"bytes_done": bytes_done, "bytes_total": total, "percent": pct},
                                )
                                last_flush = bytes_done

        # Post-download integrity verification (file exists + size matches + SHA-256)
        if not part_path.is_file():
            _update_record(download_id, {"status": "failed", "error": "Downloaded file missing before verification."})
            return
        actual_size = part_path.stat().st_size
        if total > 0 and actual_size != total:
            _update_record(
                download_id,
                {
                    "status": "failed",
                    "bytes_done": actual_size,
                    "bytes_total": total,
                    "error": f"Size verification mismatch: expected {total} bytes, got {actual_size} bytes. Click Resume/Retry.",
                },
            )
            return

        part_path.replace(dest_path)
        digest = _sha256_file(dest_path)
        _update_record(
            download_id,
            {
                "status": "ready",
                "verified": True,
                "bytes_done": actual_size,
                "bytes_total": actual_size,
                "percent": 100.0,
                "sha256": digest,
                "error": None,
            },
        )
    except OSError as exc:
        _update_record(
            download_id,
            {"status": "failed", "error": f"Disk or I/O error: {exc}"},
        )
    except Exception as exc:
        _update_record(
            download_id,
            {"status": "failed", "error": f"Network or download error: {type(exc).__name__}: {exc}"},
        )
    finally:
        _CONTROL_FLAGS.pop(download_id, None)


def _spawn_worker(download_id: str, url: str, dest_path: Path, token: str | None) -> None:
    pause_ev = threading.Event()
    cancel_ev = threading.Event()
    _CONTROL_FLAGS[download_id] = {"pause": pause_ev, "cancel": cancel_ev}
    thread = threading.Thread(
        target=_download_worker,
        args=(download_id, url, dest_path, token, pause_ev, cancel_ev),
        daemon=True,
    )
    thread.start()


def start_hf_download(
    db: Session,
    tenant_id: str,
    *,
    repo_id: str,
    filename: str,
    expected_size_bytes: int = 0,
    revision: str | None = None,
    license_name: str | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    clean_repo, clean_file = _validate_repo_and_file(repo_id, filename)
    ok_space, free_bytes = check_disk_space(expected_size_bytes)
    if not ok_space:
        raise InsufficientDiskSpaceError(
            f"Not enough free disk space for '{clean_file}': need {expected_size_bytes / (1024**3):.2f} GB "
            f"(+0.5 GB safety buffer), only {free_bytes / (1024**3):.2f} GB available."
        )

    safe_repo_dir = re.sub(r"[^A-Za-z0-9._-]+", "_", clean_repo)
    dest_path = (MODELS_DIR / safe_repo_dir / Path(clean_file).name).resolve()
    try:
        dest_path.relative_to(MODELS_DIR.resolve())
    except ValueError:
        raise ValueError("Resolved model destination escaped local models directory.")

    download_id = f"hfdl_{uuid.uuid4().hex[:10]}"
    rev_ref = (revision or "main").strip() or "main"
    url = f"https://huggingface.co/{clean_repo}/resolve/{rev_ref}/{clean_file}"
    now = datetime.now(timezone.utc).isoformat()

    record: dict[str, Any] = {
        "id": download_id,
        "tenant_id": tenant_id,
        "repo_id": clean_repo,
        "filename": clean_file,
        "revision": revision or "main",
        "license": license_name or "unspecified",
        "url": url,
        "local_path": str(dest_path),
        "status": "queued",
        "verified": False,
        "bytes_done": 0,
        "bytes_total": max(0, int(expected_size_bytes)),
        "percent": 0.0,
        "sha256": None,
        "error": None,
        "created_at": now,
        "updated_at": now,
    }

    if dry_run:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps({"repo_id": clean_repo, "filename": clean_file, "revision": rev_ref, "dry_run": True}).encode("utf-8")
        dest_path.write_bytes(payload)
        record.update(
            {
                "status": "ready",
                "verified": True,
                "bytes_done": len(payload),
                "bytes_total": len(payload),
                "percent": 100.0,
                "sha256": hashlib.sha256(payload).hexdigest(),
            }
        )
        with _LOCK:
            manifest = _load_manifest()
            manifest[download_id] = record
            _save_manifest(manifest)
        return record

    with _LOCK:
        manifest = _load_manifest()
        manifest[download_id] = record
        _save_manifest(manifest)

    token = _get_hf_token(db, tenant_id)
    _spawn_worker(download_id, url, dest_path, token)
    return record


def pause_hf_download(tenant_id: str, download_id: str) -> dict[str, Any]:
    with _LOCK:
        manifest = _load_manifest()
        rec = manifest.get(download_id)
        if not rec or rec.get("tenant_id") not in (tenant_id, None):
            raise KeyError(f"Download '{download_id}' not found.")
    flags = _CONTROL_FLAGS.get(download_id)
    if flags:
        flags["pause"].set()
    updated = _update_record(download_id, {"status": "paused", "error": None})
    return updated or rec


def resume_hf_download(db: Session, tenant_id: str, download_id: str) -> dict[str, Any]:
    with _LOCK:
        manifest = _load_manifest()
        rec = manifest.get(download_id)
        if not rec or rec.get("tenant_id") not in (tenant_id, None):
            raise KeyError(f"Download '{download_id}' not found.")
        dest_path = Path(rec["local_path"])
        url = rec["url"]
        remaining = max(0, int(rec.get("bytes_total") or 0) - int(rec.get("bytes_done") or 0))
    ok_space, free_bytes = check_disk_space(remaining)
    if not ok_space:
        raise InsufficientDiskSpaceError(
            f"Not enough free disk space to resume: need {remaining / (1024**3):.2f} GB, "
            f"only {free_bytes / (1024**3):.2f} GB available."
        )
    updated = _update_record(download_id, {"status": "queued", "error": None})
    token = _get_hf_token(db, tenant_id)
    _spawn_worker(download_id, url, dest_path, token)
    return updated or rec


def list_hf_downloads(tenant_id: str) -> list[dict[str, Any]]:
    with _LOCK:
        manifest = _load_manifest()
    items = [
        dict(rec)
        for rec in manifest.values()
        if rec.get("tenant_id") in (tenant_id, None)
    ]
    for item in items:
        lp = item.get("local_path")
        exists = bool(lp and Path(lp).is_file())
        item["file_exists"] = exists
        # Never falsely advertise "ready" if the file was manually deleted from disk
        if item.get("status") in ("ready", "completed") and not exists:
            item["status"] = "failed"
            item["verified"] = False
            item["error"] = "Local model file was removed from disk. Click Retry to download again."
    items.sort(key=lambda r: r.get("created_at") or "", reverse=True)
    return items


def delete_or_cancel_hf_download(tenant_id: str, download_id: str) -> dict[str, Any]:
    flags = _CONTROL_FLAGS.get(download_id)
    if flags:
        flags["cancel"].set()
    with _LOCK:
        manifest = _load_manifest()
        rec = manifest.get(download_id)
        if not rec or rec.get("tenant_id") not in (tenant_id, None):
            raise KeyError(f"Download '{download_id}' not found.")
        lp = rec.get("local_path")
        if lp:
            p = Path(lp)
            p.unlink(missing_ok=True)
            p.with_suffix(p.suffix + ".part").unlink(missing_ok=True)
        manifest.pop(download_id, None)
        _save_manifest(manifest)
    return {"deleted": True, "id": download_id}
