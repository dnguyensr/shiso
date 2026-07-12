import { formatMoney } from '@shiso/core';
import type { ShisoApi } from '../../shared/api';

/** Typed accessor for the preload-exposed backend bridge. */
export const api: ShisoApi = window.shiso;

/** Format integer minor units as a localized currency string. Currency-aware:
 * the minor-units exponent comes from the currency (USD → 2, JPY → 0). */
export function formatCurrency(minor: number, currency = 'USD'): string {
  return formatMoney(minor, currency);
}

/** Format a signed amount with an explicit +/- for cash-flow style displays. */
export function formatSigned(minor: number, currency = 'USD'): string {
  const sign = minor > 0 ? '+' : '';
  return sign + formatCurrency(minor, currency);
}

/** Read a File's contents as a bare base64 string (no `data:` URL prefix). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.onload = () => {
      // FileReader gives a `data:<mime>;base64,<data>` URL; keep only the payload.
      const result = String(reader.result);
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

/** Human-readable byte size, e.g. 2048 -> "2.0 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(1)} ${units[i]}`;
}
