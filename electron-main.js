
const { app, BrowserWindow } = require('electron');
const path = require('path');

// Store writable database outside app.asar
process.env.SHOP_DATA_DIR = path.join(
    app.getPath('userData'),
    'data'
);

const { server } = require('./server');

function createWindow() {
    const win = new BrowserWindow({
        width: 1280,
        height: 800,

        minWidth: 900,
        minHeight: 600,

        title: 'Shop Management System',

        autoHideMenuBar: true,

        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    win.loadURL('http://127.0.0.1:3000');
}

// Start application after server is ready
app.whenReady().then(() => {
    if (server.listening) {
        createWindow();
    } else {
        server.once('listening', createWindow);
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('before-quit', () => {
    server.close();
});
