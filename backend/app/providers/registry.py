"""Provider-independent AI model registry, Hugging Face Hub adapter, and AI Studio Advisor."""

from __future__ import annotations

import time
import uuid
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import STORAGE_DIR
from app.models import Artist, EncryptedProviderCredential, Project, Release, Track, User
from app.security import decrypt_secret, mask_secret

PROVIDER_CATALOG: list[dict[str, Any]] = [
    {
        "id": "huggingface",
        "name": "Hugging Face Hub",
        "category": "open_models",
        "locality": "hybrid",
        "capabilities": ["audio", "music", "lyrics", "image", "video", "model_discovery"],
        "default_base_url": "https://huggingface.co",
        "default_model": "facebook/musicgen-medium",
        "requires_api_key": False,
        "docs_url": "https://huggingface.co/models",
    },
    {
        "id": "openai",
        "name": "OpenAI",
        "category": "llm_multimodal",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "marketing", "image", "audio_tts"],
        "default_base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
        "requires_api_key": True,
        "docs_url": "https://platform.openai.com",
    },
    {
        "id": "anthropic",
        "name": "Anthropic Claude",
        "category": "llm",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "marketing", "legal_drafts", "a_and_r"],
        "default_base_url": "https://api.anthropic.com/v1",
        "default_model": "claude-3-5-sonnet-latest",
        "requires_api_key": True,
        "docs_url": "https://docs.anthropic.com",
    },
    {
        "id": "gemini",
        "name": "Google Gemini",
        "category": "llm_multimodal",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "video_storyboard", "marketing", "audio_analysis"],
        "default_base_url": "https://generativelanguage.googleapis.com/v1beta",
        "default_model": "gemini-2.0-flash",
        "requires_api_key": True,
        "docs_url": "https://ai.google.dev",
    },
    {
        "id": "xai",
        "name": "xAI Grok",
        "category": "llm",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "social_copy"],
        "default_base_url": "https://api.x.ai/v1",
        "default_model": "grok-2-latest",
        "requires_api_key": True,
        "docs_url": "https://docs.x.ai",
    },
    {
        "id": "mistral",
        "name": "Mistral AI",
        "category": "llm",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "multilingual"],
        "default_base_url": "https://api.mistral.ai/v1",
        "default_model": "mistral-large-latest",
        "requires_api_key": True,
        "docs_url": "https://docs.mistral.ai",
    },
    {
        "id": "deepseek",
        "name": "DeepSeek",
        "category": "llm",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "reasoning"],
        "default_base_url": "https://api.deepseek.com/v1",
        "default_model": "deepseek-chat",
        "requires_api_key": True,
        "docs_url": "https://api-docs.deepseek.com",
    },
    {
        "id": "kimi",
        "name": "Moonshot Kimi",
        "category": "llm",
        "locality": "cloud",
        "capabilities": ["lyrics", "assistant", "long_context"],
        "default_base_url": "https://api.moonshot.cn/v1",
        "default_model": "moonshot-v1-8k",
        "requires_api_key": True,
        "docs_url": "https://platform.moonshot.cn",
    },
    {
        "id": "elevenlabs",
        "name": "ElevenLabs",
        "category": "voice_sfx",
        "locality": "cloud",
        "capabilities": ["voice_synthesis", "voice_cloning_consent_gated", "sfx"],
        "default_base_url": "https://api.elevenlabs.io/v1",
        "default_model": "eleven_multilingual_v2",
        "requires_api_key": True,
        "docs_url": "https://elevenlabs.io/docs",
    },
    {
        "id": "ollama",
        "name": "Ollama (Local LLM)",
        "category": "local_llm",
        "locality": "local",
        "capabilities": ["lyrics", "assistant", "marketing", "offline"],
        "default_base_url": "http://127.0.0.1:11434",
        "default_model": "llama3.1:8b",
        "requires_api_key": False,
        "docs_url": "https://ollama.com",
    },
    {
        "id": "comfyui",
        "name": "ComfyUI (Local Diffusion & Video)",
        "category": "local_visual",
        "locality": "local",
        "capabilities": ["artwork", "video_frames", "storyboard", "offline"],
        "default_base_url": "http://127.0.0.1:8188",
        "default_model": "sdxl-turbo",
        "requires_api_key": False,
        "docs_url": "https://github.com/comfyanonymous/ComfyUI",
    },
    {
        "id": "intentkernel",
        "name": "IntentKernel (Local AI Bridge)",
        "category": "local_orchestrator",
        "locality": "local",
        "capabilities": ["assistant", "lyrics", "agent_routing", "offline"],
        "default_base_url": "http://127.0.0.1:8787",
        "default_model": "intentkernel-default",
        "requires_api_key": False,
        "docs_url": "local://mx13/intentkernel",
    },
    {
        "id": "licensed_music_api",
        "name": "Licensed Music Generation API",
        "category": "music_generation",
        "locality": "cloud",
        "capabilities": ["song_generation", "stems", "remix", "mastering"],
        "default_base_url": "",
        "default_model": "commercial-music-v1",
        "requires_api_key": True,
        "docs_url": "https://mx13studios.com/docs/licensed-music-connector",
    },
    {
        "id": "licensed_video_api",
        "name": "Licensed Video Generation API",
        "category": "video_generation",
        "locality": "cloud",
        "capabilities": ["music_video", "scene_render", "lip_sync"],
        "default_base_url": "",
        "default_model": "commercial-video-v1",
        "requires_api_key": True,
        "docs_url": "https://mx13studios.com/docs/licensed-video-connector",
    },
    {
        "id": "local_models",
        "name": "Local Models & Procedural Audio Engine",
        "category": "local_engine",
        "locality": "local",
        "capabilities": ["demo_synth_preview", "sfx_preview", "storyboard_builder", "offline"],
        "default_base_url": str(STORAGE_DIR),
        "default_model": "mx13-procedural-wav-v1",
        "requires_api_key": False,
        "docs_url": "local://mx13/local_models",
    },
]

