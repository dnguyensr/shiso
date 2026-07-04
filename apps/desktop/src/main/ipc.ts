import { ipcMain } from 'electron';
import { INVOKE_CHANNEL, type ShisoApi } from '../shared/api.js';

/**
 * Register a single generic IPC channel that dispatches to the backend by method
 * name. This keeps the IPC surface DRY: adding a backend method needs no new
 * channel wiring, only an entry in the ShisoApi contract. Errors thrown by the
 * backend propagate to the renderer as rejected invoke() promises.
 */
export function registerIpc(backend: ShisoApi): void {
  ipcMain.handle(INVOKE_CHANNEL, async (_event, method: keyof ShisoApi, args: unknown[]) => {
    const fn = backend[method] as ((...a: unknown[]) => unknown) | undefined;
    if (typeof fn !== 'function') {
      throw new Error(`Unknown API method: ${String(method)}`);
    }
    return fn(...(args ?? []));
  });
}
