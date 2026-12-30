import { describe, expect, it } from 'vitest';
import { buildAlerts, type AlertInputs } from './alerts.js';

const EMPTY: AlertInputs = { bills: [], budgets: [], goals: [], accounts: [] };
const TODAY = '2026-07-12';

describe('buildAlerts — bills', () => {
  it('flags an overdue bill as critical', () => {
    const alerts = buildAlerts(
      {
        ...EMPTY,
        bills: [
          {
            id: 1,
            name: 'Rent',
            amount: 150000,
            dueDate: '2026-07-08',
            overdue: true,
            paid: false,
          },
        ],
      },
      { today: TODAY },
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      kind: 'bill-overdue',
      severity: 'critical',
      title: 'Rent',
      amount: 150000,
      days: -4,
    });
  });

  it('warns about a bill due within the window, unpaid or unknown', () => {
    const bills = [
      { id: 1, name: 'Soon', amount: 1000, dueDate: '2026-07-15', overdue: false, paid: false },
      {
        id: 2,
        name: 'NoMerchant',
        amount: 2000,
        dueDate: '2026-07-14',
        overdue: false,
        paid: null,
      },
    ];
    const alerts = buildAlerts({ ...EMPTY, bills }, { today: TODAY });
    expect(alerts.map((a) => a.kind)).toEqual(['bill-due-soon', 'bill-due-soon']);
  });

  it('ignores a paid or far-off bill', () => {
    const bills = [
      { id: 1, name: 'Paid', amount: 1000, dueDate: '2026-07-15', overdue: false, paid: true },
      { id: 2, name: 'Later', amount: 2000, dueDate: '2026-08-30', overdue: false, paid: false },
    ];
    expect(buildAlerts({ ...EMPTY, bills }, { today: TODAY })).toHaveLength(0);
  });

  it('respects a custom due-soon window', () => {
    const bills = [
      { id: 1, name: 'Bill', amount: 1000, dueDate: '2026-07-20', overdue: false, paid: false },
    ];
    expect(buildAlerts({ ...EMPTY, bills }, { today: TODAY, billDueSoonDays: 7 })).toHaveLength(0);
    expect(buildAlerts({ ...EMPTY, bills }, { today: TODAY, billDueSoonDays: 10 })).toHaveLength(1);
  });
});

describe('buildAlerts — budgets', () => {
  it('warns when over budget and reports the overage', () => {
    const budgets = [
      { categoryId: 5, categoryName: 'Dining', budget: 20000, actual: 26000, over: true },
    ];
    const [a] = buildAlerts({ ...EMPTY, budgets }, { today: TODAY });
    expect(a).toMatchObject({ kind: 'budget-over', severity: 'warning', amount: 6000 });
  });

  it('gives an info alert when nearly spent, and remaining as amount', () => {
    const budgets = [
      { categoryId: 5, categoryName: 'Dining', budget: 20000, actual: 19000, over: false },
    ];
    const [a] = buildAlerts({ ...EMPTY, budgets }, { today: TODAY });
    expect(a).toMatchObject({ kind: 'budget-near', severity: 'info', amount: 1000 });
  });

  it('stays quiet below the near threshold', () => {
    const budgets = [
      { categoryId: 5, categoryName: 'Dining', budget: 20000, actual: 15000, over: false },
    ];
    expect(buildAlerts({ ...EMPTY, budgets }, { today: TODAY })).toHaveLength(0);
  });
});

describe('buildAlerts — goals & balances', () => {
  it('warns only about active, incomplete, off-track goals', () => {
    const goals = [
      {
        id: 1,
        name: 'Behind',
        targetDate: '2026-12-01',
        amountRemaining: 50000,
        onTrack: false,
        complete: false,
        archived: false,
      },
      {
        id: 2,
        name: 'Fine',
        targetDate: '2026-12-01',
        amountRemaining: 50000,
        onTrack: true,
        complete: false,
        archived: false,
      },
      {
        id: 3,
        name: 'Archived',
        targetDate: '2026-12-01',
        amountRemaining: 50000,
        onTrack: false,
        complete: false,
        archived: true,
      },
    ];
    const alerts = buildAlerts({ ...EMPTY, goals }, { today: TODAY });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'goal-off-track', title: 'Behind', amount: 50000 });
  });

  it('warns on a negative spendable balance but not credit/loan', () => {
    const accounts = [
      { id: 1, name: 'Checking', type: 'checking', balance: -500 },
      { id: 2, name: 'Visa', type: 'credit_card', balance: -120000 },
      { id: 3, name: 'Mortgage', type: 'loan', balance: -30000000 },
      { id: 4, name: 'Savings', type: 'savings', balance: 100000 },
    ];
    const alerts = buildAlerts({ ...EMPTY, accounts }, { today: TODAY });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'low-balance', title: 'Checking', amount: -500 });
  });
});