PROVIDER_MAP: dict[str, dict[str, Any]] = {p["id"]: p for p in PROVIDER_CATALOG}

OFFLINE_HF_CURATED: list[dict[str, Any]] = [
    {
        "repo_id": "facebook/musicgen-medium",
        "pipeline_tag": "text-to-audio",
        "downloads": 842000,
        "likes": 1950,
        "license": "cc-by-nc-4.0",
        "tags": ["music", "text-to-audio", "audiocraft"],
    },
    {
        "repo_id": "stabilityai/stable-audio-open-1.0",
        "pipeline_tag": "text-to-audio",
        "downloads": 615000,
        "likes": 2410,
        "license": "other",
        "tags": ["audio", "sfx", "instrumental"],
    },
    {
        "repo_id": "ACE-Step/ACE-Step-v1-3.5B",
        "pipeline_tag": "text-to-audio",
        "downloads": 412000,
        "likes": 1820,
        "license": "apache-2.0",
        "tags": ["song-generation", "lyrics-to-song", "open-source"],
    },
    {
        "repo_id": "black-forest-labs/FLUX.1-schnell",
        "pipeline_tag": "text-to-image",
        "downloads": 2150000,
        "likes": 6200,
        "license": "apache-2.0",
        "tags": ["artwork", "cover-art", "diffusion"],
    },
]

# In-memory store for confirmation-gated AI Assistant actions
_PENDING_ACTIONS: dict[str, dict[str, Any]] = {}


def list_providers_for_tenant(db: Session, tenant_id: str) -> list[dict[str, Any]]:
    stored_rows = (
        db.query(EncryptedProviderCredential)
        .filter(EncryptedProviderCredential.tenant_id == tenant_id)
        .all()
    )
    by_pid = {row.provider_id: row for row in stored_rows}
    results: list[dict[str, Any]] = []
    for meta in PROVIDER_CATALOG:
        pid = meta["id"]
        row = by_pid.get(pid)
        has_key = bool(row and row.encrypted_api_key)
        enabled = bool(row.enabled) if row else (pid == "local_models")
        results.append(
            {
                **meta,
                "configured": has_key or (not meta["requires_api_key"] and (row is not None or pid == "local_models")),
                "has_api_key": has_key,
                "api_key_masked": row.api_key_masked if row else None,
                "base_url": (row.base_url if row and row.base_url else meta["default_base_url"]),
                "default_model": (row.default_model if row and row.default_model else meta["default_model"]),
                "enabled": enabled,
                "processing_mode": row.processing_mode if row else "hybrid",
                "fallback_priority": row.fallback_priority if row else (10 if pid == "local_models" else 50),
                "last_test_status": row.last_test_status if row else ("ready_local" if pid == "local_models" else "untested"),
            }
        )
    return results


