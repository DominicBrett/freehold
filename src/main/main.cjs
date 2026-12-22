// Electron main process for FREEHOLD.
const { app, BrowserWindow, Menu, shell, ipcMain, screen } = require('electron');
const path = require('path');
require('./updates.cjs');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('com.freehold.game');

// Allow several local instances with separate profiles: FREEHOLD.exe --profile=2
const profileArg = process.argv.find((a) => a.startsWith('--profile='));
if (profileArg) {
  const name = profileArg.split('=')[1].replace(/[^a-z0-9_-]/gi, '');
  if (name) app.setPath('userData', path.join(app.getPath('appData'), `FREEHOLD-${name}`));
}

function createWindow() {
  // Keep a usable restore size when leaving fullscreen on a smaller display.
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1600, area.width),
    height: Math.min(920, area.height),
    minWidth: Math.min(1100, area.width),
    minHeight: Math.min(680, area.height),
    fullscreen: true,
    backgroundColor: '#0e1a26',
    title: 'FREEHOLD',
    icon: path.join(__dirname, '../../build/icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  win.loadFile(path.join(__dirname, '../../dist/index.html'));
}

ipcMain.handle('window:fullscreen', ({ sender }, toggle) => {
  const win = BrowserWindow.fromWebContents(sender);
  if (!win) return false;
  const next = toggle ? !win.isFullScreen() : win.isFullScreen();
  if (toggle) win.setFullScreen(next);
  return next;
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
