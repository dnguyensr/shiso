import { describe, expect, it } from 'vitest';
import { fileContentHash } from './hash.js';

describe('fileContentHash', () => {
  const csv = 'Date,Amount,Description\n2024-01-02,-12.34,COFFEE\n2024-01-03,-5.00,BAGEL\n';

  it('is independent of the filename it happened to arrive under', () => {
    // The whole point: nothing about the name feeds the hash.
    expect(fileContentHash(csv)).toBe(fileContentHash(csv));
  });

  it('ignores a BOM, CRLF endings, and trailing blank lines', () => {
    const bom = String.fromCharCode(0xfeff);
    const base = fileContentHash(csv);
    expect(fileContentHash(`${bom}${csv}`)).toBe(base);
    expect(fileContentHash(csv.replace(/\n/g, '\r\n'))).toBe(base);
    expect(fileContentHash(csv.replace(/\n/g, '\r'))).toBe(base);
    expect(fileContentHash(`${csv}\n\n  \n`)).toBe(base);
  });

  it('separates files that differ anywhere in their real content', () => {
    const base = fileContentHash(csv);
    expect(fileContentHash(csv.replace('-12.34', '-12.35'))).not.toBe(base);
    expect(fileContentHash(csv.replace('COFFEE', 'coffee'))).not.toBe(base);
    // A dropped row must not collide with the fuller export it came from.
    expect(fileContentHash(csv.replace('2024-01-03,-5.00,BAGEL\n', ''))).not.toBe(base);
  });

  it('does not treat leading whitespace as noise', () => {
    // Only *trailing* whitespace is normalized; a shifted file is a real change.
    expect(fileContentHash(`\n${csv}`)).not.toBe(fileContentHash(csv));
  });
});
