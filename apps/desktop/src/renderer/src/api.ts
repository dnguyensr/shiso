import type { ShisoApi } from '../../shared/api';

/** Typed accessor for the preload-exposed backend bridge. */
export const api: ShisoApi = window.shiso;

/** Format integer minor units (cents) as a currency string for display. */
export function formatCurrency(minor: number, currency = 'USD'): string {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100);
}

/** Format a signed amount with an explicit +/- for cash-flow style displays. */
export function formatSigned(minor: number, currency = 'USD'): string {
  const sign = minor > 0 ? '+' : '';
  return sign + formatCurrency(minor, currency);
}
