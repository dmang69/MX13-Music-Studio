# MX13 Music Studios & Distribution

A local-first music workspace with a simple five-tab interface, optional Pro & Label Tools, a FastAPI backend, and an Electron desktop application.

## Start in three steps

1. Install Node.js 22+ and Python 3.12. On Windows, open PowerShell from this folder (use `npm.cmd` instead of `npm` if scripts are blocked).
2. Set up dependencies:
   - Windows: `py -3.12 -m venv backend/.venv`, then `backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt`.
   - macOS/Linux: `python3 -m venv backend/.venv`, then `backend/.venv/bin/python -m pip install -r backend/requirements.txt`.
   - Run `npm run setup` for the frontend and desktop dependencies.
3. Start the browser studio with `npm run dev` (open http://localhost:5173) or the desktop app with `npm run desktop`.

On first launch choose a free, short instrumental sketch, or connect your own AI music service. The free sketch does not sing lyrics or create a full-length song. The current cloud connectors require valid service credentials and provider-supported inference. The offline model downloader remains in Pro; downloading weights alone does not enable music inference. Open Settings to test a microphone, change theme, and enable Pro & Label Tools.

## Build and test

- `npm run typecheck` — frontend compiler.
- `npm run build` — frontend production output.
- From `backend/`: activate its virtual environment and run `python -m pytest -q`.
- `npm run desktop` — build the renderer then launch Electron with the development backend.
- `npm run dist` — **Windows x64 only**; rebuilds a PyInstaller backend and creates one NSIS installer under `desktop/dist/`. A Windows build/installation smoke test is required before distributing it.
- `npm run clean` — remove regenerable build/installer outputs. It does not delete music, account data, credentials, or virtual environments.

## Source layout

- `frontend/` — React/Vite/TypeScript UI, assets, package manifest and lockfile.
- `backend/` — FastAPI, data models, routers, providers, migration source and tests.
- `desktop/` — Electron, preload, build script, icons, package manifest and lockfile.

Installer and runtime files are generated locally and excluded from Git. Electron stores user songs and its database outside the repository in its application data folder. For browser development, the backend stores data under `backend/data/` by default; set `MX13_DATA_DIR` to an external directory if desired. Back this folder up before uninstalling or migrating. Never delete a real user database as part of cleanup.

The Windows installer target does not include the unused Capacitor mobile wrapper. The browser frontend retains its responsive layout and PWA assets.
