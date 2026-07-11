/**
 * Derive a clean, human "merchant" name from a raw bank/CSV description so
 * transactions can be grouped and reported by who you paid, not by the noisy
 * institution string. Purely heuristic and dependency-free: strip known payment
 * prefixes, then keep the leading words up to the first "noise" token (store
 * number, bare number, date), and Title-Case the result. Falls back to the whole
 * cleaned string when everything looks like noise. Intentionally conservative —
 * it never strips a trailing city/state on its own, to avoid eating real names.
 */

/** Leading prefixes banks staple onto descriptions; removed before parsing. */
const LEADING_PREFIXES: RegExp[] = [
  /^purchase authorized on \d{1,2}\/\d{1,2}(\/\d{2,4})?\s+/i,
  /^recurring payment authorized on \d{1,2}\/\d{1,2}(\/\d{2,4})?\s+/i,
  /^pos debit\s+/i,
  /^pos purchase\s+/i,
  /^pos\s+/i,
  /^debit card purchase\s+/i,
  /^checkcard\s+\d*\s*/i,
  /^direct deposit\s+/i,
  /^ach (debit|credit)\s+/i,
  /^sq \*\s*/i,
  /^tst\*\s*/i,
  /^paypal \*\s*/i,
  /^pp\*\s*/i,
];

/** A token that marks the end of the merchant name (store #, bare number, date). */
function isNoiseToken(tok: string): boolean {
  if (/^#/.test(tok)) return true; // #123 store number
  if (/^\d+$/.test(tok)) return true; // 555, 2401
  if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(tok)) return true; // 03/28, 03/28/2024
  if (/^\d[\d-]*\d$/.test(tok)) return true; // 800-123-4567
  return false;
}

function titleCase(s: string): string {
  return s
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function deriveMerchant(rawDescription: string): string {
  let s = (rawDescription ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Strip known leading prefixes, repeatedly (some descriptions stack them).
  let changed = true;
  while (changed) {
    changed = false;
    for (const re of LEADING_PREFIXES) {
      const next = s.replace(re, '');
      if (next !== s) {
        s = next.trim();
        changed = true;
      }
    }
  }

  // Keep leading words up to the first noise token; skip any leading noise.
  const kept: string[] = [];
  for (const tok of s.split(' ')) {
    if (isNoiseToken(tok)) {
      if (kept.length > 0) break;
      continue;
    }
    kept.push(tok);
  }

  return titleCase(kept.length ? kept.join(' ') : s);
}
