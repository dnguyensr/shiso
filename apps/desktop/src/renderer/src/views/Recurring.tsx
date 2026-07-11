import { useQuery } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, queryState } from '../components/ui';
import { useAppStore } from '../store';
import type { RecurringSeries } from '../../../shared/api';

const CADENCE_LABEL: Record<RecurringSeries['cadence'], string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

const todayISO = () => new Date().toISOString().slice(0, 10);
/** Whole days from today to an ISO date (negative = overdue). */
function daysUntil(date: string): number {
  const DAY = 86400000;
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayISO()}T00:00:00Z`)) / DAY);
}

export default function Recurring() {
  const openTransactions = useAppStore((s) => s.openTransactions);
  const recurring = useQuery({ queryKey: ['recurring'], queryFn: () => api.listRecurring() });

  const rows = recurring.data ?? [];
  const monthlyEquivalent = rows.reduce((sum, r) => {
    // Rough monthly-normalized spend, expenses only, for a headline figure.
    if (r.typicalAmount >= 0) return sum;
    const perMonth = (Math.abs(r.typicalAmount) * 30) / r.intervalDays;
    return sum + perMonth;
  }, 0);

  return (
    <div className="p-6">
      <PageHeader title="Recurring" subtitle="Subscriptions, bills, and paychecks detected from your history" />

      {rows.length > 0 && (
        <div className="mb-4 text-sm text-slate-500">
          Est. recurring spend:{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {formatCurrency(Math.round(monthlyEquivalent))}
          </span>{' '}
          / month
        </div>
      )}

      <Card>
        {queryState(recurring) ??
          (rows.length === 0 ? (
            <Empty
              title="No recurring transactions detected"
              hint="Import a few months of history — repeating merchants show up here automatically."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400">
                    <th scope="col" className="py-2">Merchant</th>
                    <th scope="col">Cadence</th>
                    <th scope="col" className="text-right">Typical</th>
                    <th scope="col">Next</th>
                    <th scope="col" className="text-right">Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const due = daysUntil(r.nextDate);
                    const soon = due >= 0 && due <= 14;
                    return (
                      <tr
                        key={r.merchant}
                        data-testid={`recurring-row-${r.merchant}`}
                        className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                        onClick={() => openTransactions({ merchant: r.merchant })}
                      >
                        <td className="py-2 font-medium">
                          {r.merchant}
                          {r.priceChange && (
                            <span
                              className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                              data-testid={`recurring-pricechange-${r.merchant}`}
                              title={`${formatCurrency(r.priceChange.from)} → ${formatCurrency(r.priceChange.to)}`}
                            >
                              price changed
                            </span>
                          )}
                        </td>
                        <td className="text-slate-500">{CADENCE_LABEL[r.cadence]}</td>
                        <td className={`text-right font-medium ${r.typicalAmount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {r.amountVaries && <span className="text-slate-400">~</span>}
                          {formatCurrency(r.typicalAmount)}
                        </td>
                        <td>
                          <span className={soon ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-slate-500'}>
                            {r.nextDate}
                          </span>
                          {soon && <span className="ml-1 text-xs text-slate-400">({due === 0 ? 'today' : `${due}d`})</span>}
                        </td>
                        <td className="text-right text-slate-500">{r.occurrences}×</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
      </Card>
    </div>
  );
}
