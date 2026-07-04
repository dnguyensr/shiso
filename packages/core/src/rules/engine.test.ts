import { describe, it, expect } from 'vitest';
import { categorize, suggestRuleFromDescription, ruleMatcherSchema, type Rule } from './engine.js';

const rules: Rule[] = [
  { id: 1, priority: 10, matcher: { descriptionContains: 'safeway' }, categoryId: 100, enabled: true },
  { id: 2, priority: 20, matcher: { descriptionRegex: '^payroll' }, categoryId: 200, enabled: true },
  { id: 3, priority: 5, matcher: { descriptionContains: 'safeway', amountMax: -10000 }, categoryId: 999, enabled: true },
  { id: 4, priority: 30, matcher: { accountId: 7 }, categoryId: 300, enabled: false },
];

describe('rules engine', () => {
  it('assigns the first matching rule by priority', () => {
    // Rule 3 (priority 5) requires amount <= -10000; a -54.20 txn doesn't match, so rule 1 wins.
    expect(categorize({ normalizedDescription: 'safeway #123', amount: -5420, accountId: 1 }, rules)).toBe(100);
  });

  it('respects amount bounds', () => {
    expect(categorize({ normalizedDescription: 'safeway big', amount: -20000, accountId: 1 }, rules)).toBe(999);
  });

  it('matches regex rules', () => {
    expect(categorize({ normalizedDescription: 'payroll acme', amount: 250000, accountId: 1 }, rules)).toBe(200);
  });

  it('ignores disabled rules', () => {
    expect(categorize({ normalizedDescription: 'random', amount: -100, accountId: 7 }, rules)).toBeNull();
  });

  it('returns null when nothing matches', () => {
    expect(categorize({ normalizedDescription: 'unknown merchant', amount: -100, accountId: 1 }, rules)).toBeNull();
  });

  it('suggests a rule stripping trailing reference numbers', () => {
    expect(suggestRuleFromDescription('safeway #123 03/09')).toEqual({ descriptionContains: 'safeway #123' });
  });

  it('rejects an empty matcher', () => {
    expect(() => ruleMatcherSchema.parse({})).toThrow();
  });
});
