"""Comprehensive end-to-end API tests for MX13 Music Studios & Distribution."""

from __future__ import annotations

import io
import os
import sqlite3
import tempfile
import zipfile
from pathlib import Path

# Isolate test database & storage before importing app modules
_TEST_TMP = tempfile.mkdtemp(prefix="mx13_pytest_")
os.environ["MX13_DATA_DIR"] = _TEST_TMP
os.environ["MX13_STORAGE_DIR"] = str(Path(_TEST_TMP) / "storage")

import pyotp
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as tc:
        yield tc


@pytest.fixture(scope="module")
def admin_headers(client: TestClient) -> dict[str, str]:
    resp = client.post("/api/v1/auth/demo-login")
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _register_user(client: TestClient, email: str, password: str, display_name: str, role: str = "creator") -> tuple[dict[str, str], dict]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "display_name": display_name, "role": role},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["user"]


# ---------------------------------------------------------------------------
# 1. Health & Hardware
# ---------------------------------------------------------------------------

def test_health_and_hardware(client: TestClient):
    h = client.get("/api/v1/health")
    assert h.status_code == 200
    data = h.json()
    assert data["status"] == "ok"
    assert data["db_backend"] == "sqlite"
    assert "ffmpeg_available" in data
    assert "timestamp" in data

    hw = client.get("/api/v1/system/hardware")
    assert hw.status_code == 200
    hw_data = hw.json()
    assert hw_data["cpu_cores"] >= 1
    assert hw_data["ram_gb"] > 0
    assert isinstance(hw_data["gpus"], list)
    assert "ollama_reachable" in hw_data
    assert "comfyui_reachable" in hw_data
    assert "intentkernel_reachable" in hw_data


# ---------------------------------------------------------------------------
# 2. Auth, JWT, TOTP MFA, RBAC, Privacy, Export & Account Deletion
# ---------------------------------------------------------------------------

def test_auth_mfa_rbac_privacy_export_and_delete(client: TestClient, admin_headers: dict[str, str]):
    # Register standard creator user (cannot self-escalate to admin)
    u_headers, user = _register_user(client, "creator1@mx13test.com", "CreatorPass!123", "Alex Synth", role="admin")
    assert user["role"] == "creator"

    # RBAC: non-admin must receive 403 on admin routes
    r_forbidden = client.get("/api/v1/admin/overview", headers=u_headers)
    assert r_forbidden.status_code == 403

    # Admin succeeds on admin overview
    r_admin = client.get("/api/v1/admin/overview", headers=admin_headers)
    assert r_admin.status_code == 200
    assert r_admin.json()["artists_count"] >= 6

    # Setup & Enable TOTP MFA
    mfa_setup = client.post("/api/v1/auth/mfa/setup", headers=u_headers)
    assert mfa_setup.status_code == 200
    secret = mfa_setup.json()["secret"]
    assert "otpauth://" in mfa_setup.json()["otpauth_uri"]

    # Wrong code rejected
    bad_mfa = client.post("/api/v1/auth/mfa/enable", headers=u_headers, json={"code": "000000"})
    assert bad_mfa.status_code == 400

    # Valid TOTP code enables MFA
    valid_code = pyotp.TOTP(secret).now()
    good_mfa = client.post("/api/v1/auth/mfa/enable", headers=u_headers, json={"code": valid_code})
    assert good_mfa.status_code == 200
    assert good_mfa.json()["mfa_enabled"] is True

    # Login without TOTP rejected, with TOTP succeeds
    login_no_totp = client.post("/api/v1/auth/login", json={"email": "creator1@mx13test.com", "password": "CreatorPass!123"})
    assert login_no_totp.status_code == 401

    login_with_totp = client.post(
        "/api/v1/auth/login",
        json={"email": "creator1@mx13test.com", "password": "CreatorPass!123", "totp_code": pyotp.TOTP(secret).now()},
    )
    assert login_with_totp.status_code == 200
    assert "access_token" in login_with_totp.json()

    # Privacy controls & Data Export
    priv = client.put(
        "/api/v1/auth/privacy",
        headers=u_headers,
        json={"ai_training_opt_out": True, "telemetry_opt_in": False, "data_retention_days": 180},
    )
    assert priv.status_code == 200
    assert priv.json()["privacy_settings"]["data_retention_days"] == 180

    export = client.get("/api/v1/auth/export-data", headers=u_headers)
    assert export.status_code == 200
    assert export.json()["user"]["email"] == "creator1@mx13test.com"
    assert "audit_logs" in export.json()

    # Audit logs accessible
    logs = client.get("/api/v1/auth/audit-logs", headers=u_headers)
    assert logs.status_code == 200
    assert len(logs.json()["logs"]) >= 3

    # Account deletion requires correct password
    bad_del = client.request("DELETE", "/api/v1/auth/account", headers=u_headers, json={"password": "WrongPassword!"})
    assert bad_del.status_code == 401

    good_del = client.request("DELETE", "/api/v1/auth/account", headers=u_headers, json={"password": "CreatorPass!123"})
    assert good_del.status_code == 200
    assert good_del.json()["deleted"] is True


# ---------------------------------------------------------------------------
# 3. Encrypted Provider Credentials & Provider Failure/Retry + IntentKernel
# ---------------------------------------------------------------------------

