import { app, BrowserWindow, shell, ipcMain, dialog } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase, type ShisoDb } from './db/client.js';
import { createBackend } from './backend.js';
import { registerIpc } from './ipc.js';
import { createTwelveDataProvider } from './prices/twelveData.js';
import type { PriceProvider } from './prices/types.js';
import { createDailyBackup, writeJsonAtomically } from './backup.js';
import { isAllowedExternalUrl, isAllowedRendererNavigation } from './navigation.js';

let dbHandle: ShisoDb | null = null;

// Keep E2E renderer preferences, localStorage, cache, and cookies isolated along
// with its database. Must be set before `ready` so Chromium initializes against
// the temporary profile rather than the developer's real app data.
const userDataOverride = process.env['SHISO_USER_DATA_PATH'];
if (userDataOverride) app.setPath('userData', userDataOverride);

function databasePath(): string {
  // SHISO_DB_PATH lets E2E/tests point at an isolated database; otherwise a
  // single local SQLite file in the OS app-data dir (backup = copy this file).
  return process.env['SHISO_DB_PATH'] || join(app.getPath('userData'), 'shiso.sqlite');
}

function createWindow(): void {
  const rendererFile = join(__dirname, '../renderer/index.html');
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  const trustedRendererUrl = devUrl || pathToFileURL(rendererFile).toString();
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.on('ready-to-show', () => win.show());

  // Open only ordinary web links in the user's browser, never in-app. Schemes
  // such as file:, javascript:, data:, and custom protocol handlers stay denied.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url).catch((error) => console.error('Opening external URL failed:', error));
    }
    return { action: 'deny' };
  });

  const preventUnexpectedNavigation = (event: Electron.Event, url: string) => {
    if (!isAllowedRendererNavigation(url, trustedRendererUrl)) event.preventDefault();
  };
  win.webContents.on('will-navigate', preventUnexpectedNavigation);
  win.webContents.on('will-redirect', preventUnexpectedNavigation);

  // In dev electron-vite injects the renderer dev-server URL; in prod load the file.
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(rendererFile);
  }
}

app.whenReady().then(async () => {
  dbHandle = openDatabase(databasePath());
  const backend = createBackend(dbHandle.db, {
    // BYOK price providers. Twelve Data is the only impl today; the factory keys on
    // the stored provider id so a user can swap providers with their own key later.
    priceProviderFactory: (providerId: string, apiKey: string): PriceProvider => {
      if (providerId === 'twelvedata') return createTwelveDataProvider(apiKey);
      throw new Error(`Unknown price provider: ${providerId}`);
    },
  });
  registerIpc(backend);

  // Expose the DB file location so the renderer can offer "reveal data file".
  ipcMain.handle('shiso:reveal-data-file', () => shell.showItemInFolder(databasePath()));

  // Backup: export the whole dataset to a user-chosen JSON file.
  ipcMain.handle('shiso:export-data', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Save Shiso backup',
      defaultPath: `shiso-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    try {
      const bundle = await backend.exportData();
      await writeJsonAtomically(filePath, bundle);
      return { ok: true, path: filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Restore: replace the dataset from a user-chosen JSON backup (destructive).
  ipcMain.handle('shiso:import-data', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Restore Shiso backup',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    const file = filePaths[0];
    if (canceled || !file) return { ok: false, canceled: true };
    try {
      await backend.importData(JSON.parse(await readFile(file, 'utf8')));
      return { ok: true, path: file };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  createWindow();

  // One portable backup per local calendar day, written beside the database via
  // temp-file + atomic rename. A backup failure is reported but never blocks use
  // of the already-open, healthy local dataset.
  try {
    await createDailyBackup({
      directory: join(app.getPath('userData'), 'backups'),
      exportData: () => backend.exportData(),
    });
  } catch (error) {
    console.error('Automatic backup failed:', error);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  dbHandle?.close();
  dbHandle = null;
});
