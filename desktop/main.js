const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

let mainWindow = null;
let backendProcess = null;
let backendExitedEarly = false;
let backendStderr = '';
let activePort = Number(process.env.MX13_PORT || 8013);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getApiBase() {
  return `http://127.0.0.1:${activePort}`;
}

function getDataDir() {
  return path.join(app.getPath('userData'), 'mx13-data');
}

function resolveRendererDir() {
  const candidates = [
    path.join(process.resourcesPath || __dirname, 'renderer'),
    path.join(__dirname, 'renderer'),
    path.resolve(__dirname, '..', 'frontend', 'dist'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || null;
}

function resolveFrozenBackendExe() {
  const resPath = process.resourcesPath || __dirname;
  const candidates = [
    path.join(resPath, 'backend-bin', 'mx13-backend', 'mx13-backend.exe'),
    path.join(resPath, 'backend-bin', 'mx13-backend.exe'),
    path.join(__dirname, 'backend-bin', 'mx13-backend', 'mx13-backend.exe'),
    path.join(__dirname, 'backend-bin', 'mx13-backend.exe'),
  ];
  return candidates.find((exe) => fs.existsSync(exe)) || null;
}

function resolveBundledFfmpeg() {
  const resPath = process.resourcesPath || __dirname;
  const candidates = [
    path.join(resPath, 'backend-bin', 'ffmpeg.exe'),
    path.join(resPath, 'backend-bin', 'mx13-backend', 'ffmpeg.exe'),
    path.join(__dirname, 'backend-bin', 'ffmpeg.exe'),
  ];
  return candidates.find((exe) => fs.existsSync(exe)) || null;
}

function resolveBackendDir() {
  const devBackend = path.resolve(__dirname, '..', 'backend');
  if (fs.existsSync(path.join(devBackend, 'app', 'main.py'))) {
    return devBackend;
  }
  return path.join(process.resourcesPath || __dirname, 'app', 'backend');
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => resolve(false));
    server.listen({ host: '127.0.0.1', port }, () => {
      server.close(() => resolve(true));
    });
  });
}

function findEphemeralPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen({ host: '127.0.0.1', port: 0 }, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 8013;
      server.close(() => resolve(port));
    });
  });
}

async function resolvePort() {
  const preferred = Number(process.env.MX13_PORT || 8013);
  if (await isPortAvailable(preferred)) {
    return preferred;
  }
  return findEphemeralPort();
}