def test_encrypted_provider_storage_and_failure_retry(client: TestClient, admin_headers: dict[str, str]):
    providers_resp = client.get("/api/v1/ai/providers", headers=admin_headers)
    assert providers_resp.status_code == 200
    pids = [p["id"] for p in providers_resp.json()["providers"]]
    assert len(pids) >= 15
    assert "huggingface" in pids
    assert "ollama" in pids
    assert "comfyui" in pids
    assert "intentkernel" in pids

    raw_secret = "sk-mx13-super-secret-test-key-987654321"
    cfg_resp = client.post(
        "/api/v1/ai/providers/openai/config",
        headers=admin_headers,
        json={"api_key": raw_secret, "enabled": True, "default_model": "gpt-4o-mini"},
    )
    assert cfg_resp.status_code == 200
    provider_obj = cfg_resp.json()["provider"]
    assert provider_obj["has_api_key"] is True
    assert provider_obj["api_key_masked"] != raw_secret
    assert "987654321" not in (provider_obj["api_key_masked"] or "")

    # Verify DB does NOT store raw API key in plaintext
    db_path = Path(_TEST_TMP) / "mx13_studios.db"
    conn = sqlite3.connect(str(db_path))
    rows = conn.execute("SELECT encrypted_api_key, api_key_masked FROM encrypted_provider_credentials WHERE provider_id='openai'").fetchall()
    conn.close()
    assert len(rows) == 1
    assert raw_secret not in (rows[0][0] or "")
    assert raw_secret not in (rows[0][1] or "")

    # Provider failure & retry test: unreachable local endpoint honestly reports failure, then local_models succeeds
    client.post(
        "/api/v1/ai/providers/intentkernel/config",
        headers=admin_headers,
        json={"base_url": "http://127.0.0.1:59999", "enabled": True},
    )
    fail_test = client.post("/api/v1/ai/providers/intentkernel/test", headers=admin_headers)
    assert fail_test.status_code == 200
    assert fail_test.json()["reachable"] is False
    assert fail_test.json()["authenticated"] is False

    # Retry against local_models fallback succeeds
    ok_test = client.post("/api/v1/ai/providers/local_models/test", headers=admin_headers)
    assert ok_test.status_code == 200
    assert ok_test.json()["reachable"] is True
    assert ok_test.json()["authenticated"] is True

    # Disable test OpenAI key so subsequent tests don't hit external OpenAI
    client.post("/api/v1/ai/providers/openai/config", headers=admin_headers, json={"enabled": False})


# ---------------------------------------------------------------------------
# 4. Artist Forge CRUD
# ---------------------------------------------------------------------------

def test_artist_forge_crud(client: TestClient, admin_headers: dict[str, str]):
    create_r = client.post(
        "/api/v1/artists",
        headers=admin_headers,
        json={"name": "Neon Specter", "genre": "Synthwave", "bio": "Retro-futuristic test artist"},
    )
    assert create_r.status_code == 201
    artist_id = create_r.json()["artist"]["id"]

    list_r = client.get("/api/v1/artists", headers=admin_headers)
    assert list_r.status_code == 200
    assert any(a["id"] == artist_id for a in list_r.json()["artists"])

    upd_r = client.put(f"/api/v1/artists/{artist_id}", headers=admin_headers, json={"genre": "Dark Synthwave"})
    assert upd_r.status_code == 200
    assert upd_r.json()["artist"]["genre"] == "Dark Synthwave"

    del_r = client.delete(f"/api/v1/artists/{artist_id}", headers=admin_headers)
    assert del_r.status_code == 200
    assert del_r.json()["deleted"] is True


# ---------------------------------------------------------------------------
# 5. Studio: All 3 Modes, WAV Audio, DAW, Video Scene Regen, Automatic Refund
# ---------------------------------------------------------------------------

