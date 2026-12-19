const { app, BrowserWindow, shell, Notification } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

const PORT = process.env.PORT || 3131;
const URL = `http://127.0.0.1:${PORT}`;
let serverProc = null;
let mainWindow = null;

function waitForServer(url, timeoutMs = 20000) {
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
      if (Date.now() - start > timeoutMs) return reject(new Error('Server did not start'));
      setTimeout(tick, 400);
    };
    tick();
  });
}

function startServer() {
  const serverPath = path.join(__dirname, '..', 'server', 'index.js');
  serverProc = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(PORT), ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProc.stdout.on('data', d => console.log(String(d).trim()));
  serverProc.stderr.on('data', d => console.error(String(d).trim()));
  serverProc.on('exit', (code) => console.log('[server] exited', code));
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0f1a2b',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(URL);
}

// Server pushes notification events to Electron via this endpoint
app.whenReady().then(async () => {
  if (Notification.isSupported()) {
    // browser Notification API is used by renderer for settings UI;
    // native fallback can be added via IPC later if needed.
  }
  startServer();
  await waitForServer(URL);
  await createWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverProc && !serverProc.killed) {
    try { serverProc.kill(); } catch {}
  }
});
