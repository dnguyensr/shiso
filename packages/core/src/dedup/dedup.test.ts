import { describe, it, expect } from 'vitest';
import { parseCsv } from '../importer/parseCsv.js';
import { BUILTIN_ADAPTERS } from '../adapters/builtin.js';
import { classifyTransactions, createDedupContext } from './dedup.js';

const chase = BUILTIN_ADAPTERS.find((a) => a.id === 'chase-credit')!.config;

const CSV = [
  'Transaction Date,Description,Amount',
  '03/09/2024,SAFEWAY #123,-54.20',
  '03/11/2024,PAYROLL ACME,2500.00',
].join('\n');

describe('deduplication', () => {
  it('marks every row of a first import as new', () => {
    const { transactions } = parseCsv(CSV, chase);
    const ctx = createDedupContext({});
    const decisions = classifyTransactions(transactions, ctx);
    expect(decisions.map((d) => d.status)).toEqual(['new', 'new']);
  });

  it('collapses a full re-import to zero new rows via content hash', () => {
    const first = parseCsv(CSV, chase).transactions;
    const ctx = createDedupContext({ contentHashes: first.map((t) => t.contentHash) });
    const second = parseCsv(CSV, chase).transactions;
    const decisions = classifyTransactions(second, ctx);
    expect(decisions.every((d) => d.status === 'duplicate')).toBe(true);
  });

  it('dedupes on institution external id even if description changes', () => {
    const ctx = createDedupContext({ externalIds: ['TXN-1'] });
    const decisions = classifyTransactions(
      [
        {
          postedDate: '2024-03-09',
          amount: -5420,
          description: 'SAFEWAY renamed',
          normalizedDescription: 'safeway renamed',
          externalId: 'TXN-1',
          contentHash: 'deadbeefdeadbeef',
          sourceLine: 2,
        },
      ],
      ctx,
    );
    expect(decisions[0]!.status).toBe('duplicate');
  });

  it('flags a same date+amount, different description as review', () => {
    const first = parseCsv(CSV, chase).transactions;
    const ctx = createDedupContext({
      dateAmountPairs: first.map((t) => ({
        date: t.postedDate,
        amount: t.amount,
        normalizedDescription: t.normalizedDescription,
      })),
    });
    const near = classifyTransactions(
      [
        {
          postedDate: '2024-03-09',
          amount: -5420,
          description: 'SAFEWAY store 999',
          normalizedDescription: 'safeway store 999',
          contentHash: 'aaaabbbbccccdddd',
          sourceLine: 2,
        },
      ],
      ctx,
    );
    expect(near[0]!.status).toBe('review');
  });

  it('catches rows duplicated within a single batch', () => {
    const doubled = parseCsv(
      [
        'Transaction Date,Description,Amount',
        '03/09/2024,SAFEWAY #123,-54.20',
        '03/09/2024,SAFEWAY #123,-54.20',
      ].join('\n'),
      chase,
    ).transactions;
    const decisions = classifyTransactions(doubled, createDedupContext({}));
    expect(decisions.map((d) => d.status)).toEqual(['new', 'duplicate']);
  });
});
