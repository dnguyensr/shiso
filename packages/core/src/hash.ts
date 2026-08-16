/**
 * Small, dependency-free FNV-1a 64-bit hash rendered as hex. Used to build a
 * stable content hash for transactions that lack an institution-provided id, so
 * re-imports of overlapping CSV date ranges don't create duplicates. Not a
 * cryptographic hash — collision resistance here only needs to be good enough
 * to distinguish transactions within a single account.
 */
export function fnv1a64(input: string): string {
  const FNV_PRIME = 1099511628211n;
  const OFFSET = 14695981039346656037n;
  const MASK = (1n << 64n) - 1n;
  let hash = OFFSET;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * FNV_PRIME) & MASK;
  }
  return hash.toString(16).padStart(16, '0');
}

/** Normalize a description for hashing/matching: lowercase, collapse whitespace. */
export function normalizeDescription(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Content hash for a transaction lacking an external id. */
export function contentHash(postedDate: string, amountMinor: number, normalizedDescription: string): string {
  return fnv1a64(`${postedDate}|${amountMinor}|${normalizedDescription}`);
}

/**
 * Stable identity for an imported file's *contents*, independent of its name.
 * Institutions hand the same export out as `activity.csv`, `activity (1).csv`,
 * `Chase_2024.csv`, … so the filename can never tell a re-import from a new
 * one. Normalizes away a leading BOM, CRLF/CR line endings, and trailing blank
 * lines so a re-download that differs only in encoding still matches.
 */
export function fileContentHash(text: string): string {
  const BOM = String.fromCharCode(0xfeff);
  const body = text.startsWith(BOM) ? text.slice(BOM.length) : text;
  const normalized = body.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  return fnv1a64(normalized);
}

/**
 * Content hash for a hand-entered or edited transaction. A caller-supplied salt
 * (e.g. a uuid) makes the hash unique so these rows never collide on the
 * (account, content_hash) dedup index — duplicate manual entries are allowed and
 * the row opts out of re-import dedup. See docs/editable-ledger-plan.md.
 */
export function saltedContentHash(
  postedDate: string,
  amountMinor: number,
  normalizedDescription: string,
  salt: string,
): string {
  return fnv1a64(`${postedDate}|${amountMinor}|${normalizedDescription}|${salt}`);
}
