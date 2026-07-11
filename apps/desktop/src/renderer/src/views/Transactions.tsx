import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, inputClass, queryState } from '../components/ui';
import { useAppStore } from '../store';
import type { TxnQuery } from '../../../shared/api';

// Category dropdown encodes three states: all / only-uncategorized / a specific id.
const ALL = '';
const UNCAT = 'uncat';
function encodeCat(id: number | null | undefined): string {
  if (id === undefined) return ALL;
  if (id === null) return UNCAT;
  return String(id);
}
function decodeCat(v: string): number | null | undefined {
  if (v === ALL) return undefined;
  if (v === UNCAT) return null;
  return Number(v);
}

export default function Transactions() {
  const qc = useQueryClient();
  // A drill-down from the dashboard seeds account/date/category on first render.
  const consumeDrill = useAppStore((s) => s.consumeDrill);
  const [drill] = useState<TxnQuery | null>(() => consumeDrill());

  const [search, setSearch] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null | undefined>(drill?.categoryId);
  const [accountIds, setAccountIds] = useState<number[]>(drill?.accountIds ?? []);
  const [from, setFrom] = useState<string | undefined>(drill?.from);
  const [to, setTo] = useState<string | undefined>(drill?.to);

  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });

  const query: TxnQuery = {
    search: search || undefined,
    needsReview: reviewOnly || undefined,
    categoryId,
    accountIds: accountIds.length ? accountIds : undefined,
    from,
    to,
    limit: 200,
  };
  const txns = useQuery({
    queryKey: ['transactions', query],
    queryFn: () => api.listTransactions(query),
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

  const accountName = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of accounts.data ?? []) m.set(a.id, a.name);
    return m;
  }, [accounts.data]);

  const accountCurrency = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of accounts.data ?? []) m.set(a.id, a.currency);
    return m;
  }, [accounts.data]);

  // A date/account scope can only arrive via drill-down; surface it as clearable chips.
  const scopeChips: string[] = [];
  if (from || to) scopeChips.push(`${from ?? '…'} → ${to ?? '…'}`);
  for (const id of accountIds) scopeChips.push(accountName.get(id) ?? `Account ${id}`);
  const scoped = scopeChips.length > 0;
  const clearScope = () => {
    setFrom(undefined);
    setTo(undefined);
    setAccountIds([]);
  };

  return (
    <div className="p-6">
      <PageHeader title="Transactions" subtitle={`${txns.data?.total ?? 0} total`} />

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            className={`${inputClass} max-w-xs`}
            data-testid="txn-search"
            placeholder="Search description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className={`${inputClass} w-48`}
            data-testid="txn-category-filter"
            value={encodeCat(categoryId)}
            onChange={(e) => setCategoryId(decodeCat(e.target.value))}
          >
            <option value={ALL}>All categories</option>
            <option value={UNCAT}>Uncategorized</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-500">
            <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
            Needs review only
          </label>
        </div>

        {scoped && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs" data-testid="txn-scope">
            <span className="text-slate-400">Filtered from dashboard:</span>
            {scopeChips.map((c) => (
              <span
                key={c}
                className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                {c}
              </span>
            ))}
            <button
              className="text-slate-500 underline hover:text-slate-700"
              data-testid="txn-clear-scope"
              onClick={clearScope}
            >
              clear
            </button>
          </div>
        )}

        {queryState(txns) ??
          ((txns.data?.rows.length ?? 0) === 0 ? (
          <Empty title="No transactions" hint="Import a CSV or adjust the filters above." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-400">
                  <th scope="col" className="py-2">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col">Category</th>
                  <th scope="col" className="text-center">Transfer</th>
                  <th scope="col" className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {txns.data!.rows.map((t) => (
                  <tr
                    key={t.id}
                    data-testid={`txn-row-${t.id}`}
                    className={`border-t border-slate-100 dark:border-slate-800 ${t.needsReview ? 'bg-amber-50/60 dark:bg-amber-950/30' : ''}`}
                  >
                    <td className="py-1.5 whitespace-nowrap">{t.postedDate}</td>
                    <td className="max-w-md truncate" title={t.description}>
                      {t.description}
                    </td>
                    <td>
                      <select
                        className="rounded border border-slate-200 bg-transparent px-2 py-1 text-xs dark:border-slate-700"
                        data-testid={`txn-category-${t.id}`}
                        aria-label="Category"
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
                        data-testid={`txn-transfer-${t.id}`}
                        aria-label="Mark as transfer"
                        checked={t.isTransfer}
                        onChange={(e) => setTransfer.mutate({ id: t.id, isTransfer: e.target.checked })}
                      />
                    </td>
                    <td className={`text-right font-medium ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {formatCurrency(t.amount, accountCurrency.get(t.accountId))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </Card>
    </div>
  );
}