def test_studio_modes_wav_daw_video_and_refund(client: TestClient, admin_headers: dict[str, str]):
    # Mode 1: song_video
    r_sv = client.post(
        "/api/v1/studio/generate",
        headers=admin_headers,
        json={
            "mode": "song_video",
            "title": "Midnight Circuit",
            "prompt": "Cyber-metal track with pulsing bassline",
            "lyrics": "[Verse 1]\nNeon rain on steel\n[Chorus]\nMidnight circuit alive",
            "genre": "Cyber-Metal",
            "bpm": 130,
            "musical_key": "D minor",
            "duration_sec": 4,
            "batch_count": 1,
        },
    )
    assert r_sv.status_code == 201
    sv = r_sv.json()
    assert sv["job"]["generation_source"] == "DEMO_SYNTH_PREVIEW"
    assert len(sv["tracks"]) == 1
    assert sv["video_project"] is not None
    track_id = sv["tracks"][0]["id"]
    project_id = sv["tracks"][0]["project_id"]
    video_id = sv["video_project"]["id"]

    # Download real WAV audio and check RIFF/WAVE binary headers
    wav_r = client.get(f"/api/v1/studio/tracks/{track_id}/audio.wav", headers=admin_headers)
    assert wav_r.status_code == 200
    assert wav_r.headers["content-type"].startswith("audio/wav")
    assert wav_r.content[:4] == b"RIFF"
    assert wav_r.content[8:12] == b"WAVE"
    assert len(wav_r.content) > 10000

    # DAW state persistence
    daw_save = client.put(
        f"/api/v1/studio/daw/{project_id}",
        headers=admin_headers,
        json={"daw_state": {"bpm": 134, "master_volume": 0.92, "channels": [{"id": "ch1", "name": "Lead", "volume": 0.8}]}},
    )
    assert daw_save.status_code == 200
    daw_get = client.get(f"/api/v1/studio/daw/{project_id}", headers=admin_headers)
    assert daw_get.status_code == 200
    assert daw_get.json()["daw_state"]["bpm"] == 134

    # Per-scene video regeneration
    regen = client.post(
        f"/api/v1/studio/videos/{video_id}/scenes/0/regenerate",
        headers=admin_headers,
        json={"prompt_override": "Rainy neon bridge slow-motion drone shot", "camera": "Anamorphic 50mm dolly"},
    )
    assert regen.status_code == 200
    assert regen.json()["scene"]["revision"] == 2
    assert "Rainy neon bridge" in regen.json()["scene"]["prompt"]

    # Mode 2: song_only
    r_so = client.post(
        "/api/v1/studio/generate",
        headers=admin_headers,
        json={"mode": "song_only", "title": "Solo Pulse", "bpm": 118, "duration_sec": 4},
    )
    assert r_so.status_code == 201
    assert len(r_so.json()["tracks"]) == 1
    assert r_so.json()["video_project"] is None

    # Mode 3: video_only
    r_vo = client.post(
        "/api/v1/studio/generate",
        headers=admin_headers,
        json={"mode": "video_only", "title": "Visual Noir Cut", "source_track_id": track_id},
    )
    assert r_vo.status_code == 201
    assert r_vo.json()["tracks"] == []
    assert r_vo.json()["video_project"] is not None

    # Automatic credit refund on failed generation job
    me_before = client.get("/api/v1/auth/me", headers=admin_headers).json()["user"]["credits_balance"]
    r_fail = client.post(
        "/api/v1/studio/generate",
        headers=admin_headers,
        json={"mode": "song_video", "title": "Failing Job", "simulate_provider_failure": True},
    )
    assert r_fail.status_code == 502
    assert r_fail.json()["detail"]["credits_refunded"] == 8
    me_after = client.get("/api/v1/auth/me", headers=admin_headers).json()["user"]["credits_balance"]
    assert me_after == me_before


# ---------------------------------------------------------------------------
# 6. Voice Consent Gate, Artwork Spec Validator & File Upload Hardening
# ---------------------------------------------------------------------------

