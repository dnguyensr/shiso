import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  const qc = useQueryClient();
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => api.listAlerts() });
  const dismissals = useQuery({
    queryKey: ['alertDismissals'],
    queryFn: () => api.listAlertDismissals(),
  });
  const dismiss = useMutation({
    mutationFn: (alertId: string) => api.dismissAlert(alertId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['alertDismissals'] });
    },
  });
  const restore = useMutation({
    mutationFn: (alertId: string) => api.restoreAlert(alertId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['alertDismissals'] });
    },
  });
  const rows = alerts.data ?? [];
  const openAlertTarget = (kind: AlertDTO['kind']) => {
    setView(ALERT_TARGET[kind]);
    if (kind === 'reward-election-due' || kind === 'reward-selection-missing') {
      window.setTimeout(
        () => document.getElementById('reward-election-setup')?.scrollIntoView({ block: 'start' }),
        50,
      );
    } else if (kind === 'reward-cap-near' || kind === 'reward-cap-reached') {
      window.setTimeout(
        () => document.getElementById('reward-readiness-setup')?.scrollIntoView({ block: 'start' }),
        50,
      );
    }
  };

  return (
    <div className="p-6">
      <PageHeader
        title="Alerts"
        subtitle="Bills, budgets, goals, balances, and reward-readiness inputs from your local data"
      />

      <div className="max-w-2xl">
        <Card>
          {queryState(alerts) ??
            (rows.length === 0 ? (
              <Empty
                title="All clear"
                hint="No overdue bills, budget overruns, missing reward selections, cap warnings, or low balances right now."
              />
            ) : (
              <ul className="space-y-2" data-testid="alert-list">
                {rows.map((a) => (
                  <li key={a.id}>
                    <div
                      className={`flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition hover:brightness-[0.98] dark:hover:brightness-125 ${SEVERITY_STYLE[a.severity]}`}
                    >
                      <button
                        type="button"
                        data-testid={`alert-${a.id}`}
                        onClick={() => openAlertTarget(a.kind)}
                        className="flex min-w-0 flex-1 items-start gap-3 text-left"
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
                          {a.reason && (
                            <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                              {a.reason}
                            </span>
                          )}
                          {a.evidenceDate && (
                            <span className="mt-1 block text-[11px] text-slate-400">
                              Local evidence through {a.evidenceDate}
                            </span>
                          )}
                        </span>
                      </button>
                      <span className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          onClick={() => dismiss.mutate(a.id)}
                          disabled={dismiss.isPending}
                        >
                          Dismiss
                        </button>
                        <span aria-hidden className="mt-0.5 text-xs text-slate-400">
                          →
                        </span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ))}
        </Card>
        {(dismissals.data ?? []).length > 0 && (
          <Card title="Dismissed alerts" className="mt-4">
            <ul className="space-y-2" data-testid="dismissed-alert-list">
              {(dismissals.data ?? []).map((dismissal) => (
                <li
                  key={dismissal.alertId}
                  className="flex items-center justify-between gap-3 rounded border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                >
                  <span className="min-w-0 truncate text-slate-500">
                    {dismissal.alertId} · dismissed {dismissal.dismissedAt}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 text-emerald-700 hover:underline dark:text-emerald-400"
                    onClick={() => restore.mutate(dismissal.alertId)}
                    disabled={restore.isPending}
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
