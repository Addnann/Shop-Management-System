'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('fs');
const path = require('path');

// Software rendering is usually faster and more stable on old PCs with weak or outdated GPU drivers.
// Must be called before the app is ready.
app.disableHardwareAcceleration();

let mainWindow = null;
let backendStarted = false;

// Errors are written to error.log next to the .exe (or in the app data folder),
// so a problem on another computer can be diagnosed instead of failing silently.
function logError(err) {
  try {
    const dir = process.env.PORTABLE_EXECUTABLE_DIR || app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const text = err && err.stack ? err.stack : String(err);
    fs.appendFileSync(path.join(dir, 'error.log'), `[${new Date().toISOString()}] ${text}\n`);
  } catch (_) {
    /* ignore logging problems */
  }
}

// Automatic backup (called when the app closes). Never blocks the app from quitting.
let autoBackupDone = false;
function runAutoBackup() {
  if (!backendStarted || autoBackupDone) return;
  autoBackupDone = true;
  try {
    require('./database').autoBackup(30);
  } catch (err) {
    logError(err);
  }
}

function showFatal(err) {
  logError(err);
  try {
    dialog.showErrorBox('Shop Management System', String((err && err.message) || err));
  } catch (_) {
    /* ignore */
  }
}

process.on('uncaughtException', (err) => showFatal(err));
process.on('unhandledRejection', (err) => logError(err));

async function startBackend() {
  const { start } = require('./server');
  backendStarted = true;
  try {
    return await start(3000);
  } catch (err) {
    if (err.code === 'EADDRINUSE') return start(0); // if port 3000 is busy, use any free port
    throw err;
  }
}

async function createWindow() {
  let port;
  try {
    ({ port } = await startBackend());
  } catch (err) {
    showFatal(new Error('Could not start the server: ' + ((err && err.message) || err)));
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Shop Management System',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, spellcheck: false },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => logError(`Page failed to load: ${code} ${desc}`));
  mainWindow.webContents.on('render-process-gone', (_e, details) => logError(`Renderer crashed: ${details && details.reason}`));
  // Windows shutdown / restart / log off while the app is open
  mainWindow.on('session-end', () => runAutoBackup());
  mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

// Two copies running at the same time would fight over the same database, so only one may run.
// The second copy never starts the server or opens the database.
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(createWindow).catch(showFatal);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    if (!backendStarted) return;
    runAutoBackup(); // backup first, then close the database
    try {
      require('./database').close(); // merges the WAL file into shop.db and closes cleanly
    } catch (_) {
      /* ignore */
    }
  });
}