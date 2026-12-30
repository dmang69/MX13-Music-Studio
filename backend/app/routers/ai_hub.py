"""AI Model Manager, Encrypted Provider Credentials, Hugging Face Hub, Cost Estimator & AI Assistant."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EncryptedProviderCredential, ProductionPipelineRun, Tenant, User
from app.providers import hf_verified_downloads as hf_downloads
from app.providers.hf_downloads import (
    InsufficientDiskSpaceError,
    delete_or_cancel_hf_download,
    list_hf_downloads,
    pause_hf_download,
    resume_hf_download,
    start_hf_download,
)
from app.providers.pipeline_orchestrator import (
    AGENT_CATALOG,
    approve_gate3_release,
    create_and_run_phase1,
    execute_phase2_audio,
    execute_phase3_video_qc_release,
)
from app.providers.registry import (
    PROVIDER_MAP,
    inspect_huggingface_model,
    list_providers_for_tenant,
    run_assistant_chat,
    search_huggingface_models,
    test_provider_connection,
)
from app.security import assert_tenant_access, encrypt_secret, get_current_user, mask_secret, record_audit

router = APIRouter(prefix="/ai", tags=["AI Model Manager & Assistant"])


class ProviderConfigRequest(BaseModel):
    api_key: str | None = None
    base_url: str | None = None
    default_model: str | None = None
    enabled: bool | None = None
    processing_mode: str | None = None
    fallback_priority: int | None = None


class CostEstimateRequest(BaseModel):
    mode: str = "song_video"  # song_video | song_only | video_only | artwork | voice | assistant
    batch_count: int = Field(default=1, ge=1, le=10)
    duration_sec: int = Field(default=180, ge=5, le=600)
    provider_id: str = "local_models"
    quality: str = "studio"


class HfDownloadRequest(BaseModel):
    repo_id: str = Field(..., min_length=3, max_length=200)
    filename: str = Field(..., min_length=1, max_length=260)
    expected_size_bytes: int = Field(default=0, ge=0)
    revision: str | None = None
    license_name: str | None = None
    dry_run: bool = False


class HfActivateRequest(BaseModel):
    repo_id: str = Field(..., min_length=3, max_length=200)


class AssistantChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    role: str = "producer"
    project_id: str | None = None
    provider_id: str | None = None
    compare_providers: list[str] | None = None
    confirmed_action_id: str | None = None


@router.get("/providers")
def get_providers(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tenant = db.get(Tenant, user.tenant_id)
    providers = list_providers_for_tenant(db, user.tenant_id)
    return {
        "providers": providers,
        "processing_mode": tenant.processing_mode if tenant else "hybrid",
    }


@router.post("/providers/{provider_id}/config")
def configure_provider(
    provider_id: str,
    payload: ProviderConfigRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if provider_id not in PROVIDER_MAP:
        raise HTTPException(status_code=404, detail=f"Unknown AI provider '{provider_id}'.")

    row = (
        db.query(EncryptedProviderCredential)
        .filter(
            EncryptedProviderCredential.tenant_id == user.tenant_id,
            EncryptedProviderCredential.provider_id == provider_id,
        )
        .first()
    )
    if row is None:
        row = EncryptedProviderCredential(
            tenant_id=user.tenant_id,
            provider_id=provider_id,
        )
        db.add(row)

    if payload.api_key is not None:
        clean_key = payload.api_key.strip()
        if clean_key:
            row.encrypted_api_key = encrypt_secret(clean_key)
            row.api_key_masked = mask_secret(clean_key)
        else:
            row.encrypted_api_key = None
            row.api_key_masked = None

    if payload.base_url is not None:
        row.base_url = payload.base_url.strip()
    if payload.default_model is not None:
        row.default_model = payload.default_model.strip()
    if payload.enabled is not None:
        row.enabled = payload.enabled
    if payload.processing_mode is not None:
        row.processing_mode = payload.processing_mode.strip().lower()
        tenant = db.get(Tenant, user.tenant_id)
        if tenant:
            tenant.processing_mode = row.processing_mode
    if payload.fallback_priority is not None:
        row.fallback_priority = payload.fallback_priority

    record_audit(
        db,
        action="ai.provider_config_update",
        resource_type="provider_credential",
        resource_id=provider_id,
        user=user,
        details={
            "provider_id": provider_id,
            "api_key_updated": payload.api_key is not None,
            "enabled": row.enabled,
            "processing_mode": row.processing_mode,
        },
        request=request,
    )
    db.commit()

    updated = next(p for p in list_providers_for_tenant(db, user.tenant_id) if p["id"] == provider_id)
    return {"provider": updated}


@router.post("/providers/{provider_id}/test")
def test_provider(
    provider_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if provider_id not in PROVIDER_MAP:
        raise HTTPException(status_code=404, detail=f"Unknown AI provider '{provider_id}'.")

    result = test_provider_connection(db, user.tenant_id, provider_id)

    row = (
        db.query(EncryptedProviderCredential)
        .filter(
            EncryptedProviderCredential.tenant_id == user.tenant_id,
            EncryptedProviderCredential.provider_id == provider_id,
        )
        .first()
    )
    if row is not None:
        row.last_tested_at = datetime.now(timezone.utc)
        row.last_test_status = "authenticated" if result.get("authenticated") else (
            "reachable" if result.get("reachable") else "unreachable"
        )
        db.commit()

    record_audit(
        db,
        action="ai.provider_test",
        resource_type="provider_credential",
        resource_id=provider_id,
        user=user,
        details={"reachable": result.get("reachable"), "authenticated": result.get("authenticated")},
        request=request,
    )
    db.commit()
    return result


# ---------------------------------------------------------------------------
# 18-Agent Production Pipeline & Creator Approval Gates
# ---------------------------------------------------------------------------

class PipelineCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    prompt: str = ""
    style_prompt: str = ""
    negative_prompt: str = ""
    lyrics: str = ""
    artist_id: str | None = None
    genre: str = "Alternative Rock"
    subgenre: str = ""
    bpm: int = Field(default=120, ge=40, le=220)
    musical_key: str = "D Minor"
    time_signature: str = "4/4"
    mood: str = "Gritty Honest Drive"
    vocal_gender: str = "auto"
    vocal_style: str = "raspy_rock"
    vocal_effect: str = "studio_clean"
    language: str = "en"
    instruments: list[str] = Field(default_factory=list)
    structure: list[str] = Field(default_factory=list)
    duration_sec: int = Field(default=12, ge=4, le=240)
    explicit: bool = False
    aspect_ratio: str = "16:9"


class PipelineApproveGateRequest(BaseModel):
    gate: str = Field(..., pattern="^(gate_1_lyrics_arrangement|gate_2_final_audio|gate_3_creator_release)$")
    notes: str = ""
    updated_lyrics: str | None = None
    updated_style_prompt: str | None = None
    updated_bpm: int | None = None
    updated_key: str | None = None


@router.get("/agents")
def list_specialist_agents(user: User = Depends(get_current_user)):
    return {"agents": AGENT_CATALOG, "count": len(AGENT_CATALOG)}


@router.get("/pipelines")
def list_pipeline_runs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(ProductionPipelineRun)
        .filter(ProductionPipelineRun.tenant_id == user.tenant_id)
        .order_by(ProductionPipelineRun.created_at.desc())
        .limit(30)
        .all()
    )
    return {"pipelines": [r.to_dict() for r in rows]}


@router.post("/pipelines", status_code=201)
def create_pipeline_run(
    payload: PipelineCreateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = create_and_run_phase1(
        db,
        user,
        title=payload.title,
        prompt=payload.prompt,
        style_prompt=payload.style_prompt,
        negative_prompt=payload.negative_prompt,
        lyrics=payload.lyrics,
        artist_id=payload.artist_id,
        genre=payload.genre,
        subgenre=payload.subgenre,
        bpm=payload.bpm,
        musical_key=payload.musical_key,
        time_signature=payload.time_signature,
        mood=payload.mood,
        vocal_gender=payload.vocal_gender,
        vocal_style=payload.vocal_style,
        vocal_effect=payload.vocal_effect,
        language=payload.language,
        instruments=payload.instruments or None,
        structure=payload.structure or None,
        duration_sec=payload.duration_sec,
        explicit=payload.explicit,
        aspect_ratio=payload.aspect_ratio,
    )
    record_audit(
        db,
        action="ai.pipeline_create",
        resource_type="pipeline_run",
        resource_id=run.id,
        user=user,
        details={"title": run.title, "status": run.status},
        request=request,
    )
    db.commit()
    return {"pipeline": run.to_dict()}


@router.get("/pipelines/{run_id}")
def get_pipeline_run(
    run_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = db.get(ProductionPipelineRun, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Pipeline run not found.")
    assert_tenant_access(run.tenant_id, user)
    return {"pipeline": run.to_dict()}


@router.post("/pipelines/{run_id}/approve")
def approve_pipeline_gate(
    run_id: str,
    payload: PipelineApproveGateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = db.get(ProductionPipelineRun, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Pipeline run not found.")
    assert_tenant_access(run.tenant_id, user)

    if payload.gate == "gate_1_lyrics_arrangement":
        if run.status != "awaiting_gate_1":
            raise HTTPException(status_code=409, detail=f"Pipeline is '{run.status}', not awaiting Gate 1.")
        run = execute_phase2_audio(
            db,
            user,
            run,
            notes=payload.notes,
            updated_lyrics=payload.updated_lyrics,
            updated_style_prompt=payload.updated_style_prompt,
            updated_bpm=payload.updated_bpm,
            updated_key=payload.updated_key,
        )
    elif payload.gate == "gate_2_final_audio":
        if run.status != "awaiting_gate_2":
            raise HTTPException(status_code=409, detail=f"Pipeline is '{run.status}', not awaiting Gate 2.")
        run = execute_phase3_video_qc_release(db, user, run, notes=payload.notes)
    elif payload.gate == "gate_3_creator_release":
        if run.status != "awaiting_gate_3":
            raise HTTPException(status_code=409, detail=f"Pipeline is '{run.status}', not awaiting Gate 3.")
        run = approve_gate3_release(db, run, notes=payload.notes)

    record_audit(
        db,
        action=f"ai.pipeline_{payload.gate}",
        resource_type="pipeline_run",
        resource_id=run.id,
        user=user,
        details={"gate": payload.gate, "new_status": run.status},
        request=request,
    )
    db.commit()
    return {"pipeline": run.to_dict()}


@router.get("/huggingface/search")
def huggingface_search(
    q: str = "",
    task: str = "",
    limit: int = 12,
    _user: User = Depends(get_current_user),
):
    return search_huggingface_models(q=q, task=task, limit=limit)


@router.get("/huggingface/model/{repo_id:path}")
def huggingface_model_card(
    repo_id: str,
    _user: User = Depends(get_current_user),
):
    return inspect_huggingface_model(repo_id)


@router.post("/huggingface/download", status_code=201)
def huggingface_download_model(
    payload: HfDownloadRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        rec = start_hf_download(
            db,
            user.tenant_id,
            repo_id=payload.repo_id,
            filename=payload.filename,
            expected_size_bytes=payload.expected_size_bytes,
            revision=payload.revision,
            license_name=payload.license_name,
            dry_run=payload.dry_run,
        )
    except InsufficientDiskSpaceError as exc:
        raise HTTPException(status_code=507, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    record_audit(
        db,
        action="ai.huggingface_download",
        resource_type="hf_model",
        resource_id=f"{payload.repo_id}/{payload.filename}",
        user=user,
        details={"download_id": rec["id"], "dry_run": payload.dry_run},
        request=request,
    )
    db.commit()
    return {"download": rec}


@router.post("/huggingface/downloads/{download_id}/pause")
def huggingface_pause_download(
    download_id: str,
    user: User = Depends(get_current_user),
):
    try:
        rec = pause_hf_download(user.tenant_id, download_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"download": rec}


@router.post("/huggingface/downloads/{download_id}/resume")
def huggingface_resume_download(
    download_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        rec = resume_hf_download(db, user.tenant_id, download_id)
    except InsufficientDiskSpaceError as exc:
        raise HTTPException(status_code=507, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"download": rec}


@router.get("/huggingface/downloads")
def huggingface_list_downloads(user: User = Depends(get_current_user)):
    return {"downloads": list_hf_downloads(user.tenant_id)}


@router.delete("/huggingface/downloads/{download_id}")
def huggingface_delete_download(
    download_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        res = delete_or_cancel_hf_download(user.tenant_id, download_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    record_audit(
        db,
        action="ai.huggingface_download_delete",
        resource_type="hf_model",
        resource_id=download_id,
        user=user,
        request=request,
    )
    db.commit()
    return res


@router.post("/huggingface/activate")
def huggingface_activate_model(
    payload: HfActivateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clean_repo = payload.repo_id.strip().strip("/")
    if "/" not in clean_repo or ".." in clean_repo:
        raise HTTPException(status_code=400, detail="Invalid Hugging Face repository ID.")
    row = (
        db.query(EncryptedProviderCredential)
        .filter(
            EncryptedProviderCredential.tenant_id == user.tenant_id,
            EncryptedProviderCredential.provider_id == "huggingface",
        )
        .first()
    )
    if row is None:
        row = EncryptedProviderCredential(
            tenant_id=user.tenant_id,
            provider_id="huggingface",
            base_url="https://huggingface.co",
        )
        db.add(row)
    row.default_model = clean_repo
    row.enabled = True
    record_audit(
        db,
        action="ai.huggingface_activate_model",
        resource_type="provider_credential",
        resource_id="huggingface",
        user=user,
        details={"default_model": clean_repo},
        request=request,
    )
    db.commit()
    updated = next(p for p in list_providers_for_tenant(db, user.tenant_id) if p["id"] == "huggingface")
    return {"provider": updated, "activated_model": clean_repo}


class HubDownloadRequest(BaseModel):
    repo_id: str = Field(min_length=3, max_length=194)
    revision: str = Field(min_length=40, max_length=40)


def require_desktop_downloads() -> None:
    if not hf_downloads.enabled():
        raise HTTPException(status_code=403, detail="Local model downloads are only enabled on the desktop.")


@router.get("/huggingface/verified-downloads")
def get_hub_downloads(user: User = Depends(get_current_user)):
    if not hf_downloads.enabled():
        return {"enabled": False, "jobs": [], "installed": []}
    tenant = str(user.tenant_id)
    return {"enabled": True, "jobs": hf_downloads.jobs(tenant), "installed": hf_downloads.installed(tenant)}


@router.get("/huggingface/verified-download-plan")
def get_hub_download_plan(repo_id: str, _user: User = Depends(get_current_user)):
    require_desktop_downloads()
    try:
        return hf_downloads.plan(repo_id)
    except hf_downloads.HubError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/huggingface/verified-downloads", status_code=202)
def create_hub_download(payload: HubDownloadRequest, user: User = Depends(get_current_user)):
    require_desktop_downloads()
    try:
        return hf_downloads.start(str(user.tenant_id), payload.repo_id, payload.revision)
    except hf_downloads.HubError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/huggingface/verified-downloads/{job_id}/cancel")
def cancel_hub_download(job_id: str, user: User = Depends(get_current_user)):
    require_desktop_downloads()
    job = hf_downloads.cancel(str(user.tenant_id), job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Download not found.")
    return job


@router.post("/estimate-cost")
def estimate_cost(payload: CostEstimateRequest, _user: User = Depends(get_current_user)):
    base_map = {
        "song_video": 8,
        "song_only": 5,
        "video_only": 4,
        "artwork": 2,
        "voice": 3,
        "assistant": 1,
    }
    base_credits = base_map.get(payload.mode.lower(), 5)
    duration_factor = 1.0 if payload.duration_sec <= 180 else round(payload.duration_sec / 180.0, 2)
    quality_mult = 1.25 if payload.quality.lower() in ("master", "4k", "ultra") else 1.0
    local_discount = 0.0 if payload.provider_id in ("ollama", "comfyui", "intentkernel") else 1.0

    est_credits = int(round(base_credits * payload.batch_count * duration_factor * quality_mult * local_discount))
    est_cad = round(est_credits * 0.029, 2)
    return {
        "estimated_credits": est_credits,
        "estimated_cad": est_cad,
        "breakdown": {
            "mode": payload.mode,
            "provider_id": payload.provider_id,
            "base_credits": base_credits,
            "batch_count": payload.batch_count,
            "duration_factor": duration_factor,
            "quality_multiplier": quality_mult,
            "local_zero_credit_mode": local_discount == 0.0,
        },
    }


@router.post("/assistant/chat")
def assistant_chat(
    payload: AssistantChatRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = run_assistant_chat(
        db,
        user,
        message=payload.message,
        role=payload.role,
        project_id=payload.project_id,
        provider_id=payload.provider_id,
        compare_providers=payload.compare_providers,
        confirmed_action_id=payload.confirmed_action_id,
    )
    record_audit(
        db,
        action="ai.assistant_chat",
        resource_type="assistant",
        resource_id=payload.project_id,
        user=user,
        details={
            "role": payload.role,
            "provider_used": result.get("provider_used"),
            "proposed_action": bool(result.get("proposed_action")),
            "executed_action": bool(result.get("executed_action")),
        },
        request=request,
    )
    db.commit()
    return result


# ---------------------------------------------------------------------------
# 18-Agent Production Pipeline & Creator Approval Gates
# ---------------------------------------------------------------------------

class PipelineCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    prompt: str = ""
    style_prompt: str = ""
    negative_prompt: str = ""
    lyrics: str = ""
    artist_id: str | None = None
    genre: str = "Alternative Rock"
    subgenre: str = ""
    bpm: int = Field(default=120, ge=40, le=220)
    musical_key: str = "D Minor"
    time_signature: str = "4/4"
    mood: str = "Gritty Honest Drive"
    vocal_gender: str = "auto"
    vocal_style: str = "raspy_rock"
    vocal_effect: str = "studio_clean"
    language: str = "en"
    instruments: list[str] = Field(default_factory=list)
    structure: list[str] = Field(default_factory=list)
    duration_sec: int = Field(default=12, ge=4, le=240)
    explicit: bool = False
    aspect_ratio: str = "16:9"


class PipelineApproveGateRequest(BaseModel):
    gate: str = Field(..., pattern="^(gate_1_lyrics_arrangement|gate_2_final_audio|gate_3_creator_release)$")
    notes: str = ""
    updated_lyrics: str | None = None
    updated_style_prompt: str | None = None
    updated_bpm: int | None = None
    updated_key: str | None = None


@router.get("/agents")
def list_specialist_agents(user: User = Depends(get_current_user)):
    return {"agents": AGENT_CATALOG, "count": len(AGENT_CATALOG)}


@router.get("/pipelines")
def list_pipeline_runs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(ProductionPipelineRun)
        .filter(ProductionPipelineRun.tenant_id == user.tenant_id)
        .order_by(ProductionPipelineRun.created_at.desc())
        .limit(30)
        .all()
    )
    return {"pipelines": [r.to_dict() for r in rows]}


@router.post("/pipelines", status_code=201)
def create_pipeline_run(
    payload: PipelineCreateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = create_and_run_phase1(
        db,
        user,
        title=payload.title,
        prompt=payload.prompt,
        style_prompt=payload.style_prompt,
        negative_prompt=payload.negative_prompt,
        lyrics=payload.lyrics,
        artist_id=payload.artist_id,
        genre=payload.genre,
        subgenre=payload.subgenre,
        bpm=payload.bpm,
        musical_key=payload.musical_key,
        time_signature=payload.time_signature,
        mood=payload.mood,
        vocal_gender=payload.vocal_gender,
        vocal_style=payload.vocal_style,
        vocal_effect=payload.vocal_effect,
        language=payload.language,
        instruments=payload.instruments or None,
        structure=payload.structure or None,
        duration_sec=payload.duration_sec,
        explicit=payload.explicit,
        aspect_ratio=payload.aspect_ratio,
    )
    record_audit(
        db,
        action="ai.pipeline_create",
        resource_type="pipeline_run",
        resource_id=run.id,
        user=user,
        details={"title": run.title, "status": run.status},
        request=request,
    )
    db.commit()
    return {"pipeline": run.to_dict()}


@router.get("/pipelines/{run_id}")
def get_pipeline_run(
    run_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = db.get(ProductionPipelineRun, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Pipeline run not found.")
    assert_tenant_access(run.tenant_id, user)
    return {"pipeline": run.to_dict()}


@router.post("/pipelines/{run_id}/approve")
def approve_pipeline_gate(
    run_id: str,
    payload: PipelineApproveGateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = db.get(ProductionPipelineRun, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Pipeline run not found.")
    assert_tenant_access(run.tenant_id, user)

    if payload.gate == "gate_1_lyrics_arrangement":
        if run.status != "awaiting_gate_1":
            raise HTTPException(status_code=409, detail=f"Pipeline is '{run.status}', not awaiting Gate 1.")
        run = execute_phase2_audio(
            db,
            user,
            run,
            notes=payload.notes,
            updated_lyrics=payload.updated_lyrics,
            updated_style_prompt=payload.updated_style_prompt,
            updated_bpm=payload.updated_bpm,
            updated_key=payload.updated_key,
        )
    elif payload.gate == "gate_2_final_audio":
        if run.status != "awaiting_gate_2":
            raise HTTPException(status_code=409, detail=f"Pipeline is '{run.status}', not awaiting Gate 2.")
        run = execute_phase3_video_qc_release(db, user, run, notes=payload.notes)
    elif payload.gate == "gate_3_creator_release":
        if run.status != "awaiting_gate_3":
            raise HTTPException(status_code=409, detail=f"Pipeline is '{run.status}', not awaiting Gate 3.")
        run = approve_gate3_release(db, run, notes=payload.notes)

    record_audit(
        db,
        action=f"ai.pipeline_{payload.gate}",
        resource_type="pipeline_run",
        resource_id=run.id,
        user=user,
        details={"gate": payload.gate, "new_status": run.status},
        request=request,
    )
    db.commit()
    return {"pipeline": run.to_dict()}
