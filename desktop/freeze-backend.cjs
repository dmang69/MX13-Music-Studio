// Build the self-contained backend from source on Windows; no generated binaries are committed.
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
if (process.platform !== 'win32') {
  console.error('Run npm run dist on a Windows x64 build machine to produce the Windows installer.');
  process.exit(1);
}
const backend = path.resolve(__dirname, '../backend');
const python = path.join(backend, '.venv', 'Scripts', 'python.exe');
if (!fs.existsSync(python)) {
  console.error('Install backend dependencies in backend/.venv first (see README).');
  process.exit(1);
}
const output = path.join(__dirname, 'backend-bin');
fs.rmSync(output, { recursive: true, force: true });
const install = spawnSync(python, ['-m','pip','install','pyinstaller'], { stdio:'inherit' });
if (install.status !== 0) process.exit(install.status || 1);
const result = spawnSync(python, ['-m','PyInstaller','--noconfirm','--clean','--onedir',
  '--name','mx13-backend','--distpath',output,'--workpath',path.join(backend,'build'),
  '--specpath',path.join(backend,'build'),'--collect-all','imageio_ffmpeg',
  '--collect-submodules','uvicorn','--collect-submodules','app',
  '--paths',backend,path.join(backend,'run_server.py')], { cwd:backend,stdio:'inherit' });
process.exit(result.status || (result.error ? 1 : 0));
