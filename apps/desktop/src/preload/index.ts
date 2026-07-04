import { contextBridge, ipcRenderer } from 'electron';
import { API_METHODS, INVOKE_CHANNEL, type ShisoApi } from '../shared/api.js';

/**
 * Build a typed `window.shiso` object that mirrors ShisoApi. Every method
 * forwards to the single generic invoke channel; the main process dispatches by
 * method name. This is the only bridge between renderer and Node — the renderer
 * has no direct Node/Electron access (contextIsolation on).
 */
const api = Object.fromEntries(
  API_METHODS.map((method) => [
    method,
    (...args: unknown[]) => ipcRenderer.invoke(INVOKE_CHANNEL, method, args),
  ]),
) as unknown as ShisoApi;

const platform = {
  revealDataFile: () => ipcRenderer.invoke('shiso:reveal-data-file'),
};

contextBridge.exposeInMainWorld('shiso', api);
contextBridge.exposeInMainWorld('shisoPlatform', platform);

export type ShisoBridge = ShisoApi;
export type ShisoPlatform = typeof platform;
