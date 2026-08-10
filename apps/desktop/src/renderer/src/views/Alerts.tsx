import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Card, Empty, PageHeader, queryState } from '../components/ui';
import { useAppStore } from '../store';
import { ALERT_TARGET, alertMessage } from '../alerts';
import type { AlertDTO, AlertSeverity } from '../../../shared/api';

const ICON: Record<AlertSeverity, string> = { critical: '🔴', warning: '🟠', info: '🔵' };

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
  const openAlertTarget = (kind: AlertDTO['kind']) => {
    setView(ALERT_TARGET[kind]);
    if (kind === 'reward-election-due' || kind === 'reward-selection-missing') {
      window.setTimeout(
        () => document.getElementById('reward-election-setup')?.scrollIntoView({ block: 'start' }),
        50,
      );
    }
  };

  return (
    <div className="p-6">
      <PageHeader
        title="Alerts"
        subtitle="Bills, budgets, goals, balances, and reward-category activation status from your local data"
      />

      <div className="max-w-2xl">
        <Card>
          {queryState(alerts) ??
            (rows.length === 0 ? (
              <Empty
                title="All clear"
                hint="No overdue bills, budget overruns, missing reward selections, or low balances right now."
              />
            ) : (
              <ul className="space-y-2" data-testid="alert-list">
                {rows.map((a) => (
                  <li key={a.id}>
                    <button
                      data-testid={`alert-${a.id}`}
                      onClick={() => openAlertTarget(a.kind)}
                      className={`flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition hover:brightness-[0.98] dark:hover:brightness-125 ${SEVERITY_STYLE[a.severity]}`}
                    >
                      <span aria-hidden className="mt-0.5 text-sm">
                        {ICON[a.severity]}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-slate-800 dark:text-slate-100">
                          {alertMessage(a)}
                        </span>
                        <span className="text-xs uppercase tracking-wide text-slate-400">
                          {SEVERITY_LABEL[a.severity]}
                        </span>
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
