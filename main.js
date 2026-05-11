const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const os = require('os');

// Import your Express server
const { startServer } = require('./server/server');
global.userDataPath = app.getPath('userData');

let mainWindow;
let expressServer = null;

function getLocalIP() {
  const interfaces = os.networkInterfaces();

  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }

  return 'Not connected';
}

function sendLog(message) {
  console.log(message);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('server-log', `${message}\n`);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,

    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow.loadFile('renderer/index.html');

  mainWindow.webContents.once('did-finish-load', () => {
    mainWindow.webContents.send('server-ip', getLocalIP());
  });

  // Warning before closing app
  mainWindow.on('close', async (event) => {
    if (expressServer) {
      event.preventDefault();

      const result = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['Cancel', 'Close App'],
        defaultId: 0,
        cancelId: 0,
        title: 'Server Running',
        message: 'The server is still running.',
        detail:
          'Closing the app will stop the server. Are you sure you want to exit?'
      });

      if (result.response === 1) {
        expressServer.close();
        expressServer = null;

        mainWindow.destroy();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

// START SERVER
ipcMain.handle('start-server', async () => {
  if (expressServer) {
    return 'Server already running\n';
  }

  try {
    expressServer = startServer();

    //sendLog('Server started');

    return 'Server started\n';
  } catch (err) {
    sendLog(`Failed to start server: ${err.message}`);

    return `Failed to start server: ${err.message}\n`;
  }
});

// STOP SERVER
ipcMain.handle('stop-server', async () => {
  if (!expressServer) {
    return 'Server is not running\n';
  }

  expressServer.close(() => {
    sendLog('Server stopped');
  });

  expressServer = null;

  return 'Server stopped\n';
});

app.on('window-all-closed', () => {
  if (expressServer) {
    expressServer.close();
    expressServer = null;
  }

  app.quit();
});