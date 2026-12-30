import { formatCurrency } from './api';
import type { View } from './store';
import type { AlertDTO, AlertKind } from '../../shared/api';

/** Which view each alert links to when clicked. */
export const ALERT_TARGET: Record<AlertKind, View> = {
  'bill-overdue': 'bills',
  'bill-due-soon': 'bills',
  'budget-over': 'budgets',
  'budget-near': 'budgets',
  'goal-off-track': 'goals',
  'low-balance': 'accounts',
  'balance-drift': 'accounts',
  'reward-election-due': 'rewards',
  'reward-selection-missing': 'rewards',
  'reward-cap-near': 'rewards',
  'reward-cap-reached': 'rewards',
};

/** A one-line human summary shared by the feed, dashboard, and notifications. */
export function alertMessage(a: AlertDTO): string {
  const money = formatCurrency(Math.abs(a.amount));
  const when = a.days === 0 ? 'today' : a.days != null && a.days > 0 ? `in ${a.days}d` : null;
  switch (a.kind) {
    case 'bill-overdue': {
      const ago = a.days != null ? `${-a.days}d ago` : 'recently';
      return `${a.title} — ${money} was due ${a.date} (${ago}).`;
    }
    case 'bill-due-soon':
      return `${a.title} — ${money} due ${a.date}${when ? ` (${when})` : ''}.`;
    case 'budget-over':
      return `${a.title} is over budget by ${money} this month.`;
    case 'budget-near':
      return `${a.title} — only ${money} left in this month's budget.`;
    case 'goal-off-track':
      return `${a.title} is behind pace${a.date ? ` for ${a.date}` : ''} — ${money} to go.`;
    case 'low-balance':
      return `${a.title} balance is ${a.amount < 0 ? '−' : ''}${money}.`;
    case 'balance-drift':
      // amount > 0 means the ledger is short of what the account really held.
      return `${a.title} — your records for ${a.date} are ${money} ${a.amount > 0 ? 'below' : 'above'} the balance on file.`;
    case 'reward-election-due':
      return `${a.title}${a.date ? ` for ${a.date}` : ''}${when ? ` (${when})` : ''}.`;
    case 'reward-selection-missing':
      return `Select reward categories for ${a.title}${when ? ` (${when})` : ' for the current period'}.`;
    case 'reward-cap-near':
      return `${a.title} is near its evaluated cap — ${money} remaining.`;
    case 'reward-cap-reached':
      return `${a.title} has reached its evaluated cap for ${a.evidenceDate ?? 'this period'}.`;
  }
}
