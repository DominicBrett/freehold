// Finds the latest GitHub release, then downloads and installs it.
const { ipcMain, net, shell } = require('electron');
const { autoUpdater } = require('electron-updater');

const RELEASES = 'https://github.com/DominicBrett/freehold/releases';
// The portable edition runs from a temporary folder, so it can't replace itself.
const isPortable = () => !!process.env.PORTABLE_EXECUTABLE_FILE;
let latest = null;

autoUpdater.autoDownload = false;

// Asks the release page, which skips drafts. Unlike GitHub's API it isn't limited
// to 60 requests an hour, and it still works if a release lacks latest.yml.
ipcMain.handle('update:check', async () => {
  const page = await net.fetch(`${RELEASES}/latest`, {
    headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  const tag = page.ok && /^v?(\d+\.\d+\.\d+)$/.exec((await page.json()).tag_name);
  if (!tag) throw new Error('Could not read the latest release.');
  latest = tag[1];
  return { latest, portable: isPortable() };
});

ipcMain.handle('update:download', async ({ sender }) => {
  const progress = ({ percent }) => { if (!sender.isDestroyed()) sender.send('update:progress', percent); };
  autoUpdater.on('download-progress', progress);
  try {
    const found = await autoUpdater.checkForUpdates();
    if (!found?.isUpdateAvailable) throw new Error('This release has no installer to download.');
    await autoUpdater.downloadUpdate();
  } finally {
    autoUpdater.off('download-progress', progress);
  }
});

// Install quietly into the same folder, then open the game again.
ipcMain.handle('update:install', () => autoUpdater.quitAndInstall(true, true));

ipcMain.handle('update:open', () => shell.openExternal(isPortable() && latest
  ? `${RELEASES}/download/v${latest}/FREEHOLD-Portable-${latest}.exe`
  : `${RELEASES}/latest`));
