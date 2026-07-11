import { describe, expect, it } from 'vitest';
import { deriveMerchant } from './merchant.js';

describe('deriveMerchant', () => {
  const cases: [string, string][] = [
    ['SAFEWAY #123', 'Safeway'],
    ['SHELL OIL 555', 'Shell Oil'],
    ['SAFEWAY #123 SEATTLE WA', 'Safeway'],
    ["PURCHASE AUTHORIZED ON 03/28 TRADER JOE'S #123 SEATTLE WA", "Trader Joe's"],
    ['PURCHASE AUTHORIZED ON 04/01 SHELL OIL 555 SEATTLE WA', 'Shell Oil'],
    ['DIRECT DEPOSIT ACME PAYROLL', 'Acme Payroll'],
    ['CHECK # 2401', 'Check'],
    ['NETFLIX.COM', 'Netflix.com'],
    ['RENT MGMT CO', 'Rent Mgmt Co'],
    ['PAYROLL ACME INC', 'Payroll Acme Inc'],
    ['   multiple   spaces  here ', 'Multiple Spaces Here'],
    ['', ''],
  ];

  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, () => {
      expect(deriveMerchant(input)).toBe(expected);
    });
  }

  it('falls back to the cleaned string when it is all noise', () => {
    expect(deriveMerchant('#123 555')).toBe('#123 555');
  });
});
