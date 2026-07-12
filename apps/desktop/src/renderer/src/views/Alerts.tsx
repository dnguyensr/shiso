import { useQuery } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, Empty, PageHeader, queryState } from '../components/ui';
import { useAppStore, type View } from '../store';
import type { AlertDTO, AlertKind, AlertSeverity } from '../../../shared/api';

/** Which view each alert links to when clicked. */
export const ALERT_TARGET: Record<AlertKind, View> = {
  'bill-overdue': 'bills',
  'bill-due-soon': 'bills',
  'budget-over': 'budgets',
  'budget-near': 'budgets',
  'goal-off-track': 'goals',
  'low-balance': 'accounts',
};

const ICON: Record<AlertSeverity, string> = { critical: '🔴', warning: '🟠', info: '🔵' };

/** A one-line human summary of an alert. Shared by the feed and native notifications. */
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
  }
}

const SEVERITY_STYLE: Record<AlertSeverity, string> = {
  critical: 'border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30',
  warning: 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30',
  info: 'border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/30',
};

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  critical: 'Needs attention',
  warning: 'Heads up',
  info: 'For your info',
};

export default function Alerts() {
  const setView = useAppStore((s) => s.setView);
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => api.listAlerts() });
  const rows = alerts.data ?? [];

  return (
    <div className="p-6">
      <PageHeader title="Alerts" subtitle="Overdue bills, budget overruns, off-track goals, and low balances — from your own ledger" />

      <div className="max-w-2xl">
        <Card>
          {queryState(alerts) ??
            (rows.length === 0 ? (
              <Empty title="All clear" hint="No overdue bills, budget overruns, or low balances right now." />
            ) : (
              <ul className="space-y-2" data-testid="alert-list">
                {rows.map((a) => (
                  <li key={a.id}>
                    <button
                      data-testid={`alert-${a.id}`}
                      onClick={() => setView(ALERT_TARGET[a.kind])}
                      className={`flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition hover:brightness-[0.98] dark:hover:brightness-125 ${SEVERITY_STYLE[a.severity]}`}
                    >
                      <span aria-hidden className="mt-0.5 text-sm">
                        {ICON[a.severity]}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-slate-800 dark:text-slate-100">{alertMessage(a)}</span>
                        <span className="text-xs uppercase tracking-wide text-slate-400">{SEVERITY_LABEL[a.severity]}</span>
                      </span>
                      <span aria-hidden className="mt-0.5 text-xs text-slate-400">
                        →
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </Card>
      </div>
    </div>
  );
}
