"""Bounded, public Hugging Face SafeTensors downloads for the desktop."""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import RLock
from urllib.parse import quote, urljoin
from uuid import uuid4

import httpx

from app.config import DATA_DIR

HUB = "https://huggingface.co"
LIMIT = 2 * 1024**3
RESERVE = 256 * 1024**2
FILENAME = re.compile(r"[A-Za-z0-9_.-]{1,120}")
REPO = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,95}/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}")
SHA = re.compile(r"[0-9a-f]{40}")
ROOT = DATA_DIR / "huggingface-models"
LOCK = RLock()
POOL = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mx13-hf")
JOBS: dict[str, dict] = {}
TERMINAL = ("complete", "failed", "cancelled")


class HubError(Exception):
    """An error safe to show in the desktop UI."""


def enabled() -> bool:
    return os.getenv("MX13_ENABLE_LOCAL_MODEL_DOWNLOADS") == "1"


def validate_repo(repo: str) -> str:
    repo = repo.strip()
    if not REPO.fullmatch(repo) or ".." in repo or any(p.endswith(".") for p in repo.split("/")):
        raise HubError("Enter a Hugging Face model ID in owner/model format.")
    return repo


def _client() -> httpx.Client:
    return httpx.Client(timeout=httpx.Timeout(25, connect=8), follow_redirects=False,
                        headers={"Accept-Encoding": "identity", "User-Agent": "MX13-Music-Studio/1.0"})


def _url_ok(url: str) -> bool:
    u = httpx.URL(url)
    return (u.scheme == "https" and u.port in (None, 443) and not u.username and not u.password
            and (u.host == "huggingface.co" or u.host.endswith(".huggingface.co") or u.host.endswith(".hf.co")))


def _http_error(status: int) -> HubError:
    if status in (401, 403, 404):
        return HubError("Model or file unavailable. Private and gated repositories are not supported.")
    if status == 429:
        return HubError("The Hub rate-limited this request. Wait a moment and try again.")
    return HubError(f"The Hub returned HTTP {status}. Try again later.")


def _repo_path(repo: str) -> str:
    return "/".join(quote(segment, safe="") for segment in repo.split("/"))


def _component_safe(part: str) -> bool:
    device = part.split(".", 1)[0].upper()
    return (bool(FILENAME.fullmatch(part)) and not part.startswith(".") and not part.endswith(".")
            and device not in {"CON", "PRN", "AUX", "NUL", *(f"{prefix}{n}" for prefix in ("COM", "LPT") for n in range(10))})


def _supported(name: str) -> bool:
    parts = name.split("/")
    if not (1 <= len(parts) <= 5 and all(_component_safe(p) for p in parts)):
        return False
    tail = parts[-1].lower()
    return tail not in {"mx13-model.json"} and (
        tail.endswith((".safetensors", ".json", ".txt", ".md", ".vocab", ".model")) or tail == "license"
    )


