import { spawn, execSync } from 'child_process';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3131;
const URL = `http://127.0.0.1:${PORT}`;

function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(url + '/api/health', (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        retry();
      });
      req.on('error', retry);
      req.setTimeout(1000, () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) return reject(new Error('Server did not start in time'));
      setTimeout(tick, 400);
    };
    tick();
  });
}

function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }

function findBrowser() {
  const env = process.env.BROWSER_APP;
  if (env && exists(env)) return env;

  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env['PROGRAMFILES'] || '', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(process.env['LOCALAPPDATA'] || '', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(process.env['PROGRAMFILES'] || '', 'Google/Chrome/Application/chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google/Chrome/Application/chrome.exe'),
      path.join(process.env['LOCALAPPDATA'] || '', 'Google/Chrome/Application/chrome.exe'),
    ].filter(Boolean);
    for (const c of candidates) if (exists(c)) return c;
    for (const name of ['msedge.exe', 'chrome.exe']) {
      try { execSync(`where ${name}`, { stdio: 'ignore' }); return name; } catch {}
    }
    return null;
  }

  // Linux / others
  const names = ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium', 'brave-browser', 'microsoft-edge-stable', 'microsoft-edge'];
  for (const name of names) {
    try {
      const p = execSync(`which ${name}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (p) return p;
    } catch {}
  }
  const flatpaks = [
    '/var/lib/flatpak/exports/bin/com.google.Chrome',
    '/var/lib/flatpak/exports/bin/org.chromium.Chromium',
    '/var/lib/flatpak/exports/bin/com.brave.Browser',
  ];
  for (const p of flatpaks) if (exists(p)) return p;
  return null;
}

async function main() {
  // Ensure dist exists
  if (!fs.existsSync(path.join(__dirname, 'dist', 'index.html'))) {
    console.log('[app] dist/ not found. Building frontend...');
    const build = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
      cwd: __dirname, stdio: 'inherit', shell: process.platform === 'win32'
    });
    await new Promise((resolve, reject) => {
      build.on('exit', (code) => code === 0 ? resolve() : reject(new Error('Build failed')));
    });
  }

  console.log('[app] Starting server...');
  const server = spawn(process.execPath, [path.join(__dirname, 'server', 'index.js')], {
    cwd: __dirname,
    stdio: 'inherit',
    env: { ...process.env, PORT: String(PORT) }
  });

  server.on('exit', (code) => {
    if (code && code !== 0) console.error('[app] Server exited with code', code);
    process.exit(code || 0);
  });

  await waitForServer(URL);
  console.log(`[app] Server ready at ${URL}`);

  const browser = findBrowser();
  if (!browser) {
    console.error('[app] No Chrome/Chromium/Edge browser found to open app window.');
    console.error('[app] The server is running. You can set BROWSER_APP=/path/to/chrome and rerun.');
    console.error(`[app] (Server is still running at ${URL})`);
    // keep server alive
    return;
  }

  const userDataDir = path.join(__dirname, '.app-profile');
  try { fs.mkdirSync(userDataDir, { recursive: true }); } catch {}

  console.log(`[app] Opening desktop window with: ${browser}`);
  const args = [
    `--app=${URL}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate,ExtensionsToolbarMenu',
    '--window-size=1280,820',
  ];

  const child = spawn(browser, args, { detached: true, stdio: 'ignore' });
  child.unref();

  console.log('[app] System Monitor window opened. Press Ctrl+C in this terminal to stop the server.');

  const shutdown = () => {
    try { server.kill(); } catch {}
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error('[app] Failed:', e.message || e);
  process.exit(1);
});
