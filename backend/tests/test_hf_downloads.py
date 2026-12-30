import hashlib
import time

import httpx
import pytest

from app.providers import hf_verified_downloads as hf

REV = "a" * 40
BODY = b"small test data, not runnable weights"
CHECKSUM = hashlib.sha256(BODY).hexdigest()


@pytest.fixture
def hub(monkeypatch, tmp_path):
    meta = {"sha": REV, "cardData": {"license": "apache-2.0"},
            "siblings": [{"rfilename": "model.safetensors", "size": len(BODY), "lfs": {"sha256": CHECKSUM}},
                         {"rfilename": "custom.py", "size": 1}, {"rfilename": "../evil.json", "size": 3},
                         {"rfilename": "pytorch_model.bin", "size": 5}]}
    requested = []
    state = {"blob": BODY, "redirect": "https://cas-bridge.xethub.hf.co/model"}
    def handler(request):
        requested.append(str(request.url))
        if request.url.path.startswith("/api/"):
            return httpx.Response(200, json=meta)
        if "/resolve/" in request.url.path:
            return httpx.Response(302, headers={"location": state["redirect"]})
        return httpx.Response(200, content=state["blob"])
    monkeypatch.setattr(hf, "ROOT", tmp_path)
    monkeypatch.setattr(hf, "JOBS", {})
    monkeypatch.setattr(hf, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    return meta, state, requested


def wait():
    for _ in range(200):
        record = hf.jobs("tenant-a")[0]
        if record["state"] in hf.TERMINAL:
            return record
        time.sleep(.01)
    raise AssertionError("download worker did not finish")


def test_pinned_and_verified_with_no_executable_files(hub):
    plan = hf.plan("openai/whisper-tiny.en")
    assert plan["revision"] == REV and plan["total_bytes"] == len(BODY)
    assert [f["name"] for f in plan["files"]] == ["model.safetensors"]
    job = hf.start("tenant-a", plan["repo_id"], REV)
    assert hf.cancel("tenant-b", job["job_id"]) is None
    assert wait()["state"] == "complete"
    assert not hf.installed("tenant-b")
    record = hf.installed("tenant-a")[0]
    assert record["files"][0]["sha256"] == CHECKSUM and record["runnable"] is False
    assert (hf._target("tenant-a", plan["repo_id"], REV) / "model.safetensors").read_bytes() == BODY
    assert any("/resolve/" + REV + "/" in url for url in hub[2])
    with pytest.raises(hf.HubError, match="already downloaded"):
        hf.start("tenant-a", plan["repo_id"], REV)


def test_checksum_mismatch_never_installed(hub):
    hub[1]["blob"] = b"x" * len(BODY)
    hf.start("tenant-a", "openai/whisper-tiny.en", REV)
    assert wait()["state"] == "failed"
    assert not hf.installed("tenant-a")


def test_metadata_limits(hub):
    hub[0]["gated"] = "manual"
    with pytest.raises(hf.HubError, match="Private and gated"):
        hf.plan("openai/whisper-tiny.en")
    hub[0]["gated"] = False
    hub[0]["siblings"][0]["size"] = hf.LIMIT + 1
    with pytest.raises(hf.HubError, match="desktop limit"):
        hf.plan("openai/whisper-tiny.en")
    with pytest.raises(hf.HubError):
        hf.plan("../whisper")
    assert not hf._supported("AUX.json")


def test_unapproved_redirect_is_not_followed(hub):
    hub[1]["redirect"] = "https://example.invalid/model"
    hf.start("tenant-a", "openai/whisper-tiny.en", REV)
    assert "unapproved" in wait()["error"]
    assert not any("example.invalid" in url for url in hub[2])


def test_cancel_before_worker_begins(hub, monkeypatch):
    scheduled = []
    monkeypatch.setattr(hf.POOL, "submit", lambda fn, arg: scheduled.append((fn, arg)))
    job = hf.start("tenant-a", "openai/whisper-tiny.en", REV)
    assert hf.cancel("tenant-a", job["job_id"])
    scheduled[0][0](scheduled[0][1])
    assert wait()["state"] == "cancelled"
    assert not hf.installed("tenant-a")