def plan(repo: str, revision: str = "main") -> dict:
    repo = validate_repo(repo)
    if revision != "main" and not SHA.fullmatch(revision):
        raise HubError("Invalid pinned Hub revision.")
    url = f"{HUB}/api/models/{_repo_path(repo)}/revision/{revision}"
    try:
        with _client() as client:
            response = client.get(url, params={"blobs": "true"})
            if response.status_code != 200:
                raise _http_error(response.status_code)
            meta = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        raise HubError("Could not read the Hugging Face model manifest. Check your connection and try again.") from exc
    if not isinstance(meta, dict) or meta.get("private") or meta.get("gated"):
        raise HubError("Private and gated models are not supported by this downloader.")
    sha = meta.get("sha")
    if not isinstance(sha, str) or not SHA.fullmatch(sha) or (revision != "main" and revision != sha):
        raise HubError("The Hub did not return the requested immutable revision.")
    files, seen = [], set()
    for entry in meta.get("siblings") or []:
        name = entry.get("rfilename", "")
        if not isinstance(name, str) or not _supported(name):
            continue
        if name.casefold() in seen:
            raise HubError("This repository includes filenames that collide on Windows.")
        seen.add(name.casefold())
        size = entry.get("size")
        if type(size) is not int or size < 0 or (name.lower().endswith(".safetensors") and not size):
            raise HubError("The Hub did not report a valid size for every selected file.")
        if not name.lower().endswith(".safetensors") and size > 32 * 1024**2:
            raise HubError("A companion file exceeds the 32 MiB limit.")
        sha256 = (entry.get("lfs") or {}).get("sha256")
        if name.lower().endswith(".safetensors") and not (
                isinstance(sha256, str) and re.fullmatch(r"[0-9a-f]{64}", sha256)):
            raise HubError("The Hub did not supply a verification checksum for a weight file.")
        files.append({"name": name, "bytes": size, "sha256": sha256})
    if not any(f["name"].lower().endswith(".safetensors") for f in files):
        raise HubError("No SafeTensors weights found. Executable model code and pickle weights are not downloaded.")
    total = sum(f["bytes"] for f in files)
    if len(files) > 120 or total > LIMIT:
        raise HubError("This repository exceeds the desktop limit of 120 files or 2 GiB.")
    card = meta.get("cardData") or {}
    license_label = card.get("license") or next(
        (x[8:] for x in meta.get("tags", []) if isinstance(x, str) and x.startswith("license:")), "not declared")
    if license_label == "not declared":
        raise HubError("The Hub metadata does not declare a licence for this repository.")
    return {"repo_id": repo, "revision": sha, "license": str(license_label)[:160],
            "pipeline_tag": str(meta.get("pipeline_tag") or "unknown")[:100],
            "total_bytes": total, "files": files}


def _scope(tenant_id: str) -> Path:
    return ROOT / hashlib.sha256(str(tenant_id).encode()).hexdigest()[:24]


def _target(tenant_id: str, repo: str, revision: str) -> Path:
    key = hashlib.sha256(repo.casefold().encode()).hexdigest()[:24]
    return _scope(tenant_id) / f"{key}-{revision}"


def _public(job: dict) -> dict:
    return {k: v for k, v in job.items() if k not in {"tenant_id", "cancel_requested"}}


def installed(tenant_id: str) -> list[dict]:
    directory = _scope(tenant_id)
    records = []
    for file in sorted(directory.glob("*/mx13-model.json"))[:150]:
        try:
            if file.stat().st_size <= 256 * 1024:
                record = json.loads(file.read_text(encoding="utf-8"))
                if record.get("repo_id") and record.get("revision"):
                    records.append(record)
        except (OSError, ValueError, AttributeError):
            continue
    return records


def _snapshot(job_id: str) -> dict:
    with LOCK:
        return dict(JOBS[job_id])


def _update(job_id: str, **values) -> None:
    with LOCK:
        JOBS[job_id].update(values)


def _check_cancel(job_id: str) -> None:
    if _snapshot(job_id)["cancel_requested"]:
        raise InterruptedError()


def start(tenant_id: str, repo: str, revision: str) -> dict:
    repo = validate_repo(repo)
    if not SHA.fullmatch(revision):
        raise HubError("Review the model first so Studio can pin the exact version.")
    target = _target(tenant_id, repo, revision)
    with LOCK:
        if any(j["state"] not in TERMINAL for j in JOBS.values()):
            raise HubError("There is already a model download in progress.")
        if (target / "mx13-model.json").is_file():
            raise HubError("This model revision is already downloaded.")
        while len(JOBS) >= 40:
            JOBS.pop(next(iter(JOBS)))
        job_id = uuid4().hex
        job = {"job_id": job_id, "tenant_id": tenant_id, "repo_id": repo, "revision": revision,
               "state": "queued", "total_bytes": 0, "downloaded_bytes": 0,
               "current_file": None, "error": None, "cancel_requested": False}
        JOBS[job_id] = job
        POOL.submit(_worker, job_id)
        return _public(job)