def test_voice_consent_artwork_validator_and_uploads(client: TestClient, admin_headers: dict[str, str]):
    # Voice cloning without consent MUST fail with HTTP 400
    bad_voice = client.post(
        "/api/v1/studio/voices",
        headers=admin_headers,
        json={"name": "Unauthorized Clone", "voice_type": "cloned", "is_cloned": True, "consent_verified": False},
    )
    assert bad_voice.status_code == 400

    # Voice cloning WITH verified consent succeeds
    good_voice = client.post(
        "/api/v1/studio/voices",
        headers=admin_headers,
        json={
            "name": "Dan Verified Studio Voice",
            "voice_type": "cloned",
            "is_cloned": True,
            "consent_verified": True,
            "consent_holder_name": "Dan Owings",
            "consent_document_ref": "CONSENT-2026-001",
            "consent_statement_signed": True,
        },
    )
    assert good_voice.status_code == 201
    assert good_voice.json()["voice"]["consent_verified"] is True

    # Artwork spec validator
    valid_art = client.post(
        "/api/v1/studio/artwork/validate",
        headers=admin_headers,
        json={"width": 3000, "height": 3000, "color_space": "RGB", "file_format": "PNG", "file_size_mb": 3.5},
    )
    assert valid_art.status_code == 200
    assert valid_art.json()["valid"] is True

    invalid_art = client.post(
        "/api/v1/studio/artwork/validate",
        headers=admin_headers,
        json={"width": 1200, "height": 800, "color_space": "CMYK", "file_format": "GIF", "contains_urls_or_logos": True},
    )
    assert invalid_art.status_code == 200
    assert invalid_art.json()["valid"] is False
    assert len(invalid_art.json()["errors"]) >= 4

    # File upload validation: valid WAV succeeds; executable/MIME mismatch/traversal rejected
    good_up = client.post(
        "/api/v1/studio/uploads",
        headers=admin_headers,
        files={"file": ("stem_loop.wav", b"RIFF\x24\x00\x00\x00WAVEfmt ", "audio/wav")},
    )
    assert good_up.status_code == 201
    assert good_up.json()["upload"]["validated"] is True

    bad_ext = client.post(
        "/api/v1/studio/uploads",
        headers=admin_headers,
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    bad_mime = client.post(
        "/api/v1/studio/uploads",
        headers=admin_headers,
        files={"file": ("cover.png", b"not-audio", "audio/wav")},
    )
    assert bad_mime.status_code == 400

    bad_traversal = client.post(
        "/api/v1/studio/uploads",
        headers=admin_headers,
        files={"file": ("../../evil.wav", b"RIFF1234", "audio/wav")},
    )
    assert bad_traversal.status_code == 400


# ---------------------------------------------------------------------------
# 7. Distribution Validation, Approval Gate, Honest Sandbox Status & ZIP Package
# ---------------------------------------------------------------------------

def test_distribution_validation_approval_sandbox_and_zip(client: TestClient, admin_headers: dict[str, str]):
    tracks = client.get("/api/v1/studio/tracks", headers=admin_headers).json()["tracks"]
    assert len(tracks) >= 1
    track_id = tracks[0]["id"]

    rel_r = client.post(
        "/api/v1/distribution/releases",
        headers=admin_headers,
        json={
            "title": "Sector 13 Test Single",
            "release_type": "single",
            "genre": "Dark Synth-Rock",
            "release_date": "2026-08-13",
            "cover_art_url": "/assets/covers/rabbit-holes.png",
            "track_ids": [track_id],
            "target_dsps": ["Spotify", "Apple Music"],
        },
    )
    assert rel_r.status_code == 201
    release_id = rel_r.json()["release"]["id"]

    val_r = client.post(f"/api/v1/distribution/releases/{release_id}/validate", headers=admin_headers)
    assert val_r.status_code == 200
    assert val_r.json()["valid"] is True

    # Submit without user_approved fails with 400
    unapproved = client.post(f"/api/v1/distribution/releases/{release_id}/submit", headers=admin_headers, json={"user_approved": False})
    assert unapproved.status_code == 400

    # Wrong confirm_password fails with 401
    bad_pwd = client.post(
        f"/api/v1/distribution/releases/{release_id}/submit",
        headers=admin_headers,
        json={"user_approved": True, "confirm_password": "WrongPassword!"},
    )
    assert bad_pwd.status_code == 401

    # Valid approval & password succeeds with honest sandbox_packaged status (NEVER live)
    sub = client.post(
        f"/api/v1/distribution/releases/{release_id}/submit",
        headers=admin_headers,
        json={"user_approved": True, "confirm_password": "MX13Studio!2026"},
    )
    assert sub.status_code == 200
    rel = sub.json()["release"]
    assert rel["distribution_mode"] == "sandbox"
    assert rel["status"] == "sandbox_packaged"
    assert rel["status"] != "live"

    # Download real ZIP Release Package
    zip_r = client.get(f"/api/v1/distribution/releases/{release_id}/package", headers=admin_headers)
    assert zip_r.status_code == 200
    assert zip_r.headers["content-type"] == "application/zip"
    zf = zipfile.ZipFile(io.BytesIO(zip_r.content))
    names = zf.namelist()
    assert "manifest.json" in names
    assert "ddex_ern_preview.xml" in names
    assert "README_DISTRIBUTION.txt" in names
    assert any(n.startswith("tracks/") and n.endswith(".wav") for n in names)


# ---------------------------------------------------------------------------
# 8. Immutable Royalty Ledger Idempotency, 100% Splits, Rights & Creation Record
# ---------------------------------------------------------------------------

def test_royalties_splits_rights_and_creation_record(client: TestClient, admin_headers: dict[str, str]):
    # Ledger idempotency
    entry_payload = {
        "idempotency_key": "stmt-2026-05-unique-001",
        "source_dsp": "Spotify Statement Import",
        "territory": "CA",
        "amount_cad": 55.25,
        "streams_count": 12000,
        "data_origin": "IMPORTED",
    }
    first = client.post("/api/v1/business/royalties/ledger", headers=admin_headers, json=entry_payload)
    assert first.status_code == 201
    assert first.json()["idempotent_replay"] is False

    second = client.post("/api/v1/business/royalties/ledger", headers=admin_headers, json=entry_payload)
    assert second.status_code == 201
    assert second.json()["idempotent_replay"] is True
    assert second.json()["entry"]["id"] == first.json()["entry"]["id"]

    # Payout request stronger verification
    bad_payout = client.post(
        "/api/v1/business/royalties/payout-request",
        headers=admin_headers,
        json={"amount_cad": 10.0, "confirm_password": "BadPassword"},
    )
    assert bad_payout.status_code == 401

    good_payout = client.post(
        "/api/v1/business/royalties/payout-request",
        headers=admin_headers,
        json={"amount_cad": 10.0, "confirm_password": "MX13Studio!2026"},
    )
    assert good_payout.status_code == 201

    # Splits validation (must total 100%)
    releases = client.get("/api/v1/distribution/releases", headers=admin_headers).json()["releases"]
    release_id = releases[0]["id"]

    bad_splits = client.put(
        f"/api/v1/business/splits/{release_id}",
        headers=admin_headers,
        json={"splits": [{"collaborator_name": "Dan", "percentage": 60.0}, {"collaborator_name": "Maya", "percentage": 30.0}]},
    )
    assert bad_splits.status_code == 400

    good_splits = client.put(
        f"/api/v1/business/splits/{release_id}",
        headers=admin_headers,
        json={"splits": [{"collaborator_name": "Dan", "percentage": 65.0}, {"collaborator_name": "Maya", "percentage": 35.0}]},
    )
    assert good_splits.status_code == 200
    assert good_splits.json()["total_percent"] == 100.0

    # Rights & Creation Record
    tracks = client.get("/api/v1/studio/tracks", headers=admin_headers).json()["tracks"]
    track_id = tracks[0]["id"]
    cr = client.get(f"/api/v1/business/creation-records/{track_id}", headers=admin_headers)
    assert cr.status_code == 200
    assert cr.json()["record"]["track_id"] == track_id
    assert "# MX13 Creation & Provenance Record" in cr.json()["markdown"]


# ---------------------------------------------------------------------------
# 9. AI Assistant Confirmation Gate & Hugging Face Adapter
# ---------------------------------------------------------------------------

def test_ai_assistant_confirmation_gate_and_huggingface(client: TestClient, admin_headers: dict[str, str]):
    # Sensitive action triggers confirmation gate without executing
    prop_r = client.post(
        "/api/v1/ai/assistant/chat",
        headers=admin_headers,
        json={"message": "Please publish release Rabbit Holes to Spotify right now", "role": "distributor"},
    )
    assert prop_r.status_code == 200
    body = prop_r.json()
    assert body["proposed_action"] is not None
    assert body["proposed_action"]["requires_confirmation"] is True
    assert body["executed_action"] is None

    # Confirming with action_id executes safely
    action_id = body["proposed_action"]["action_id"]
    conf_r = client.post(
        "/api/v1/ai/assistant/chat",
        headers=admin_headers,
        json={"message": "Confirm action", "role": "distributor", "confirmed_action_id": action_id},
    )
    assert conf_r.status_code == 200
    assert conf_r.json()["executed_action"]["status"] == "confirmed_and_logged"

    # Hugging Face search & model card inspection
    hf_search = client.get("/api/v1/ai/huggingface/search?q=musicgen&limit=5", headers=admin_headers)
    assert hf_search.status_code == 200
    assert hf_search.json()["source"] in ("huggingface_hub_live", "offline_fallback_catalog")
    assert len(hf_search.json()["models"]) >= 1

    hf_card = client.get("/api/v1/ai/huggingface/model/facebook/musicgen-medium", headers=admin_headers)
    assert hf_card.status_code == 200
    assert hf_card.json()["repo_id"] == "facebook/musicgen-medium"


# ---------------------------------------------------------------------------
# 10. Cross-Account Tenant Isolation & Admin Backup/Restore + Role Check
# ---------------------------------------------------------------------------

def test_cross_tenant_isolation_and_admin_backup_restore(client: TestClient, admin_headers: dict[str, str]):
    headers_a, user_a = _register_user(client, "tenant_a@mx13test.com", "TenantPassA!1", "Tenant A")
    headers_b, _user_b = _register_user(client, "tenant_b@mx13test.com", "TenantPassB!1", "Tenant B")

    # Tenant A creates private artist & project
    art_a = client.post("/api/v1/artists", headers=headers_a, json={"name": "Private Artist A"}).json()["artist"]
    proj_a = client.post("/api/v1/studio/projects", headers=headers_a, json={"title": "Private Project A"}).json()["project"]

    # Tenant B must NOT see or edit Tenant A's resources
    list_b = client.get("/api/v1/artists", headers=headers_b).json()["artists"]
    assert all(a["id"] != art_a["id"] for a in list_b)

    upd_b = client.put(f"/api/v1/artists/{art_a['id']}", headers=headers_b, json={"name": "Hijacked"})
    assert upd_b.status_code == 404

    daw_b = client.get(f"/api/v1/studio/daw/{proj_a['id']}", headers=headers_b)
    assert daw_b.status_code == 404

    # Admin role change with stronger verification
    bad_role = client.put(
        f"/api/v1/admin/users/{user_a['id']}/role",
        headers=admin_headers,
        json={"role": "studio", "confirm_password": "WrongAdminPassword"},
    )
    assert bad_role.status_code == 401

    good_role = client.put(
        f"/api/v1/admin/users/{user_a['id']}/role",
        headers=admin_headers,
        json={"role": "studio", "confirm_password": "MX13Studio!2026"},
    )
    assert good_role.status_code == 200
    assert good_role.json()["user"]["role"] == "studio"

    # Admin Backup, List Backups, and Restore
    bk_r = client.post("/api/v1/admin/backup", headers=admin_headers)
    assert bk_r.status_code == 201
    backup_id = bk_r.json()["backup"]["backup_id"]
    assert bk_r.json()["backup"]["size_bytes"] > 0

    bks_r = client.get("/api/v1/admin/backups", headers=admin_headers)
    assert bks_r.status_code == 200
    assert any(b["backup_id"] == backup_id for b in bks_r.json()["backups"])

    res_r = client.post(
        "/api/v1/admin/restore",
        headers=admin_headers,
        json={"backup_id": backup_id, "confirm_password": "MX13Studio!2026"},
    )
    assert res_r.status_code == 200
    assert res_r.json()["restored"] is True
# ---------------------------------------------------------------------------

def test_dsp_stems_offline_master_auth_ws_and_credit_quota(client: TestClient, admin_headers: dict[str, str]):
    tracks = client.get("/api/v1/studio/tracks", headers=admin_headers).json()["tracks"]
    track_id = tracks[0]["id"]

    # Real 6-stem DSP extraction writes 6 genuine playable stereo WAV files
    sep_r = client.post(f"/api/v1/studio/tracks/{track_id}/separate-stems", headers=admin_headers)
    assert sep_r.status_code == 200
    sep_body = sep_r.json()
    assert sep_body["separation_method"] == "DSP_FREQUENCY_MIDSIDE"
    assert len(sep_body["stems"]) == 6
    stem_names = {s["name"] for s in sep_body["stems"]}
    assert stem_names == {"vocals", "drums", "bass", "guitar", "piano", "other"}
    stem_dl = client.get(sep_body["stems"][0]["download_url"], headers=admin_headers)
    assert stem_dl.status_code == 200
    assert stem_dl.content[:4] == b"RIFF"

    # Real offline WAV mastering renderer with measured Peak dBFS & LUFS
    master_r = client.post(
        f"/api/v1/studio/tracks/{track_id}/render-master",
        headers=admin_headers,
        json={"format": "wav", "preset": "club_punch", "eq_low_db": 1.5, "stereo_width": 1.15, "limiter_ceiling_db": -1.0},
    )
    assert master_r.status_code == 200
    master_info = master_r.json()["master"]
    assert master_info["size_bytes"] > 1000
    assert master_info["peak_dbfs"] <= 0.0
    m_dl = client.get(master_info["download_url"], headers=admin_headers)
    assert m_dl.status_code == 200
    assert m_dl.content[:4] == b"RIFF"

    # Real Standard MIDI export
    midi_r = client.post(
        f"/api/v1/studio/tracks/{track_id}/render-master",
        headers=admin_headers,
        json={"format": "midi"},
    )
    assert midi_r.status_code == 200
    midi_dl = client.get(midi_r.json()["master"]["download_url"], headers=admin_headers)
    assert midi_dl.status_code == 200
    assert midi_dl.content[:4] == b"MThd"

    # Authenticated WebSocket enforcement (unauthenticated must be rejected)
    import pytest as _pytest
    with _pytest.raises(Exception):
        with client.websocket_connect("/ws/jobs") as ws:
            ws.receive_json()

    token = admin_headers["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/jobs?token={token}") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "connected"
        assert hello["tenant_id"]

    # Strict credit quota enforcement (new user has 100 credits -> exhaust & expect 402)
    low_headers, low_user = _register_user(client, "quota@mx13test.com", "QuotaPass!1", "Quota User")
    from app.database import SessionLocal
    from app.models import User
    db = SessionLocal()
    try:
        u = db.get(User, low_user["id"])
        u.credits_balance = 2
        db.commit()
    finally:
        db.close()

    quota_r = client.post(
        "/api/v1/studio/generate",
        headers=low_headers,
        json={"mode": "song_video", "title": "Should Fail Quota", "prompt": "Test"},
    )
    assert quota_r.status_code == 402


# ---------------------------------------------------------------------------
# 12. Deployment Config Normalization, Fernet Key Derivation & Valid Assets
# ---------------------------------------------------------------------------

def test_config_url_normalization_fernet_derivation_and_valid_assets(
    client: TestClient, admin_headers: dict[str, str], monkeypatch
):
    from app.config import normalize_database_url
    from app.security import decrypt_secret, encrypt_secret

    # Render/Heroku postgres:// and postgresql:// URLs normalize cleanly for psycopg v3
    assert normalize_database_url("postgres://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert normalize_database_url("postgresql://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert normalize_database_url("sqlite:///./mx13.db") == "sqlite:///./mx13.db"

    # Arbitrary non-Fernet secret (e.g. Render generateValue) derives a valid Fernet key safely
    monkeypatch.setenv("CREDENTIAL_ENCRYPTION_KEY", "render-generated-arbitrary-secret-value-12345")
    ct = encrypt_secret("sk-test-render-key")
    assert decrypt_secret(ct) == "sk-test-render-key"

    # Discovery playlists & default artwork use real existing studio cover paths (no /assets/covers/)
    disc = client.get("/api/v1/business/discovery", headers=admin_headers)
    assert disc.status_code == 200
    for pl in disc.json()["playlists"]:
        assert "/assets/covers/" not in pl["cover_url"]
        assert pl["cover_url"].startswith("/assets/album-")

    # Desktop file:// Origin: null CORS preflight is allowed cleanly
    preflight = client.options(
        "/api/v1/health",
        headers={
            "Origin": "null",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "null"

    # Blueprint pricing promise: Free plan explicitly grants ownership with zero download caps
    pricing = client.get("/api/v1/business/pricing", headers=admin_headers)
    assert pricing.status_code == 200
    free_plan = next(p for p in pricing.json()["plans"] if p["id"] == "free")
    assert any("own every song" in f.lower() and "zero download caps" in f.lower() for f in free_plan["features"])


# ---------------------------------------------------------------------------
# 13. Bundled FFmpeg MP3/MP4 Render, Centralized Uploads & 3-Tier Certificates
# ---------------------------------------------------------------------------

def test_bundled_ffmpeg_mp3_mp4_uploads_and_license_certificates(
    client: TestClient, admin_headers: dict[str, str]
):
    health = client.get("/api/v1/health").json()
    assert health["ffmpeg_available"] is True

    tracks = client.get("/api/v1/studio/tracks", headers=admin_headers).json()["tracks"]
    videos = client.get("/api/v1/studio/videos", headers=admin_headers).json()["videos"]
    assert tracks and videos
    tid = tracks[0]["id"]
    vid = videos[0]["id"]

    # Real FFmpeg MP3 master transcode
    mp3 = client.post(
        f"/api/v1/studio/tracks/{tid}/render-master",
        headers=admin_headers,
        json={"format": "mp3", "preset": "streaming_warm"},
    )
    assert mp3.status_code == 200, mp3.text
    master_info = mp3.json()["master"]
    assert master_info["ffmpeg_used"] is True
    assert master_info["filename"].endswith(".mp3")

    # Real FFmpeg H.264/AAC MP4 music video render & download
    mp4 = client.post(
        f"/api/v1/studio/videos/{vid}/render-mp4",
        headers=admin_headers,
        json={"aspect_ratio": "9:16"},
    )
    assert mp4.status_code == 200, mp4.text
    assert mp4.json()["size_bytes"] > 1000
    mp4_dl = client.get(mp4.json()["download_url"], headers=admin_headers)
    assert mp4_dl.status_code == 200
    assert mp4_dl.headers["content-type"].startswith("video/mp4")

    # Centralized uploads list & document upload
    up = client.post(
        "/api/v1/studio/uploads",
        headers=admin_headers,
        files={"file": ("chorus_lyrics.md", b"[Chorus]\nLeave the outdated behind.", "text/markdown")},
    )
    assert up.status_code == 201, up.text
    listed = client.get("/api/v1/studio/uploads", headers=admin_headers)
    assert listed.status_code == 200
    assert any(u["original_filename"] == "chorus_lyrics.md" for u in listed.json()["uploads"])

    # Three-tier licensing & certificate generation
    tiers = client.get("/api/v1/business/license-tiers", headers=admin_headers)
    assert tiers.status_code == 200
    assert len(tiers.json()["tiers"]) == 3

    cert = client.post(
        f"/api/v1/business/license-certificates/{tid}",
        headers=admin_headers,
        json={"tier_id": "tier_2_commercial_sync", "licensee_name": "Daniel Owings"},
    )
    assert cert.status_code == 200, cert.text
    assert cert.json()["certificate_id"].startswith("MX13-CERT-")
    assert "Tier 2" in cert.json()["markdown"]
    assert "<html" in cert.json()["html"]

    # Hugging Face model download (dry_run), disk-space rejection, pause, list, activate & delete
    dl = client.post(
        "/api/v1/ai/huggingface/download",
        headers=admin_headers,
        json={"repo_id": "facebook/musicgen-small", "filename": "config.json", "revision": "abc123", "dry_run": True},
    )
    assert dl.status_code == 201, dl.text
    dl_id = dl.json()["download"]["id"]
    assert dl.json()["download"]["status"] == "ready"
    assert dl.json()["download"]["verified"] is True
    assert dl.json()["download"]["revision"] == "abc123"
    assert dl.json()["download"]["sha256"]

    # Disk-space pre-flight guard rejects absurdly huge file cleanly with HTTP 507
    disk_full = client.post(
        "/api/v1/ai/huggingface/download",
        headers=admin_headers,
        json={"repo_id": "facebook/musicgen-small", "filename": "huge.safetensors", "expected_size_bytes": 10**16},
    )
    assert disk_full.status_code == 507

    # Local studio zero-login session endpoint works without account wall
    ls = client.post("/api/v1/auth/local-session")
    assert ls.status_code == 200
    assert ls.json()["mode"] == "local_studio"
    assert ls.json()["access_token"]

    dls = client.get("/api/v1/ai/huggingface/downloads", headers=admin_headers)
    assert dls.status_code == 200
    assert any(d["id"] == dl_id for d in dls.json()["downloads"])

    act = client.post(
        "/api/v1/ai/huggingface/activate",
        headers=admin_headers,
        json={"repo_id": "ACE-Step/ACE-Step-v1-3.5B"},
    )
    assert act.status_code == 200
    assert act.json()["activated_model"] == "ACE-Step/ACE-Step-v1-3.5B"

    rem = client.delete(f"/api/v1/ai/huggingface/downloads/{dl_id}", headers=admin_headers)
    assert rem.status_code == 200
    assert rem.json()["deleted"] is True

    # Verify distinct AI Assistant role guidance (Mixing Engineer vs Vocal Coach)
    mix_chat = client.post(
        "/api/v1/ai/assistant/chat",
        headers=admin_headers,
        json={"message": "How do I balance the low end?", "role": "Mixing Engineer"},
    )
    assert mix_chat.status_code == 200
    assert "Mixing" in mix_chat.json()["reply"] or mix_chat.json()["provider_used"].startswith("ollama:")


# ---------------------------------------------------------------------------
# 14. 18-Agent Production Pipeline & 3 Creator Approval Gates
# ---------------------------------------------------------------------------

def test_18_agent_production_pipeline_and_gates(client: TestClient, admin_headers: dict[str, str]):
    agents_r = client.get("/api/v1/ai/agents", headers=admin_headers)
    assert agents_r.status_code == 200
    assert agents_r.json()["count"] == 18

    # Launch Phase 1 -> pauses at Gate 1
    p1 = client.post(
        "/api/v1/ai/pipelines",
        headers=admin_headers,
        json={
            "title": "Pipeline Gate Test Single",
            "prompt": "Outlaw rock single with honest guitars",
            "style_prompt": "outlaw country rock, warm tube amp overdrive",
            "genre": "Alternative Rock",
            "bpm": 118,
            "musical_key": "D Minor",
            "time_signature": "4/4",
            "duration_sec": 6,
        },
    )
    assert p1.status_code == 201, p1.text
    run = p1.json()["pipeline"]
    run_id = run["id"]
    assert run["status"] == "awaiting_gate_1"
    assert len(run["stages"]) == 18
    assert sum(1 for s in run["stages"] if s["status"] == "completed") == 6

    # Trying to skip straight to Gate 2 must be rejected (HTTP 409)
    skip = client.post(
        f"/api/v1/ai/pipelines/{run_id}/approve",
        headers=admin_headers,
        json={"gate": "gate_2_final_audio"},
    )
    assert skip.status_code == 409

    # Approve Gate 1 with edited lyrics -> runs Phase 2 (WAV + SFX + 6 stems + master) -> pauses at Gate 2
    g1 = client.post(
        f"/api/v1/ai/pipelines/{run_id}/approve",
        headers=admin_headers,
        json={
            "gate": "gate_1_lyrics_arrangement",
            "updated_lyrics": "[Intro]\n[Verse 1]\nCreator edited lyrics verified\n[Chorus]\nLocked for mastering",
            "notes": "Lyrics approved by creator",
        },
    )
    assert g1.status_code == 200, g1.text
    run2 = g1.json()["pipeline"]
    assert run2["status"] == "awaiting_gate_2"
    assert run2["track_id"]
    assert run2["artifacts"]["stems_count"] == 6
    assert run2["artifacts"]["master_url"]

    # Approve Gate 2 -> runs Phase 3 (Storyboard + MP4 + Independent QC + Rights + Release Draft + Marketing)
    g2 = client.post(
        f"/api/v1/ai/pipelines/{run_id}/approve",
        headers=admin_headers,
        json={"gate": "gate_2_final_audio", "notes": "Final audio approved"},
    )
    assert g2.status_code == 200, g2.text
    run3 = g2.json()["pipeline"]
    assert run3["status"] == "awaiting_gate_3"
    assert run3["video_project_id"]
    assert run3["release_id"]
    assert run3["artifacts"]["qc_passed"] is True
    assert run3["artifacts"]["mp4_bytes"] > 1000
    assert sum(1 for s in run3["stages"] if s["status"] == "completed") == 18

    # Approve Gate 3 -> Creator Release Approval completes pipeline cleanly
    g3 = client.post(
        f"/api/v1/ai/pipelines/{run_id}/approve",
        headers=admin_headers,
        json={"gate": "gate_3_creator_release", "notes": "Creator signed off for local ZIP bundle"},
    )
    assert g3.status_code == 200, g3.text
    run4 = g3.json()["pipeline"]
    assert run4["status"] == "completed"
    assert run4["approvals"]["gate_3_creator_release"]["approved"] is True


def test_simple_preview_free_and_import(client: TestClient, admin_headers: dict[str, str]):
    """A free sketch is explicitly instrumental and never deducts credits."""
    before = client.get("/api/v1/auth/me", headers=admin_headers).json()["user"]["credits_balance"]
    created = client.post("/api/v1/studio/generate", headers=admin_headers, json={
        "mode": "song_only", "title": "Everyday user sketch", "duration_sec": 30,
        "prompt": "Original test sketch", "preview_only": True, "vocal_style": "solo",
    })
    assert created.status_code == 201, created.text
    track = created.json()["tracks"][0]
    assert track["generation_source"] == "DEMO_SYNTH_PREVIEW"
    assert track["vocal_style"] == "instrumental"
    assert track["duration_sec"] <= 12
    assert client.get("/api/v1/auth/me", headers=admin_headers).json()["user"]["credits_balance"] == before
    invalid = client.post("/api/v1/studio/generate", headers=admin_headers, json={
        "mode": "song_video", "preview_only": True,
    })
    assert invalid.status_code == 400
    # A new account with no music provider cannot be served a fake full song.
    hdr, _ = _register_user(client, "simple-no-provider@mx13test.com", "StudioPass!123", "Simple User")
    rejected = client.post("/api/v1/studio/generate", headers=hdr, json={
        "title":"Full song", "mode":"song_only","provider_id":"licensed_music_api","require_provider_audio":True
    })
    assert rejected.status_code == 400, rejected.text
    # Use a tiny silent WAV fixture, not a copyrighted recording.
    import wave
    stream = io.BytesIO()
    with wave.open(stream, "wb") as wav:
        wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(8000)
        wav.writeframes(b"\x00\x00"*8000)
    imported = client.post("/api/v1/studio/tracks/import", headers=hdr, files={"file":("my-recording.wav",stream.getvalue(),"audio/wav")})
    assert imported.status_code == 201, imported.text
    recording = imported.json()["track"]
    assert recording["generation_source"] == "USER_UPLOAD"
    audio = client.get(recording["audio_url"], headers=hdr)
    assert audio.status_code == 200 and audio.content[:4] == b"RIFF"
    assert client.get("/api/v1/studio/tracks", headers=hdr).json()["tracks"][0]["id"] == recording["id"]
