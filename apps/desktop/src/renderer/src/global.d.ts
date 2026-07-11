import type { ShisoApi } from '../../shared/api';

interface FileResult {
  ok: boolean;
  path?: string;
  canceled?: boolean;
  error?: string;
}

declare global {
  interface Window {
    shiso: ShisoApi;
    shisoPlatform: {
      revealDataFile: () => Promise<void>;
      backupToFile: () => Promise<FileResult>;
      restoreFromFile: () => Promise<FileResult>;
    };
  }
}

export {};