def jobs(tenant_id: str) -> list[dict]:
    with LOCK:
        return [_public(j) for j in reversed(JOBS.values()) if j["tenant_id"] == tenant_id]


def cancel(tenant_id: str, job_id: str) -> dict | None:
    with LOCK:
        job = JOBS.get(job_id)
        if job is None or job["tenant_id"] != tenant_id:
            return None
        if job["state"] not in TERMINAL:
            job["cancel_requested"] = True
        return _public(job)


def _transfer(client: httpx.Client, url: str, target: Path, info: dict,
              job_id: str, baseline: int) -> dict:
    for _ in range(7):
        if not _url_ok(url):
            raise HubError("The Hub redirected to an unapproved download host.")
        _check_cancel(job_id)
        with client.stream("GET", url) as response:
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("location")
                if not location:
                    raise HubError("The Hub returned an invalid download redirect.")
                url = urljoin(url, location)
                continue
            if response.status_code != 200:
                raise _http_error(response.status_code)
            digest, count = hashlib.sha256(), 0
            with target.open("xb") as handle:
                for chunk in response.iter_bytes(256 * 1024):
                    _check_cancel(job_id)
                    count += len(chunk)
                    if count > info["bytes"]:
                        raise HubError("A file exceeded its declared size.")
                    digest.update(chunk)
                    handle.write(chunk)
                    _update(job_id, downloaded_bytes=baseline + count)
            checksum = digest.hexdigest()
            if count != info["bytes"] or (info["sha256"] and checksum != info["sha256"]):
                raise HubError("Model file verification failed; the new files were discarded.")
            return {**info, "sha256": checksum}
    raise HubError("Too many redirects while downloading the model.")


def _worker(job_id: str) -> None:
    stage: Path | None = None
    try:
        job = _snapshot(job_id)
        _check_cancel(job_id)
        _update(job_id, state="preparing")
        summary = plan(job["repo_id"], job["revision"])
        target = _target(job["tenant_id"], job["repo_id"], job["revision"])
        target.parent.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(target.parent).free < summary["total_bytes"] + RESERVE:
            raise HubError("Not enough free disk space for this model.")
        if target.exists():
            raise HubError("The target model folder already exists; no files were overwritten.")
        stage = Path(tempfile.mkdtemp(dir=target.parent, prefix=".part-"))
        _update(job_id, state="downloading", total_bytes=summary["total_bytes"])
        finished, baseline = [], 0
        with _client() as client:
            for info in summary["files"]:
                _check_cancel(job_id)
                _update(job_id, current_file=info["name"])
                relative = "/".join(quote(p, safe="") for p in info["name"].split("/"))
                url = f"{HUB}/{_repo_path(job['repo_id'])}/resolve/{job['revision']}/{relative}"
                local = stage.joinpath(*info["name"].split("/"))
                local.parent.mkdir(parents=True, exist_ok=True)
                finished.append(_transfer(client, url, local, info, job_id, baseline))
                baseline += info["bytes"]
        manifest = {**summary, "files": finished, "folder": str(target), "runnable": False}
        (stage / "mx13-model.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        with LOCK:
            _check_cancel(job_id)
            stage.rename(target)
            stage = None
            _update(job_id, state="complete", current_file=None, folder=str(target))
    except InterruptedError:
        _update(job_id, state="cancelled", current_file=None)
    except HubError as exc:
        _update(job_id, state="failed", current_file=None, error=str(exc))
    except (httpx.HTTPError, OSError):
        _update(job_id, state="failed", current_file=None,
                error="The network or disk interrupted the download. Check your connection and storage, then retry.")
    except Exception:
        _update(job_id, state="failed", current_file=None, error="Could not finish this model download.")
    finally:
        if stage is not None:
            shutil.rmtree(stage, ignore_errors=True)
