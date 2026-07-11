import { useQuery } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, queryState } from '../components/ui';
import { ControlBar } from '../components/ControlBar';
import { useAppStore, toAnalyticsFilter } from '../store';

export default function Merchants() {
  const dashFilter = useAppStore((s) => s.filter);
  const openTransactions = useAppStore((s) => s.openTransactions);
  const filter = toAnalyticsFilter(dashFilter);
  const key = JSON.stringify(filter);

  const merchants = useQuery({ queryKey: ['merchants', key], queryFn: () => api.spendingByMerchant(filter) });

  // Drill into Transactions filtered to this merchant, carrying the current scope.
  const drill = (merchant: string) =>
    openTransactions({ merchant, accountIds: filter.accountIds, from: filter.from, to: filter.to });

  const rows = merchants.data ?? [];
  const grandTotal = rows.reduce((s, m) => s + m.total, 0);

  return (
    <div className="p-6">
      <PageHeader title="Merchants" subtitle="Who you spend the most with" />

      <ControlBar />

      <Card>
        {queryState(merchants) ??
          (rows.length === 0 ? (
            <Empty title="No merchant spending in range" hint="Import transactions or widen the filter above." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400">
                    <th scope="col" className="py-2">Merchant</th>
                    <th scope="col" className="text-right">Transactions</th>
                    <th scope="col" className="text-right">Total spend</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr
                      key={m.merchant || '(no merchant)'}
                      data-testid={`merchant-row-${m.merchant}`}
                      className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                      onClick={() => drill(m.merchant)}
                    >
                      <td className="py-2 font-medium">{m.merchant || '(no merchant)'}</td>
                      <td className="text-right text-slate-500">{m.count}</td>
                      <td className="text-right font-medium text-rose-600">{formatCurrency(m.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 dark:border-slate-700">
                    <td className="py-2 text-xs uppercase text-slate-400">Total</td>
                    <td />
                    <td className="text-right font-semibold">{formatCurrency(grandTotal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}
      </Card>
    </div>
  );
}
