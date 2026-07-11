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