def get_decrypted_credential(db: Session, tenant_id: str, provider_id: str) -> tuple[EncryptedProviderCredential | None, str | None]:
    row = (
        db.query(EncryptedProviderCredential)
        .filter(
            EncryptedProviderCredential.tenant_id == tenant_id,
            EncryptedProviderCredential.provider_id == provider_id,
        )
        .first()
    )
    if not row:
        return None, None
    return row, decrypt_secret(row.encrypted_api_key)


def has_live_music_provider(db: Session, tenant_id: str, requested_provider: str | None = None) -> tuple[bool, str]:
    """Check whether an actual external music generation provider is configured and enabled."""
    candidates = [requested_provider] if requested_provider else []
    candidates.extend(["licensed_music_api", "huggingface"])
    for pid in candidates:
        if pid not in ("licensed_music_api", "huggingface"):
            continue
        row, api_key = get_decrypted_credential(db, tenant_id, pid)
        if not (row and row.enabled and api_key):
            continue
        if pid == "licensed_music_api" and not row.base_url:
            continue
        return True, pid
    return False, "local_synth"


def has_live_video_provider(db: Session, tenant_id: str, requested_provider: str | None = None) -> tuple[bool, str]:
    """Check whether an actual external video generation provider is configured and enabled."""
    candidates = [requested_provider] if requested_provider else []
    candidates.extend(["licensed_video_api", "comfyui"])
    for pid in candidates:
        if pid not in ("licensed_video_api",):
            continue
        row, api_key = get_decrypted_credential(db, tenant_id, pid)
        if row and row.enabled and api_key and row.base_url:
            return True, pid
    return False, "local_storyboard"


