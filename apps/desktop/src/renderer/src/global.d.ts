import type { ShisoApi } from '../../shared/api';

declare global {
  interface Window {
    shiso: ShisoApi;
    shisoPlatform: {
      revealDataFile: () => Promise<void>;
    };
  }
}

export {};