describe('buildAlerts — balance drift', () => {
  const drift = (over: Partial<Parameters<typeof buildAlerts>[0]['balanceDrift']>[0] = {}) => ({
    accountId: 1,
    accountName: 'Checking',
    asOfDate: '2024-03-01',
    delta: -1500,
    resolved: false,
    ...over,
  });

  it('warns when the newest balance record disagrees with the ledger', () => {
    const alerts = buildAlerts({ ...EMPTY, balanceDrift: [drift()] }, { today: TODAY });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      kind: 'balance-drift',
      severity: 'warning',
      title: 'Checking',
      amount: -1500,
      date: '2024-03-01',
    });
  });

  it('stays quiet once an adjustment has closed the gap', () => {
    const alerts = buildAlerts(
      { ...EMPTY, balanceDrift: [drift({ resolved: true })] },
      { today: TODAY },
    );
    expect(alerts).toHaveLength(0);
  });

  it('stays quiet when the ledger already agrees', () => {
    const alerts = buildAlerts({ ...EMPTY, balanceDrift: [drift({ delta: 0 })] }, { today: TODAY });
    expect(alerts).toHaveLength(0);
  });

  it('keys the alert by account and date so a later record is a new notice', () => {
    const alerts = buildAlerts(
      {
        ...EMPTY,
        balanceDrift: [drift(), drift({ accountId: 2, accountName: 'Savings', asOfDate: '2024-04-01' })],
      },
      { today: TODAY },
    );
    expect(alerts.map((a) => a.id)).toEqual([
      'balance-drift:1:2024-03-01',
      'balance-drift:2:2024-04-01',
    ]);
  });
});

describe('buildAlerts — reward elections', () => {
  it('reminds about an election starting soon and an active election expiring soon', () => {
    const alerts = buildAlerts(
      {
        ...EMPTY,
        rewardElections: [
          {
            id: 1,
            key: 'paypal-monthly-category',
            effectiveFrom: '2026-07-15',
            effectiveTo: '2026-07-31',
          },
          {
            id: 2,
            key: 'cash-plus-quarterly',
            effectiveFrom: '2026-06-01',
            effectiveTo: '2026-07-20',
          },
        ],
      },
      { today: TODAY, rewardElectionDueDays: 14 },
    );
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'reward-election-start:1',
          title: 'Activate reward categories (paypal-monthly-category)',
          days: 3,
        }),
        expect.objectContaining({
          id: 'reward-election-expiry:2',
          title: 'Renew reward categories (cash-plus-quarterly)',
          days: 8,
        }),
      ]),
    );
  });

  it('stays quiet for distant and open-ended elections', () => {
    const alerts = buildAlerts(
      {
        ...EMPTY,
        rewardElections: [
          {
            id: 1,
            key: 'later',
            effectiveFrom: '2026-08-01',
            effectiveTo: null,
          },
          {
            id: 2,
            key: 'expired',
            effectiveFrom: '2026-01-01',
            effectiveTo: '2026-06-30',
          },
        ],
      },
      { today: TODAY },
    );
    expect(alerts).toEqual([]);
  });
});

describe('buildAlerts — missing reward selections', () => {
  it('surfaces a missing current selection and deduplicates coordinated keys', () => {
    const alerts = buildAlerts(
      {
        ...EMPTY,
        rewardSelections: [
          {
            productId: 'us-bank-cash-plus',
            productVersionId: 'us-bank-cash-plus-v2024-11-01',
            productName: 'U.S. Bank Cash+',
            workflowId: 'us-bank-quarterly',
            workflowLabel: 'Quarterly category selection',
            electionKey: 'five-percent',
            cadence: 'quarterly',
            activationWindowDays: 21,
            effectiveFrom: '2026-07-01',
            effectiveTo: '2026-09-30',
            status: 'missing',
          },
          {
            productId: 'us-bank-cash-plus',
            productVersionId: 'us-bank-cash-plus-v2024-11-01',
            productName: 'U.S. Bank Cash+',
            workflowId: 'us-bank-quarterly',
            workflowLabel: 'Quarterly category selection',
            electionKey: 'two-percent',
            cadence: 'quarterly',
            activationWindowDays: 21,
            effectiveFrom: '2026-07-01',
            effectiveTo: '2026-09-30',
            status: 'missing',
          },
        ],
      },
      { today: TODAY },
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: 'reward-selection-missing:us-bank-cash-plus:us-bank-cash-plus-v2024-11-01:us-bank-quarterly:2026-07-01',
      kind: 'reward-selection-missing',
      title: 'U.S. Bank Cash+: Quarterly category selection',
      days: -11,
    });
  });

  it('only warns about a missing upcoming period inside its activation window', () => {
    const base = {
      productId: 'paypal-debit-card',
      productVersionId: 'paypal-debit-card-v2026-08-09',
      productName: 'PayPal Debit Card',
      workflowId: 'paypal-monthly',
      workflowLabel: 'Monthly category selection',
      electionKey: 'monthly',
      cadence: 'monthly' as const,
      activationWindowDays: 14,
      effectiveTo: '2026-08-31',
      status: 'upcoming' as const,
    };
    expect(
      buildAlerts(
        {
          ...EMPTY,
          rewardSelections: [
            { ...base, effectiveFrom: '2026-07-15' },
            { ...base, effectiveFrom: '2026-08-01' },
            { ...base, effectiveFrom: '2026-09-01' },
            { ...base, effectiveFrom: '2026-10-01' },
          ],
        },
        { today: TODAY },
      ).filter((alert) => alert.kind === 'reward-selection-missing'),
    ).toHaveLength(1);
  });
});