function startBackend(port, rendererDir) {
  backendExitedEarly = false;
  backendStderr = '';

  const dataDir = getDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  const bundledFfmpeg = resolveBundledFfmpeg();
  const env = {
    ...process.env,
    MX13_DATA_DIR: dataDir,
    APP_HOST: '127.0.0.1',
    APP_PORT: String(port),
    MX13_HOST: '127.0.0.1',
    MX13_PORT: String(port),
    MX13_ENABLE_LOCAL_MODEL_DOWNLOADS: '1',
    ...(rendererDir ? { MX13_FRONTEND_DIR: rendererDir } : {}),
    ...(bundledFfmpeg ? { MX13_FFMPEG_BIN: bundledFfmpeg } : {}),
  };

  const attachLifecycle = (proc) => {
    if (proc.stderr) {
      proc.stderr.on('data', (chunk) => {
        backendStderr = (backendStderr + chunk.toString('utf8')).slice(-4000);
      });
    }
    proc.on('error', (err) => {
      backendStderr += `\nSpawn error: ${err.message}`;
      backendExitedEarly = true;
    });
    proc.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        backendStderr += `\nBackend exited with code ${code}`;
      }
      backendExitedEarly = true;
    });
  };

  // 1. Prefer self-contained frozen Windows backend binary (no Python needed on user PC)
  const frozenExe = resolveFrozenBackendExe();
  if (frozenExe) {
    try {
      backendProcess = spawn(frozenExe, [], {
        cwd: path.dirname(frozenExe),
        windowsHide: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      attachLifecycle(backendProcess);
      return;
    } catch (err) {
      backendStderr += `\nFailed to spawn frozen backend: ${err.message}`;
    }
  }

  // 2. Fallback to local Python virtual environment for development
  const backendDir = resolveBackendDir();
  const venvPython = process.platform === 'win32' ? path.join(backendDir, '.venv', 'Scripts', 'python.exe') : path.join(backendDir, '.venv', 'bin', 'python');
  const pythonCmd = fs.existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3';

  try {
    backendProcess = spawn(
      pythonCmd,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(port)],
      {
        cwd: backendDir,
        windowsHide: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    attachLifecycle(backendProcess);
  } catch (err) {
    backendStderr += `\nFailed to spawn dev backend: ${err.message}`;
    backendExitedEarly = true;
  }
}

function buildSplashHtml(title, subtitle, showError) {
  const safeSub = String(subtitle || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>MX13 Music Studios</title>
<style>
  html, body { margin:0; height:100%; background:#07090E; color:#F1F5F9; font-family:Segoe UI, system-ui, sans-serif; display:flex; align-items:center; justify-content:center; }
  .card { max-width:480px; width:90%; background:#11131D; border:1px solid rgba(0,229,255,0.28); border-radius:16px; padding:32px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.6); }
  .badge { display:inline-block; font-size:11px; letter-spacing:0.14em; text-transform:uppercase; color:#00E5FF; border:1px solid rgba(0,229,255,0.35); background:rgba(0,229,255,0.08); border-radius:999px; padding:4px 12px; margin-bottom:14px; }
  h1 { margin:0 0 8px; font-size:22px; font-weight:700; }
  p { margin:0; font-size:13px; color:#94A3B8; line-height:1.5; }
  .bar { height:4px; background:#1E2233; border-radius:999px; overflow:hidden; margin:20px auto 0; width:80%; }
  .bar > div { width:45%; height:100%; background:linear-gradient(90deg,#00E5FF,#D4AF37); border-radius:999px; animation:slide 1.2s ease-in-out infinite; }
  pre { margin-top:16px; text-align:left; font-size:11px; background:#090B12; border:1px solid #262B3D; border-radius:10px; padding:12px; max-height:160px; overflow:auto; color:#FDA4AF; white-space:pre-wrap; }
  @keyframes slide { 0%{transform:translateX(-100%)} 100%{transform:translateX(260%)} }
</style>
</head>
<body>
  <div class="card">
    <div class="badge">MX13 Music Studios &amp; Distribution</div>
    <h1>${title}</h1>
    <p>${safeSub}</p>
    ${showError ? '' : '<div class="bar"><div></div></div>'}
  </div>
</body>
</html>`)}`;
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#07090E',
    title: 'MX13 Music Studios & Distribution',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--mx13-port=${port}`],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(
    buildSplashHtml(
      'Starting Studio Engine…',
      'Getting your music and studio ready.',
      false
    )
  );

  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== getApiBase() && (!process.env.MX13_DEV_URL || new URL(url).origin !== new URL(process.env.MX13_DEV_URL).origin)) {
        event.preventDefault();
        if (new URL(url).protocol === 'https:') shell.openExternal(url);
      }
    } catch { event.preventDefault(); }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(url);
      }
    } catch {
      // Block malformed or non-HTTP(S) URI schemes
    }
    return { action: 'deny' };
  });
}

function loadStudioApp(rendererDir, backendReady) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const devUrl = process.env.MX13_DEV_URL;
  if (devUrl && backendReady) {
    mainWindow.loadURL(devUrl);
    return;
  }

  if (backendReady) {
    // Same-origin HTTP load eliminates file:// CORS, Web Audio, Canvas & storage quirks
    mainWindow.loadURL(getApiBase());
    return;
  }

  try { fs.appendFileSync(path.join(getDataDir(),'backend.log'), backendStderr || 'Studio engine did not respond.'); } catch {}
  mainWindow.loadURL(buildSplashHtml(
    'Studio could not start',
    'Please close MX13 and reopen it. If the issue continues, reinstall the studio or contact support.',
    true
  ));
}

const PREF_KEYS = new Set(['mx13_pro_mode','mx13_onboarded_v2','mx13_theme','mx13_hc','mx13_rm','mx13_audio_choice','mx13_mic_device']);
function readPreferences() {
  try { return JSON.parse(fs.readFileSync(path.join(getDataDir(),'ui-preferences.json'),'utf8')); }
  catch { return {}; }
}
ipcMain.on('mx13:read-preference', (event, key) => {
  if (!PREF_KEYS.has(key)) { event.returnValue = null; return; }
  event.returnValue = readPreferences()[key] ?? null;
});
ipcMain.on('mx13:write-preference', (_event, key, value) => {
  if (!PREF_KEYS.has(key) || typeof value !== 'string' || value.length > 1024) return;
  try {
    const prefs = readPreferences();
    prefs[key] = value;
    const filename = path.join(getDataDir(),'ui-preferences.json');
    fs.mkdirSync(getDataDir(),{recursive:true});
    fs.writeFileSync(filename+'.tmp',JSON.stringify(prefs));
    fs.renameSync(filename+'.tmp',filename);
  } catch { /* preferences still exist in the renderer's local storage */ }
});

ipcMain.handle('mx13:select-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('mx13:select-media', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Audio & Video', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg', 'mp4', 'mov', 'webm'] },
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
    ],
  });
  return res.canceled ? [] : res.filePaths;
});

ipcMain.handle('mx13:open-data-folder', async () => {
  const dir = getDataDir();
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
  return { opened: dir };
});

ipcMain.handle('mx13:notify', (_ev, { title, body }) => {
  if (Notification.isSupported()) {
    new Notification({ title: title || 'MX13 Music Studios', body: body || '' }).show();
  }
  return { sent: true };
});

ipcMain.handle('mx13:desktop-info', () => ({
  platform: process.platform,
  arch: process.arch,
  version: app.getVersion(),
  userData: app.getPath('userData'),
  dataDir: getDataDir(),
  hostname: os.hostname(),
  apiBase: getApiBase(),
}));

function waitForBackendReady(timeoutMs = 30000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      if (backendExitedEarly) {
        resolve(false);
        return;
      }
      const req = http.get(`${getApiBase()}/api/v1/health`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          resolve(true);
        } else if (Date.now() < deadline) {
          setTimeout(check, intervalMs);
        } else {
          resolve(false);
        }
      });
      req.on('error', () => {
        if (Date.now() < deadline) {
          setTimeout(check, intervalMs);
        } else {
          resolve(false);
        }
      });
      req.setTimeout(1000, () => {
        req.destroy();
      });
    };
    check();
  });
}

function stopBackend() {
  if (!backendProcess) return;
  const pid = backendProcess.pid;
  try {
    if (process.platform === 'win32' && pid) {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } else if (!backendProcess.killed) {
      backendProcess.kill();
    }
  } catch {
    try {
      backendProcess.kill();
    } catch {
      // ignore teardown errors
    }
  }
  backendProcess = null;
}

if (gotSingleInstanceLock) {
  app.whenReady().then(async () => {
    activePort = await resolvePort();
    const rendererDir = resolveRendererDir();
    createWindow(activePort);
    startBackend(activePort, rendererDir);
    const ready = await waitForBackendReady(30000, 250);
    loadStudioApp(rendererDir, ready);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(activePort);
        loadStudioApp(rendererDir, !backendExitedEarly);
      }
    });
  });

  app.on('before-quit', () => {
    stopBackend();
  });

  app.on('window-all-closed', () => {
    stopBackend();
    if (process.platform !== 'darwin') app.quit();
  });
}
