import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, inputClass } from '../components/ui';

export default function Transactions() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);

  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });
  const txns = useQuery({
    queryKey: ['transactions', search, reviewOnly],
    queryFn: () => api.listTransactions({ search: search || undefined, needsReview: reviewOnly || undefined, limit: 200 }),
  });

  const setCategory = useMutation({
    mutationFn: ({ id, categoryId }: { id: number; categoryId: number | null }) =>
      api.setTransactionCategory(id, categoryId),
    onSuccess: () => qc.invalidateQueries(),
  });

  const setTransfer = useMutation({
    mutationFn: ({ id, isTransfer }: { id: number; isTransfer: boolean }) => api.setTransactionTransfer(id, isTransfer),
    onSuccess: () => qc.invalidateQueries(),
  });

  return (
    <div className="p-6">
      <PageHeader title="Transactions" subtitle={`${txns.data?.total ?? 0} total`} />

      <Card>
        <div className="mb-4 flex items-center gap-3">
          <input
            className={`${inputClass} max-w-xs`}
            placeholder="Search description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm text-slate-500">
            <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
            Needs review only
          </label>
        </div>

        {(txns.data?.rows.length ?? 0) === 0 ? (
          <Empty title="No transactions" hint="Import a CSV to see transactions here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-400">
                  <th className="py-2">Date</th>
                  <th>Description</th>
                  <th>Category</th>
                  <th className="text-center">Transfer</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {txns.data!.rows.map((t) => (
                  <tr
                    key={t.id}
                    className={`border-t border-slate-100 dark:border-slate-800 ${t.needsReview ? 'bg-amber-50/60 dark:bg-amber-950/30' : ''}`}
                  >
                    <td className="py-1.5 whitespace-nowrap">{t.postedDate}</td>
                    <td className="max-w-md truncate" title={t.description}>
                      {t.description}
                    </td>
                    <td>
                      <select
                        className="rounded border border-slate-200 bg-transparent px-2 py-1 text-xs dark:border-slate-700"
                        value={t.categoryId ?? ''}
                        onChange={(e) =>
                          setCategory.mutate({ id: t.id, categoryId: e.target.value ? Number(e.target.value) : null })
                        }
                      >
                        <option value="">Uncategorized</option>
                        {categories.data?.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        checked={t.isTransfer}
                        onChange={(e) => setTransfer.mutate({ id: t.id, isTransfer: e.target.checked })}
                      />
                    </td>
                    <td className={`text-right font-medium ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {formatCurrency(t.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