describe('buildAlerts — reward caps', () => {
  it('surfaces near and reached caps with evaluator evidence and deduplicates shared pools', () => {
    const alerts = buildAlerts(
      {
        ...EMPTY,
        rewardCaps: [
          {
            accountId: 1,
            accountName: 'Cash card',
            productId: 'cash-card',
            productVersionId: 'cash-card-v1',
            productName: 'Cash card',
            capId: 'groceries-cap',
            poolId: 'shared-groceries',
            periodKey: '2026-07',
            limitMinor: 100_000,
            usedMinor: 92_000,
            remainingMinor: 8_000,
            complete: true,
            evidenceDate: TODAY,
          },
          {
            accountId: 1,
            accountName: 'Cash card',
            productId: 'cash-card',
            productVersionId: 'cash-card-v1',
            productName: 'Cash card',
            capId: 'shared-cap-duplicate',
            poolId: 'shared-groceries',
            periodKey: '2026-07',
            limitMinor: 100_000,
            usedMinor: 94_000,
            remainingMinor: 6_000,
            complete: true,
            evidenceDate: TODAY,
          },
          {
            accountId: 2,
            accountName: 'Incomplete card',
            productId: 'other',
            productVersionId: 'other-v1',
            productName: 'Other',
            capId: 'other-cap',
            poolId: 'other-cap',
            periodKey: '2026-07',
            limitMinor: 100_000,
            usedMinor: 100_000,
            remainingMinor: 0,
            complete: false,
            evidenceDate: TODAY,
          },
        ],
      },
      { today: TODAY, rewardCapNearFraction: 0.9 },
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: 'reward-cap-near:1:shared-groceries:2026-07',
      kind: 'reward-cap-near',
      amount: 6_000,
      evidenceDate: TODAY,
    });
    expect(alerts[0]?.reason).toContain('94000');
  });

  it('uses a reached warning and stays quiet below the configured near threshold', () => {
    const cap = {
      accountId: 1,
      accountName: 'Cash card',
      productId: 'cash-card',
      productVersionId: 'cash-card-v1',
      productName: 'Cash card',
      capId: 'cap',
      poolId: 'cap',
      periodKey: '2026',
      limitMinor: 100_000,
      usedMinor: 100_000,
      remainingMinor: 0,
      complete: true,
      evidenceDate: TODAY,
    } as const;
    expect(buildAlerts({ ...EMPTY, rewardCaps: [cap] }, { today: TODAY })[0]).toMatchObject({
      kind: 'reward-cap-reached',
      severity: 'warning',
    });
    expect(
      buildAlerts(
        { ...EMPTY, rewardCaps: [{ ...cap, usedMinor: 50_000, remainingMinor: 50_000 }] },
        { today: TODAY, rewardCapNearFraction: 0.75 },
      ),
    ).toEqual([]);
  });
});

describe('buildAlerts — ranking', () => {
  it('orders by severity, then soonest date, dateless last, then name', () => {
    const alerts = buildAlerts(
      {
        bills: [
          {
            id: 1,
            name: 'Overdue',
            amount: 1000,
            dueDate: '2026-07-05',
            overdue: true,
            paid: false,
          },
          { id: 2, name: 'Due', amount: 1000, dueDate: '2026-07-13', overdue: false, paid: false },
        ],
        budgets: [{ categoryId: 9, categoryName: 'Zzz', budget: 100, actual: 200, over: true }],
        goals: [],
        accounts: [{ id: 3, name: 'Aaa checking', type: 'checking', balance: -100 }],
      },
      { today: TODAY },
    );
    // critical first; among warnings the dated bill leads the dateless ones,
    // which then tie-break by title ('Aaa checking' < 'Zzz').
    expect(alerts.map((a) => a.kind)).toEqual([
      'bill-overdue',
      'bill-due-soon',
      'low-balance',
      'budget-over',
    ]);
  });
});
