'use strict';
const { app, BrowserWindow, dialog } = require('electron');

// একই সময়ে দুইটা কপি চালু হলে একই ডেটাবেস নিয়ে গোলমাল হয়, তাই একটাই চলবে
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let mainWindow = null;

async function startBackend() {
  const { start } = require('./server');
  try {
    return await start(3000);
  } catch (err) {
    if (err.code === 'EADDRINUSE') return start(0); // 3000 ব্যস্ত থাকলে ফাঁকা পোর্ট নেবে
    throw err;
  }
}

async function createWindow() {
  let port;
  try {
    ({ port } = await startBackend());
  } catch (err) {
    dialog.showErrorBox('Shop Management System', 'সার্ভার চালু করা যায়নি:\n' + err.message);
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
  try {
    require('./database').close(); // WAL ফাইল ঠিকমতো বন্ধ হয়
  } catch (_) {
    /* ignore */
  }
});