import { describe, expect, it } from 'vitest';
import { buildRewardSelectionRequirements } from './activation.js';
import { BUILTIN_REWARD_CATALOG } from './catalog.js';

describe('reward activation workflows', () => {
  it('marks current and upcoming PayPal periods when no monthly election exists', () => {
    const version = BUILTIN_REWARD_CATALOG.find((product) => product.id === 'paypal-debit-card')!
      .versions[0]!;
    const requirements = buildRewardSelectionRequirements(
      version,
      [],
      { from: '2026-08-10', to: '2026-09-30' },
      '2026-08-10',
    );
    expect(requirements).toHaveLength(2);
    expect(requirements.map((requirement) => requirement.status)).toEqual(['missing', 'upcoming']);
    expect(requirements[0]).toMatchObject({
      workflowId: 'paypal-monthly-category-activation',
      electionKey: 'paypal-monthly-category',
      effectiveFrom: '2026-08-01',
      effectiveTo: '2026-08-31',
      helpUrl: 'https://www.paypal.com/us/digital-wallet/rewards/rewards-categories',
    });
  });

  it('marks a saved election active and leaves the next period missing', () => {
    const version = BUILTIN_REWARD_CATALOG.find((product) => product.id === 'paypal-debit-card')!
      .versions[0]!;
    const requirements = buildRewardSelectionRequirements(
      version,
      [
        {
          key: 'paypal-monthly-category',
          effectiveFrom: '2026-08-01',
          effectiveTo: '2026-08-31',
          categoryIds: ['groceries'],
          maxSelections: 1,
        },
      ],
      { from: '2026-08-10', to: '2026-09-30' },
      '2026-08-10',
    );
    expect(requirements.map((requirement) => requirement.status)).toEqual(['active', 'upcoming']);
    expect(requirements[0]?.selectedCategoryIds).toEqual(['groceries']);
  });

  it('expands coordinated U.S. Bank keys without changing the workflow identity', () => {
    const version = BUILTIN_REWARD_CATALOG.find((product) => product.id === 'us-bank-cash-plus')!
      .versions[0]!;
    const requirements = buildRewardSelectionRequirements(
      version,
      [],
      { from: '2026-07-01', to: '2026-09-30' },
      '2026-08-10',
    );
    expect(requirements).toHaveLength(2);
    expect(new Set(requirements.map((requirement) => requirement.workflowId))).toEqual(
      new Set(['us-bank-cash-plus-quarterly-activation']),
    );
    expect(requirements.every((requirement) => requirement.status === 'missing')).toBe(true);
  });
});

