/**
 * Minimal, dependency-free date parsing driven by an adapter-declared format
 * string. Supported tokens: YYYY, YY, MM, M, DD, D, MMM (Jan..Dec), MMMM.
 * Everything else in the format is treated as a literal separator.
 * Output is a normalized ISO date: 'YYYY-MM-DD'.
 */

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

const TOKENS = ['YYYY', 'YY', 'MMMM', 'MMM', 'MM', 'M', 'DD', 'D'] as const;

function buildMatcher(format: string): { regex: RegExp; order: string[] } {
  const order: string[] = [];
  let pattern = '';
  let i = 0;
  while (i < format.length) {
    let matched = false;
    for (const tok of TOKENS) {
      if (format.startsWith(tok, i)) {
        order.push(tok);
        switch (tok) {
          case 'YYYY': pattern += '(\\d{4})'; break;
          case 'YY': pattern += '(\\d{2})'; break;
          case 'MMMM':
          case 'MMM': pattern += '([A-Za-z]+)'; break;
          case 'MM':
          case 'DD': pattern += '(\\d{1,2})'; break;
          case 'M':
          case 'D': pattern += '(\\d{1,2})'; break;
        }
        i += tok.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      pattern += format[i]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  return { regex: new RegExp('^\\s*' + pattern + '\\s*$'), order };
}

function monthFromName(name: string): number | null {
  const lower = name.toLowerCase();
  const idx = MONTHS.findIndex((m) => m === lower || m.startsWith(lower));
  return idx === -1 ? null : idx + 1;
}

/**
 * Parse `raw` according to `format`, returning an ISO 'YYYY-MM-DD' string,
 * or null when it doesn't match / is out of range.
 */
export function parseDate(raw: string, format: string): string | null {
  if (raw == null) return null;
  const { regex, order } = buildMatcher(format);
  const m = regex.exec(String(raw));
  if (!m) return null;

  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;

  for (let g = 0; g < order.length; g++) {
    const value = m[g + 1]!;
    switch (order[g]) {
      case 'YYYY': year = Number.parseInt(value, 10); break;
      case 'YY': year = 2000 + Number.parseInt(value, 10); break;
      case 'MMMM':
      case 'MMM': month = monthFromName(value); break;
      case 'MM':
      case 'M': month = Number.parseInt(value, 10); break;
      case 'DD':
      case 'D': day = Number.parseInt(value, 10); break;
    }
  }

  if (year == null || month == null || day == null) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  // Validate the calendar date round-trips (rejects e.g. Feb 30).
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== day) return null;
  return iso;
}
