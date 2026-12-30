"""Run with Python Playwright installed, Chromium available, and backend dependencies installed.
Starts a temporary local backend, then tests the production UI without touching user data."""
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[2]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
base = f"http://127.0.0.1:{port}"
python = root / "backend" / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
with tempfile.TemporaryDirectory(prefix="mx13-ui-test-") as data:
    proc = subprocess.Popen([str(python), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)], cwd=root / "backend", env={**os.environ, "MX13_DATA_DIR": data, "MX13_FRONTEND_DIR": str(root / "frontend/dist")}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                assert urlopen(base+"/api/v1/health", timeout=1).status == 200
                break
            except OSError:
                time.sleep(.25)
        else:
            raise AssertionError("Backend health did not respond")
        with sync_playwright() as p:
            executable = os.environ.get("CHROMIUM_PATH") or shutil.which("chromium")
            browser = p.chromium.launch(executable_path=executable, headless=True, args=["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"])
            context = browser.new_context(viewport={"width":1440,"height":900}, accept_downloads=True, permissions=["microphone"])
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(base, wait_until="domcontentloaded")
            expect(page.get_by_role("dialog")).to_be_visible()
            expect(page.get_by_role("heading",name="Welcome to MX13")).to_be_visible()
            page.get_by_role("button",name="Record My Own Voice / Instrument").click()
            page.get_by_role("button",name="Continue",exact=True).click()
            expect(page.get_by_text("Start Free Right Now")).to_be_visible()
            page.get_by_role("button",name="Start Free Right Now").click()
            page.get_by_role("button",name="Continue",exact=True).click()
            expect(page.get_by_role("heading",name="Quick audio check")).to_be_visible()
            page.get_by_role("button",name="Start creating").click()
            expect(page.get_by_role("heading",name="Studio",exact=True)).to_be_visible()
            # Wait for actual backend-authenticated catalogue.
            expect(page.locator("footer")).to_be_visible(timeout=15000)
            if os.environ.get("MX13_SCREENSHOT_DIR"):
                page.screenshot(path=str(Path(os.environ["MX13_SCREENSHOT_DIR"])/"studio-dark.png"))
            nav=page.get_by_role("navigation",name="Main navigation")
            expect(nav.get_by_role("button")).to_have_count(5)
            expect(nav.get_by_text("Distribution Centre")).to_have_count(0)
            nav.get_by_role("button",name="Settings",exact=True).click()
            page.get_by_role("button",name="Light",exact=True).click()
            assert page.locator("html").get_attribute("data-theme") == "light"
            if os.environ.get("MX13_SCREENSHOT_DIR"):
                page.screenshot(path=str(Path(os.environ["MX13_SCREENSHOT_DIR"])/"settings-light.png"))
            page.get_by_role("switch").check()
            expect(nav.get_by_role("button",name="Distribution Centre")).to_be_visible()
            nav.get_by_role("button",name="Digital Audio Workstation").click()
            expect(page.get_by_text("Digital Audio Workstation",exact=False).first).to_be_visible()
            nav.get_by_role("button",name="Settings",exact=True).click()
            page.get_by_role("switch").uncheck()
            expect(nav.get_by_role("button")).to_have_count(5)
            nav.get_by_role("button",name="Home",exact=True).click()
            page.get_by_role("button",name="Pop Song").click()
            expect(page.get_by_role("heading",name="Create a song")).to_be_visible()
            if os.environ.get("MX13_SCREENSHOT_DIR"):
                page.screenshot(path=str(Path(os.environ["MX13_SCREENSHOT_DIR"])/"create-light.png"))
            expect(page.get_by_label("Song description")).not_to_be_empty()
            page.get_by_role("button",name="Create Song Sketch").click()
            expect(page.get_by_text("Your sketch is ready.")).to_be_visible(timeout=20000)
            page.get_by_role("button",name="Open My Music").click()
            expect(page.get_by_role("heading",name="My Music")).to_be_visible()
            card=page.locator(".library-card").first
            card.get_by_role("button",name="Rename").click()
            card.get_by_role("textbox",name="Song name").fill("UI Smoke Sketch")
            card.get_by_role("button",name="Save name").click()
            expect(card.get_by_role("heading",name="UI Smoke Sketch")).to_be_visible()
            card.get_by_role("button",name="Play",exact=True).click()
            expect(page.get_by_role("button",name="Pause",exact=True)).to_be_visible()
            with page.expect_download(timeout=30000) as event:
                card.get_by_label(re.compile("Export")).select_option("wav")
            assert event.value.suggested_filename.endswith(".wav")
            page.reload(wait_until="domcontentloaded")
            expect(page.get_by_role("dialog")).to_have_count(0)
            expect(nav.get_by_role("button")).to_have_count(5)
            # Mobile uses the same five choices.
            page.set_viewport_size({"width":390,"height":844})
            expect(page.get_by_role("navigation",name="Quick navigation").get_by_role("button")).to_have_count(5)
            page.get_by_role("navigation",name="Quick navigation").get_by_role("button",name="Settings").click()
            page.get_by_role("button",name="Run first-time setup again").click()
            page.get_by_role("button",name="Skip setup",exact=True).last.click()
            expect(page.get_by_role("dialog")).to_have_count(0)
            assert not errors, errors
            browser.close()
            print("PASS: health, onboarding, skip/persistence, five tabs, Pro toggle/DAW, light theme, sketch creation, rename/playback/WAV export, mobile navigation; no page errors")
    finally:
        proc.terminate()
        proc.wait(timeout=15)
