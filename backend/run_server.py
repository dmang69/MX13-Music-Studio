"""Standalone entry point for frozen Windows desktop backend (PyInstaller)."""

from __future__ import annotations

import logging
import multiprocessing
import os
import sys
from pathlib import Path
import uvicorn

from app.config import DATA_DIR, ensure_directories
from app.main import app


def _configure_logging() -> None:
    try:
        ensure_directories()
        log_file = Path(DATA_DIR) / "backend.log"
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
            handlers=[logging.FileHandler(log_file, encoding="utf-8")],
        )
    except Exception:
        pass


def main() -> None:
    multiprocessing.freeze_support()
    _configure_logging()
    host = os.getenv("APP_HOST", os.getenv("MX13_HOST", "127.0.0.1"))
    port = int(os.getenv("APP_PORT", os.getenv("MX13_PORT", "8013")))
    use_colors = bool(sys.stdout and hasattr(sys.stdout, "isatty") and sys.stdout.isatty())
    uvicorn.run(app, host=host, port=port, log_level="info", use_colors=use_colors)


if __name__ == "__main__":
    main()
