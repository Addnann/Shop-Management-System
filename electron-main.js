'use strict';
const { app, BrowserWindow, dialog } = require('electron');

let mainWindow = null;
let backendStarted = false;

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
    dialog.showErrorBox('Shop Management System', 'Could not start the server:\n' + err.message);
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Shop Management System',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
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

  app.whenReady().then(createWindow);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    if (!backendStarted) return;
    try {
      require('./database').close(); // merges the WAL file into shop.db and closes cleanly
    } catch (_) {
      /* ignore */
    }
  });
}