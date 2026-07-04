import { app, BrowserWindow, shell, ipcMain } from 'electron';
import { join } from 'node:path';
import { openDatabase, type ShisoDb } from './db/client.js';
import { createBackend } from './backend.js';
import { registerIpc } from './ipc.js';

let dbHandle: ShisoDb | null = null;

function databasePath(): string {
  // SHISO_DB_PATH lets E2E/tests point at an isolated database; otherwise a
  // single local SQLite file in the OS app-data dir (backup = copy this file).
  return process.env['SHISO_DB_PATH'] || join(app.getPath('userData'), 'shiso.sqlite');
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.on('ready-to-show', () => win.show());

  // Open external links in the user's browser, never in-app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // In dev electron-vite injects the renderer dev-server URL; in prod load the file.
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  dbHandle = openDatabase(databasePath());
  registerIpc(createBackend(dbHandle.db));

  // Expose the DB file location so the renderer can offer "reveal data file".
  ipcMain.handle('shiso:reveal-data-file', () => shell.showItemInFolder(databasePath()));

  createWindow();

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
