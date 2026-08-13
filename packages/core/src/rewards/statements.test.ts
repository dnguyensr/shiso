import { describe, expect, it } from 'vitest';
import {
  parseRewardStatementImport,
  reconcileRewardStatement,
  type RewardStatementImport,
} from './statements.js';

const base = (): RewardStatementImport => ({
  importKey: 'issuer:acct:2026-01',
  issuer: 'Example issuer',
  accountId: 7,
  productId: 'example-card',
  productVersionId: 'example-card-v1',
  rawRows: [{ row: 1 }, { row: 2 }],
  periods: [
    {
      issuer: 'Example issuer',
      accountId: 7,
      productId: 'example-card',
      productVersionId: 'example-card-v1',
      periodKey: '2026-01',
      periodFrom: '2026-01-01',
      periodTo: '2026-01-31',
      statementDate: '2026-01-31',
      currency: 'USD',
      status: 'complete',
    },
  ],
  lines: [
    {
      lineId: 'earn-1',
      periodKey: '2026-01',
      postedDate: '2026-01-10',
      kind: 'earned',
      rewardCurrencyId: 'cash',
      units: { numerator: 100, denominator: 1 },
      valueMinor: 100,
      sourceRowHash: 'row-1',
      mappingStatus: 'mapped',
      raw: { row: 1 },
    },
  ],
});

describe('reward statement contracts', () => {
  it('preserves duplicate-safe line hashes and raw rows', () => {
    const parsed = parseRewardStatementImport(base());
    expect(parsed.rawRows).toHaveLength(2);
    expect(parsed.lines[0]?.sourceRowHash).toBe('row-1');
    expect(() =>
      parseRewardStatementImport({
        ...base(),
        lines: [...base().lines, { ...base().lines[0]!, lineId: 'earn-2' }],
      }),
    ).toThrow(/duplicate source row hash/);
  });

  it('conserves reversals and adjustments in exact unit variance', () => {
    const statement = parseRewardStatementImport({
      ...base(),
      lines: [
        base().lines[0]!,
        {
          lineId: 'reversal-1',
          periodKey: '2026-01',
          postedDate: '2026-01-20',
          kind: 'reversal',
          rewardCurrencyId: 'cash',
          units: { numerator: 25, denominator: 1 },
          valueMinor: -25,
          sourceRowHash: 'row-2',
          mappingStatus: 'mapped',
          raw: { row: 2 },
        },
      ],
    });
    const result = reconcileRewardStatement(statement.periods[0]!, statement.lines, {
      periodFrom: '2026-01-01',
      periodTo: '2026-01-31',
      estimatedUnits: { numerator: 75, denominator: 1 },
      estimatedValueMinor: 75,
      valueKnown: true,
    });
    expect(result.status).toBe('matched');
    expect(result.actualUnits).toEqual({ numerator: 75, denominator: 1 });
    expect(result.unitVariance).toEqual({ numerator: 0, denominator: 1 });
    expect(result.valueVarianceMinor).toBe(0);
  });

  it('marks partial and unmapped periods ambiguous without cash variance fabrication', () => {
    const statement = parseRewardStatementImport({
      ...base(),
      periods: [{ ...base().periods[0]!, status: 'partial' }],
      lines: [
        base().lines[0]!,
        {
          ...base().lines[0]!,
          lineId: 'unknown-1',
          sourceRowHash: 'row-unknown',
          mappingStatus: 'unmapped',
          rewardCurrencyId: undefined,
        },
      ],
    });
    const result = reconcileRewardStatement(statement.periods[0]!, statement.lines, {
      periodFrom: '2026-01-01',
      periodTo: '2026-01-31',
      estimatedUnits: { numerator: 100, denominator: 1 },
      estimatedValueMinor: 100,
      valueKnown: false,
    });
    expect(result.status).toBe('ambiguous');
    expect(result.valueVarianceMinor).toBeUndefined();
    expect(result.reasons).toContain('UNMAPPED_LINE');
  });

  it('rejects malformed declared totals before persistence', () => {
    expect(() =>
      parseRewardStatementImport({
        ...base(),
        periods: [
          { ...base().periods[0]!, totals: { earnedUnits: { numerator: 99, denominator: 1 } } },
        ],
      }),
    ).toThrow(/earned total does not match/);
  });
});