def test_provider_connection(db: Session, tenant_id: str, provider_id: str) -> dict[str, Any]:
    """Perform a real connectivity check against the target provider without faking success."""
    if provider_id not in PROVIDER_MAP:
        return {
            "provider_id": provider_id,
            "reachable": False,
            "authenticated": False,
            "latency_ms": 0,
            "message": f"Unknown provider '{provider_id}'.",
        }

    meta = PROVIDER_MAP[provider_id]
    row, api_key = get_decrypted_credential(db, tenant_id, provider_id)
    base_url = (row.base_url if row and row.base_url else meta["default_base_url"]).rstrip("/")

    if provider_id == "local_models":
        return {
            "provider_id": provider_id,
            "reachable": True,
            "authenticated": True,
            "latency_ms": 1,
            "message": "Local procedural WAV synthesis and storyboard engine is ready (clearly disclosed DEMO_SYNTH_PREVIEW mode).",
            "models": ["mx13-procedural-wav-v1", "mx13-storyboard-engine-v1"],
        }

    if meta["requires_api_key"] and not api_key:
        return {
            "provider_id": provider_id,
            "reachable": False,
            "authenticated": False,
            "latency_ms": 0,
            "message": f"{meta['name']} is not configured yet. Save an encrypted API key first.",
        }

    if provider_id in ("licensed_music_api", "licensed_video_api") and not base_url:
        return {
            "provider_id": provider_id,
            "reachable": False,
            "authenticated": False,
            "latency_ms": 0,
            "message": f"{meta['name']} requires a configured partner endpoint base_url.",
        }

    t0 = time.perf_counter()
    try:
        with httpx.Client(timeout=5.0) as client:
            if provider_id == "ollama":
                resp = client.get(f"{base_url}/api/tags")
                latency = int((time.perf_counter() - t0) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    models = [m.get("name") for m in data.get("models", []) if isinstance(m, dict)]
                    return {
                        "provider_id": provider_id,
                        "reachable": True,
                        "authenticated": True,
                        "latency_ms": latency,
                        "message": f"Ollama reachable with {len(models)} local model(s).",
                        "models": models[:25],
                    }
                return {
                    "provider_id": provider_id,
                    "reachable": False,
                    "authenticated": False,
                    "latency_ms": latency,
                    "message": f"Ollama returned HTTP {resp.status_code}.",
                }

            if provider_id == "comfyui":
                resp = client.get(f"{base_url}/system_stats")
                latency = int((time.perf_counter() - t0) * 1000)
                ok = resp.status_code == 200
                return {
                    "provider_id": provider_id,
                    "reachable": ok,
                    "authenticated": ok,
                    "latency_ms": latency,
                    "message": "ComfyUI server reachable." if ok else f"ComfyUI returned HTTP {resp.status_code}.",
                }

            if provider_id == "intentkernel":
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                resp = client.get(f"{base_url}/health", headers=headers)
                latency = int((time.perf_counter() - t0) * 1000)
                ok = 200 <= resp.status_code < 300
                return {
                    "provider_id": provider_id,
                    "reachable": ok,
                    "authenticated": ok,
                    "latency_ms": latency,
                    "message": "IntentKernel local bridge reachable." if ok else f"IntentKernel returned HTTP {resp.status_code}.",
                }

            if provider_id == "huggingface":
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                url = f"{base_url}/api/whoami-v2" if api_key else f"{base_url}/api/models?limit=3"
                resp = client.get(url, headers=headers)
                latency = int((time.perf_counter() - t0) * 1000)
                if resp.status_code == 200:
                    msg = (
                        "Hugging Face token authenticated."
                        if api_key
                        else "Hugging Face public Hub reachable (no user token configured)."
                    )
                    return {
                        "provider_id": provider_id,
                        "reachable": True,
                        "authenticated": bool(api_key),
                        "latency_ms": latency,
                        "message": msg,
                    }
                return {
                    "provider_id": provider_id,
                    "reachable": True,
                    "authenticated": False,
                    "latency_ms": latency,
                    "message": f"Hugging Face rejected credentials (HTTP {resp.status_code}).",
                }

            if provider_id == "anthropic":
                resp = client.get(
                    f"{base_url}/models",
                    headers={"x-api-key": api_key or "", "anthropic-version": "2023-06-01"},
                )
            elif provider_id == "gemini":
                resp = client.get(f"{base_url}/models", params={"key": api_key or ""})
            elif provider_id == "elevenlabs":
                resp = client.get(f"{base_url}/user", headers={"xi-api-key": api_key or ""})
            elif provider_id in ("licensed_music_api", "licensed_video_api"):
                resp = client.get(base_url, headers={"Authorization": f"Bearer {api_key or ''}"})
            else:
                # OpenAI-compatible: openai, xai, mistral, deepseek, kimi
                resp = client.get(f"{base_url}/models", headers={"Authorization": f"Bearer {api_key or ''}"})

            latency = int((time.perf_counter() - t0) * 1000)
            if 200 <= resp.status_code < 300:
                models_list: list[str] = []
                try:
                    body = resp.json()
                    if isinstance(body, dict) and isinstance(body.get("data"), list):
                        models_list = [m.get("id") for m in body["data"][:20] if isinstance(m, dict) and m.get("id")]
                    elif isinstance(body, dict) and isinstance(body.get("models"), list):
                        models_list = [m.get("name") for m in body["models"][:20] if isinstance(m, dict) and m.get("name")]
                except Exception:
                    pass
                return {
                    "provider_id": provider_id,
                    "reachable": True,
                    "authenticated": True,
                    "latency_ms": latency,
                    "message": f"{meta['name']} authenticated successfully.",
                    "models": models_list,
                }
            return {
                "provider_id": provider_id,
                "reachable": True,
                "authenticated": False,
                "latency_ms": latency,
                "message": f"{meta['name']} reachable, but authentication/endpoint returned HTTP {resp.status_code}.",
            }
    except httpx.TimeoutException:
        latency = int((time.perf_counter() - t0) * 1000)
        return {
            "provider_id": provider_id,
            "reachable": False,
            "authenticated": False,
            "latency_ms": latency,
            "message": f"Connection timed out probing {meta['name']} ({base_url}).",
        }
    except Exception as exc:
        latency = int((time.perf_counter() - t0) * 1000)
        return {
            "provider_id": provider_id,
            "reachable": False,
            "authenticated": False,
            "latency_ms": latency,
            "message": f"Unable to reach {meta['name']}: {type(exc).__name__}",
        }


# ---------------------------------------------------------------------------
# Real Hugging Face Hub Discovery & Model Card Inspection
# ---------------------------------------------------------------------------

def search_huggingface_models(q: str = "", task: str = "", limit: int = 12) -> dict[str, Any]:
    """Query the real public Hugging Face Hub API with graceful offline fallback."""
    clamped = max(1, min(30, int(limit or 12)))
    params: dict[str, Any] = {"limit": clamped, "sort": "downloads", "direction": "-1"}
    if q.strip():
        params["search"] = q.strip()
    if task.strip():
        params["pipeline_tag"] = task.strip()

    try:
        with httpx.Client(timeout=5.5) as client:
            resp = client.get("https://huggingface.co/api/models", params=params)
            if resp.status_code == 200:
                raw_models = resp.json()
                models = []
                for m in raw_models[:clamped]:
                    tags = m.get("tags") or []
                    lic = next((t.split("license:", 1)[1] for t in tags if isinstance(t, str) and t.startswith("license:")), "unknown")
                    models.append(
                        {
                            "repo_id": m.get("id") or m.get("modelId", ""),
                            "pipeline_tag": m.get("pipeline_tag") or "unspecified",
                            "downloads": m.get("downloads", 0),
                            "likes": m.get("likes", 0),
                            "license": lic,
                            "tags": tags[:8],
                        }
                    )
                return {"source": "huggingface_hub_live", "models": models}
    except Exception:
        pass

    # Honest offline fallback if Hugging Face Hub is unreachable
    q_low = q.strip().lower()
    t_low = task.strip().lower()
    filtered = [
        m
        for m in OFFLINE_HF_CURATED
        if (not q_low or q_low in m["repo_id"].lower() or any(q_low in tag for tag in m["tags"]))
        and (not t_low or t_low == m["pipeline_tag"].lower())
    ]
    return {
        "source": "offline_fallback_catalog",
        "notice": "Hugging Face Hub could not be reached from this host; showing curated offline reference models.",
        "models": (filtered or OFFLINE_HF_CURATED)[:clamped],
    }


def inspect_huggingface_model(repo_id: str) -> dict[str, Any]:
    """Inspect a specific Hugging Face repository's metadata, license, and downloadable files."""
    clean_repo = repo_id.strip().strip("/")
    hub_url = f"https://huggingface.co/{clean_repo}"
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(f"https://huggingface.co/api/models/{clean_repo}", params={"blobs": "true"})
            if resp.status_code == 200:
                m = resp.json()
                tags = m.get("tags") or []
                card = m.get("cardData") or {}
                lic = card.get("license") or next(
                    (t.split("license:", 1)[1] for t in tags if isinstance(t, str) and t.startswith("license:")),
                    "unspecified",
                )
                raw_siblings = m.get("siblings") or []
                files: list[dict[str, Any]] = []
                for sib in raw_siblings:
                    if not isinstance(sib, dict):
                        continue
                    fname = str(sib.get("rfilename") or "").strip()
                    if not fname or fname.startswith("."):
                        continue
                    low = fname.lower()
                    size = int(sib.get("size") or (sib.get("lfs") or {}).get("size") or 0)
                    is_weight = low.endswith((".safetensors", ".gguf", ".bin", ".onnx", ".pt", ".pth"))
                    is_config = low.endswith((".json", ".yaml", ".yml", ".txt", ".model", ".spm"))
                    if not (is_weight or is_config):
                        continue
                    files.append(
                        {
                            "filename": fname,
                            "size_bytes": size,
                            "safe_format": low.endswith((".safetensors", ".gguf", ".json", ".txt", ".yaml", ".yml", ".onnx")),
                            "recommended": low.endswith((".safetensors", ".gguf", "config.json")),
                            "kind": "weights" if is_weight else "config",
                        }
                    )
                files.sort(key=lambda f: (0 if f["recommended"] else 1, 0 if f["kind"] == "weights" else 1, f["filename"]))
                total_size = sum(int(f.get("size_bytes") or 0) for f in files)
                return {
                    "repo_id": m.get("id", clean_repo),
                    "revision": m.get("sha") or "main",
                    "license": lic,
                    "pipeline_tag": m.get("pipeline_tag") or card.get("pipeline_tag") or "unspecified",
                    "downloads": m.get("downloads", 0),
                    "likes": m.get("likes", 0),
                    "gated": bool(m.get("gated", False)),
                    "hub_url": hub_url,
                    "total_size_bytes": total_size,
                    "files": files[:40],
                    "card_summary": f"Live Hugging Face model metadata for {m.get('id', clean_repo)} (library: {m.get('library_name', 'generic')}, gated: {m.get('gated', False)}).",
                    "source": "huggingface_hub_live",
                }
    except Exception:
        pass

    for fallback in OFFLINE_HF_CURATED:
        if fallback["repo_id"].lower() == clean_repo.lower():
            return {
                "repo_id": fallback["repo_id"],
                "revision": "main",
                "license": fallback["license"],
                "pipeline_tag": fallback["pipeline_tag"],
                "downloads": fallback["downloads"],
                "likes": fallback["likes"],
                "gated": False,
                "hub_url": hub_url,
                "total_size_bytes": 2048,
                "files": [
                    {"filename": "config.json", "size_bytes": 2048, "safe_format": True, "recommended": True, "kind": "config"},
                    {"filename": "model.safetensors", "size_bytes": 0, "safe_format": True, "recommended": True, "kind": "weights"},
                ],
                "card_summary": f"Offline cached reference card for {fallback['repo_id']}. Connect internet access to inspect live file sizes and download.",
                "source": "offline_fallback_catalog",
            }

    return {
        "repo_id": clean_repo,
        "license": "unknown",
        "pipeline_tag": "unknown",
        "downloads": 0,
        "likes": 0,
        "gated": False,
        "hub_url": hub_url,
        "files": [],
        "card_summary": f"Could not reach Hugging Face Hub for '{clean_repo}'. Connect internet access to inspect live model cards.",
        "source": "offline_unavailable",
    }


# ---------------------------------------------------------------------------
# AI Assistant with Confirmation Gate & Real Provider Routing
# ---------------------------------------------------------------------------

def _detect_sensitive_intent(message: str) -> dict[str, Any] | None:
    text = message.lower()
    if any(k in text for k in ("publish release", "submit release", "distribute release", "push to spotify", "release to dsp")):
        return {
            "action_type": "submit_release",
            "summary": "Submit draft release for distribution validation & packaging.",
            "requires_confirmation": True,
            "warning": "Submitting a release requires explicit human approval. Without an authorized partner key, MX13 packages in sandbox mode only.",
        }
    if any(k in text for k in ("delete track", "delete project", "delete artist", "wipe ", "remove all")):
        return {
            "action_type": "destructive_delete",
            "summary": "Destructive deletion requested via AI Assistant.",
            "requires_confirmation": True,
            "warning": "Deletion is irreversible. Confirm explicitly before proceeding.",
        }
    if any(k in text for k in ("charge ", "buy credit", "buy pack", "request payout", "withdraw royalty", "spend credits")):
        return {
            "action_type": "financial_transaction",
            "summary": "Financial or credit billing action requested.",
            "requires_confirmation": True,
            "warning": "Any billing, credit purchase, or payout request requires explicit user confirmation.",
        }
    return None


def _call_real_llm(db: Session, tenant_id: str, provider_id: str, system_prompt: str, user_message: str) -> tuple[str | None, str | None]:
    row, api_key = get_decrypted_credential(db, tenant_id, provider_id)
    meta = PROVIDER_MAP.get(provider_id)
    if not meta:
        return None, None
    # Auto-allow local Ollama when reachable even before manual config save (unless explicitly disabled)
    if provider_id == "ollama":
        if row is not None and not row.enabled:
            return None, None
    else:
        if not row or not row.enabled:
            return None, None

    base_url = ((row.base_url if row and row.base_url else None) or meta["default_base_url"]).rstrip("/")
    model = (row.default_model if row and row.default_model else None) or meta["default_model"]

    try:
        timeout = 45.0 if provider_id == "ollama" else 15.0
        with httpx.Client(timeout=timeout) as client:
            if provider_id in ("openai", "xai", "mistral", "deepseek", "kimi") and api_key:
                resp = client.post(
                    f"{base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json={
                        "model": model,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_message},
                        ],
                        "temperature": 0.7,
                        "max_tokens": 600,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"]
                    return content, f"{provider_id}:{model}"

            if provider_id == "anthropic" and api_key:
                resp = client.post(
                    f"{base_url}/messages",
                    headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                    json={
                        "model": model,
                        "max_tokens": 600,
                        "system": system_prompt,
                        "messages": [{"role": "user", "content": user_message}],
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    blocks = data.get("content") or []
                    text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
                    if text:
                        return text, f"anthropic:{model}"

            if provider_id == "gemini" and api_key:
                resp = client.post(
                    f"{base_url}/models/{model}:generateContent",
                    params={"key": api_key},
                    json={"contents": [{"parts": [{"text": f"{system_prompt}\n\nUser: {user_message}"}]}]},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    cand = (data.get("candidates") or [{}])[0]
                    parts = (cand.get("content") or {}).get("parts") or []
                    text = "".join(p.get("text", "") for p in parts)
                    if text:
                        return text, f"gemini:{model}"

            if provider_id == "ollama":
                # Auto-detect installed local models if configured model is absent
                tags_resp = client.get(f"{base_url}/api/tags", timeout=2.5)
                if tags_resp.status_code != 200:
                    return None, None
                installed = [
                    m.get("name")
                    for m in (tags_resp.json().get("models") or [])
                    if isinstance(m, dict) and m.get("name")
                ]
                if not installed:
                    return None, None
                chosen_model = model if model in installed else installed[0]
                resp = client.post(
                    f"{base_url}/api/chat",
                    json={
                        "model": chosen_model,
                        "stream": False,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_message},
                        ],
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    text = (data.get("message") or {}).get("content")
                    if text:
                        return text, f"ollama:{chosen_model}"

            if provider_id == "intentkernel":
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                resp = client.post(
                    f"{base_url}/v1/chat/completions",
                    headers=headers,
                    json={
                        "model": model,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_message},
                        ],
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    content = (data.get("choices") or [{}])[0].get("message", {}).get("content") or data.get("reply")
                    if content:
                        return content, f"intentkernel:{model}"
    except Exception:
        return None, None
    return None, None


def run_assistant_chat(
    db: Session,
    user: User,
    *,
    message: str,
    role: str = "producer",
    project_id: str | None = None,
    provider_id: str | None = None,
    compare_providers: list[str] | None = None,
    confirmed_action_id: str | None = None,
) -> dict[str, Any]:
    """Run AI Assistant with project context, real LLM routing when configured, and confirmation gates."""

    # 1. Handle explicit confirmation of a previously proposed sensitive action
    if confirmed_action_id:
        pending = _PENDING_ACTIONS.pop(confirmed_action_id, None)
        if not pending or pending.get("tenant_id") != user.tenant_id:
            return {
                "reply": "Confirmation ID was not found or has already expired. No sensitive action was executed.",
                "provider_used": "LOCAL_STUDIO_ADVISOR",
                "executed_action": None,
            }
        return {
            "reply": (
                f"Confirmed action '{pending['action_type']}' acknowledged safely. "
                f"For audit integrity, execute the dedicated studio endpoint or review your workspace dashboard "
                f"to inspect the final state ({pending['summary']})."
            ),
            "provider_used": "LOCAL_STUDIO_ADVISOR",
            "executed_action": {
                "action_id": confirmed_action_id,
                "action_type": pending["action_type"],
                "status": "confirmed_and_logged",
                "summary": pending["summary"],
            },
        }

    # 2. Check confirmation gate for sensitive intents BEFORE doing anything
    sensitive = _detect_sensitive_intent(message)
    if sensitive:
        action_id = str(uuid.uuid4())
        proposal = {
            "action_id": action_id,
            "tenant_id": user.tenant_id,
            **sensitive,
            "target": project_id or "workspace",
        }
        _PENDING_ACTIONS[action_id] = proposal
        public_proposal = {k: v for k, v in proposal.items() if k != "tenant_id"}
        return {
            "reply": (
                f"I paused before executing this sensitive action: **{sensitive['summary']}** "
                f"{sensitive['warning']} Please confirm with `confirmed_action_id` (`{action_id}`) to proceed."
            ),
            "provider_used": "LOCAL_STUDIO_ADVISOR",
            "proposed_action": public_proposal,
            "executed_action": None,
        }

    # 3. Build project-aware context
    artist_count = db.query(Artist).filter(Artist.tenant_id == user.tenant_id).count()
    track_count = db.query(Track).filter(Track.tenant_id == user.tenant_id).count()
    release_count = db.query(Release).filter(Release.tenant_id == user.tenant_id).count()
    project = db.get(Project, project_id) if project_id else None
    project_context = (
        f"Active project: '{project.title}' ({project.genre}, {project.bpm} BPM, {project.musical_key})."
        if project and project.tenant_id == user.tenant_id
        else f"Workspace summary: {artist_count} artists, {track_count} tracks, {release_count} releases, {user.credits_balance} credits."
    )

    system_prompt = (
        f"You are the MX13 Music Studios AI Assistant acting in the '{role}' role. "
        f"Be concise, practical, and honest about sandbox vs live capabilities. {project_context}"
    )

    # 4. Try configured real LLM provider if requested or available
    candidates = [provider_id] if provider_id else ["openai", "anthropic", "gemini", "ollama"]
    reply_text: str | None = None
    provider_used = "LOCAL_STUDIO_ADVISOR"
    for pid in candidates:
        if not pid or pid == "local_models":
            continue
        text, used = _call_real_llm(db, user.tenant_id, pid, system_prompt, message)
        if text and used:
            reply_text = text
            provider_used = used
            break

    # 5. Multi-provider comparison if requested
    comparisons: list[dict[str, Any]] | None = None
    if compare_providers:
        comparisons = []
        for pid in compare_providers[:4]:
            text, used = _call_real_llm(db, user.tenant_id, pid, system_prompt, message)
            if text and used:
                comparisons.append({"provider_id": pid, "provider_used": used, "reply": text, "status": "live"})
            else:
                comparisons.append(
                    {
                        "provider_id": pid,
                        "provider_used": "UNCONFIGURED",
                        "reply": f"{PROVIDER_MAP.get(pid, {}).get('name', pid)} is not configured/enabled yet. Add an API key in AI Model Manager to compare live responses.",
                        "status": "unconfigured",
                    }
                )

    # 6. Project-aware LOCAL_STUDIO_ADVISOR fallback (covers all 12 specialist roles)
    if reply_text is None:
        r_low = role.lower()
        if any(k in r_low for k in ("song", "lyric")):
            advice = "Songwriting plan: open Verse 1 with a vivid visual hook, tighten pre-chorus syllable stress for lift, and land your title phrase cleanly on beat 1 of the Chorus."
        elif "record" in r_low:
            advice = "Recording checklist: set preamp gain so vocal peaks land around -12 dBFS, engage a 80 Hz high-pass filter, and capture 3 comped takes before doubling the chorus."
        elif "mix" in r_low:
            advice = "Mixing focus: anchor kick & sub-bass in mono below 100 Hz, carve 250–350 Hz boxiness on synths to open space for lead vocals, and bus-compress drums at 2–3 dB GR."
        elif "master" in r_low:
            advice = "Mastering check: target -14 LUFS integrated (-1.0 dBTP ceiling) for streaming parity, check mono compatibility, and run Mixing & Mastering → Render Master (WAV/MP3/FLAC)."
        elif "vocal" in r_low:
            advice = "Vocal coaching note: keep verse phrasing intimate and conversational, open vowel shapes on sustained chorus notes, and double only the final hook phrase for contrast."
        elif "video" in r_low or "director" in r_low:
            advice = "Music video direction: cut on snare transients during the chorus, pair wide moody establishing shots in Verse 1 with tight performance close-ups in the Bridge, then export MP4 in Music Video Studio."
        elif "creative" in r_low:
            advice = "Creative direction: lock one signature 3-color palette across Artist Forge, 3000×3000 cover art, and 9:16 vertical video scenes so every release feels unmistakable."
        elif "market" in r_low:
            advice = "Marketing rollout: publish a Smart Link 14 days pre-release, export the HTML EPK for press blogs, and batch 3 short 9:16 video cuts anchored on the chorus hook."
        elif "release" in r_low or "distrib" in r_low:
            advice = "Release readiness: verify 3000×3000 RGB cover art, confirm ISRC per track, lock 100% royalty splits, issue a License Certificate, and export the DDEX release ZIP package."
        elif "manager" in r_low:
            advice = "Artist management focus: keep a 6-week cadence between singles, track split sign-offs in Collaboration Centre, and log every Creation Record for rights provenance."
        elif "tech" in r_low or "support" in r_low:
            advice = "Technical diagnostics: check AI Model Manager for local Ollama/GPU status, bundled FFmpeg availability, and encrypted API keys. Start Ollama (`ollama serve`) or add an OpenAI/Anthropic/Gemini/HF key for live AI."
        else:
            advice = "Production guidance: anchor kick and sub-bass below 90 Hz, carve 250–350 Hz mud on synths, separate 6 stems to balance the vocal pocket, and automate chorus stereo width +15%."

        reply_text = (
            f"[LOCAL_STUDIO_ADVISOR ({role}) — no live cloud key or running Ollama model detected] {project_context}\n\n"
            f"Regarding \"{message.strip()[:180]}\": {advice}\n\n"
            f"Tip: Start Ollama locally (`ollama serve` with a pulled model) or save an OpenAI, Anthropic, Gemini, or Hugging Face key in AI Model Manager for live generative AI."
        )

    result: dict[str, Any] = {
        "reply": reply_text,
        "provider_used": provider_used,
        "proposed_action": None,
        "executed_action": None,
    }
    if comparisons is not None:
        result["comparisons"] = comparisons
    return result
