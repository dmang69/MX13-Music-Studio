# MX13 source cleanup and UX overhaul — verification

## What was audited
The starting GitHub tree at commit `9c543d448fd15ea16c09feb513233948bff35be0` was flattened into 95 top-level files. Imports, installer resource references, and the contents of the tracked source archive were checked before moving/removing files. Referenced public images, PWA assets, desktop icon, and database migration source were restored from the archive before deleting it. The repository history remains intact.

- Source now lives under the three packages `frontend/`, `backend/`, and `desktop/`; manifests and lockfiles are separated. No installer, runtime DLL, numbered duplicate, archive, or compiled application belongs in the committed tree.
- The mobile Capacitor wrapper was not retained; no native mobile project was present. Responsive browser navigation remains.
- One Windows NSIS distribution target is configured. Build outputs and user data are excluded. No user database was deleted.
- Simple Mode is the default, and the advanced tools are opt-in. The original advanced workspaces and backend routers remain available; real account roles are separate from the presentation toggle.
- Preview is now an explicit no-credit instrumental sketch. Cloud creation requires actual provider audio; a failure is reported rather than silently substituted.
- Saved track playback uses the audio file instead of the procedural playback scheduler. The existing DSP/export backend was retained; old flat-file tracks do not contain true individual stems.

## Checks completed
| Check | Result |
| --- | --- |
| Source structure and ignored artifacts | Pass, source-only staged tree |
| Frontend dependency install, TypeScript typecheck, Vite production build | Pass |
| Backend dependency installation, API health on temporary local data | Pass |
| Existing backend tests plus free preview, no-provider rejection, and uploaded WAV test | 20 passing |
| Production UI Chromium smoke test | Pass: setup including recording path, skip/reopen, five tabs, theme toggle, Pro reveal/hide, DAW navigation, sketch generation, rename, playback and WAV export, responsive navigation, no page errors |
| Simple teaching-mode color tokens | Main text, secondary text and primary action pairings meet 4.5:1; screenshots inspected in both themes |
| Electron source syntax, manifests, dependency lock | Pass |

Run the browser smoke test after building: install Python Playwright and Chromium, then execute `python frontend/tests/smoke.py` (or set `CHROMIUM_PATH` to an installed compatible Chromium). It starts its own temporary backend and never uses the desktop's real database.

## Release limitations
- This is a Linux development environment, not Windows. Native Electron window launch, Windows port-conflict handling, installer build, install/update/uninstall, and physical microphone or sound output need verification on a Windows x64 machine. Browser-level smoke testing is not a substitute.
- No valid live music-service credentials were supplied, so actual provider generation/full-length singing and live video generation were not demonstrated. Hugging Face token authentication is not a claim of inference availability or singing support. The cover-art MP4 export is not generative video.
- No working offline music inference runtime was present in the existing repository. Model downloading is preserved in Pro, but the onboarding does not advertise offline AI until actual inference is supported and hardware/space checks can be verified.
- The main UI color tokens were checked; a complete WCAG audit of every legacy Pro workspace and assistive-technology flow has not been completed.
