const { app, BrowserWindow } = require('electron');
const path = require('path');

// আপনার বর্তমান Express সার্ভার চালু করা
require('./server.js');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Shop Management System',
    autoHideMenuBar: true, // ওপরের অপ্রয়োজনীয় মেনু বার লুকানোর জন্য
    webPreferences: {
      nodeIntegration: false
    }
  });

  // সার্ভার চালু হওয়ার পর লোকালহোস্ট লোড করা
  win.loadURL('http://localhost:3000');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});