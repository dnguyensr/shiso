import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, queryState, inputClass } from '../components/ui';
import type { CostBasisMethod } from '../../../shared/api';

const METHODS: { value: CostBasisMethod; label: string }[] = [
  { value: 'fifo', label: 'FIFO' },
  { value: 'lifo', label: 'LIFO' },
  { value: 'average', label: 'Average cost' },
];

/** Micro-shares (QUANTITY_SCALE) → a trimmed share count string. */
function formatShares(microShares: number): string {
  return (microShares / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 6 });
}

/** Per-share average cost in minor units, from total basis over micro-shares. */
function avgCostPerShare(basis: number, microShares: number): number {
  return microShares === 0 ? 0 : Math.round((basis * 1_000_000) / microShares);
}

function GainCell({ value }: { value: number }) {
  const cls = value > 0 ? 'text-emerald-600' : value < 0 ? 'text-rose-600' : 'text-slate-500';
  const sign = value > 0 ? '+' : '';
  return <span className={`font-medium ${cls}`}>{sign}{formatCurrency(value)}</span>;
}

export default function Investments() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const [accountId, setAccountId] = useState<number | 'all'>('all');

  const invAccounts = (accounts.data ?? []).filter((a) => a.type === 'investment');
  const selected = accountId === 'all' ? null : invAccounts.find((a) => a.id === accountId) ?? null;

  const report = useQuery({
    queryKey: ['investmentReport', accountId],
    queryFn: () => api.getInvestmentReport(accountId === 'all' ? undefined : accountId),
  });
  const snapshots = useQuery({
    queryKey: ['holdingSnapshots', accountId],
    queryFn: () => api.listHoldingSnapshots(accountId === 'all' ? undefined : accountId),
  });

  const setMethod = useMutation({
    mutationFn: (method: CostBasisMethod) => api.updateAccount(accountId as number, { costBasisMethod: method }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] });
      qc.invalidateQueries({ queryKey: ['investmentReport'] });
    },
  });

  const priceConfig = useQuery({ queryKey: ['priceConfig'], queryFn: () => api.getPriceConfig() });
  const pricesEnabled = !!priceConfig.data?.enabled && !!priceConfig.data?.apiKey;

  const [refreshMsg, setRefreshMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const refresh = useMutation({
    mutationFn: () => api.refreshPrices(accountId === 'all' ? undefined : accountId),
    onSuccess: (r) => {
      const parts = [`Updated ${r.updated}`];
      if (r.unresolved.length) parts.push(`couldn't resolve ${r.unresolved.join(', ')}`);
      setRefreshMsg({ tone: 'ok', text: parts.join(' · ') });
      qc.invalidateQueries({ queryKey: ['investmentReport'] });
    },
    onError: (e) => setRefreshMsg({ tone: 'error', text: (e as Error).message }),
  });
  const undoSnapshot = useMutation({
    mutationFn: (snapshotId: number) => api.undoHoldingSnapshot(snapshotId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['holdingSnapshots'] });
      qc.invalidateQueries({ queryKey: ['investmentReport'] });
      qc.invalidateQueries({ queryKey: ['netWorth'] });
    },
  });

  const data = report.data;
  const holdings = data?.holdings ?? [];
  const realized = data?.realized ?? [];

  const totalBasis = holdings.reduce((s, h) => s + h.basis, 0);
  const priced = holdings.filter((h) => h.marketValue != null);
  const hasPrices = priced.length > 0;
  const totalMarketValue = priced.reduce((s, h) => s + (h.marketValue ?? 0), 0);
  const totalUnrealized = priced.reduce((s, h) => s + (h.unrealized ?? 0), 0);
  // Most recent mark timestamp across holdings (a date or ISO string from the provider).
  const pricesAsOf = holdings.reduce<string | null>(
    (a, h) => (h.lastPriceAt && (a == null || h.lastPriceAt > a) ? h.lastPriceAt : a),
    null,
  );
  const realizedTotal = realized.reduce((s, r) => s + r.gain, 0);
  const shortTotal = realized.filter((r) => r.term === 'short').reduce((s, r) => s + r.gain, 0);
  const longTotal = realized.filter((r) => r.term === 'long').reduce((s, r) => s + r.gain, 0);

  return (
    <div className="p-6">
      <PageHeader
        title="Investments"
        subtitle="Snapshot-backed holdings plus realized gains and income from your private, offline ledger"
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-sm text-slate-500">
          Account&nbsp;
          <select
            data-testid="inv-account-select"
            className={inputClass}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          >
            <option value="all">All investments</option>
            {invAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm text-slate-500">
          Cost basis&nbsp;
          <select
            data-testid="inv-method-select"
            className={inputClass}
            value={data?.method ?? 'fifo'}
            disabled={!selected}
            title={selected ? undefined : 'Select a specific account to set its cost-basis method'}
            onChange={(e) => setMethod.mutate(e.target.value as CostBasisMethod)}
          >
            {METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>

        {pricesEnabled ? (
          <button
            data-testid="refresh-prices"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {refresh.isPending ? 'Refreshing…' : '↻ Refresh prices'}
          </button>
        ) : (
          <span className="text-xs text-slate-400">
            Enable live prices in <span className="font-medium">Settings</span> for market value.
          </span>
        )}
        {pricesAsOf && <span className="text-xs text-slate-400">Prices as of {pricesAsOf.slice(0, 10)}</span>}
      </div>

      {refreshMsg && (
        <p
          data-testid="refresh-status"
          className={`mb-3 text-sm ${refreshMsg.tone === 'ok' ? 'text-emerald-600' : 'text-rose-600'}`}
        >
          {refreshMsg.text}
        </p>
      )}

      {queryState(report) ??
        (holdings.length === 0 && realized.length === 0 ? (
          <Empty
            title="No investment activity"
            hint="Import a brokerage transaction history (Schwab or Fidelity) to see holdings and realized gains."
          />
        ) : (
          <div className="space-y-4">
            {data && data.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700/50 dark:bg-amber-900/20 dark:text-amber-300">
                <p className="mb-1 font-medium">Valuation notes</p>
                <ul className="list-inside list-disc space-y-0.5">
                  {data.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Income summary */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Card>
                <p className="text-xs uppercase text-slate-400">Account value</p>
                <p className="mt-1 text-xl font-semibold">
                  {data?.accountValue != null ? formatCurrency(data.accountValue) : 'Unknown'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {data?.accountValueSource === 'snapshot_total'
                    ? 'Brokerage total'
                    : data?.accountValueSource === 'snapshot_components'
                      ? 'Positions + captured cash'
                      : data?.accountValueSource === 'ledger'
                        ? 'Transaction-ledger fallback'
                        : 'Mixed sources'}
                </p>
              </Card>
              <Card>
                <p className="text-xs uppercase text-slate-400">Dividends</p>
                <p className="mt-1 text-xl font-semibold text-emerald-600">{formatCurrency(data?.income.dividends ?? 0)}</p>
              </Card>
              <Card>
                <p className="text-xs uppercase text-slate-400">Interest</p>
                <p className="mt-1 text-xl font-semibold text-emerald-600">{formatCurrency(data?.income.interest ?? 0)}</p>
              </Card>
              <Card>
                <p className="text-xs uppercase text-slate-400">Fees</p>
                <p className="mt-1 text-xl font-semibold text-rose-600">{formatCurrency(data?.income.fees ?? 0)}</p>
              </Card>
            </div>

            {(snapshots.data?.length ?? 0) > 0 && (
              <Card>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold">Positions snapshots</h2>
                  <span className="text-xs text-slate-400">Newest statement wins per account</span>
                </div>
                <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {snapshots.data!.slice(0, 8).map((snapshot) => (
                    <li key={snapshot.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-medium">{snapshot.accountName}</span>
                        <span className="text-slate-500"> · {snapshot.effectiveDate} · {snapshot.holdingCount} holdings</span>
                        <span
                          className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
                            snapshot.completeness === 'complete'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                          }`}
                        >
                          {snapshot.completeness === 'complete' ? 'Complete' : 'Securities only'}
                        </span>
                      </div>
                      <button
                        className="text-xs text-rose-600 hover:underline"
                        disabled={undoSnapshot.isPending}
                        onClick={() =>
                          confirm(`Delete the ${snapshot.effectiveDate} snapshot for ${snapshot.accountName}?`) &&
                          undoSnapshot.mutate(snapshot.id)
                        }
                      >
                        Undo
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* Holdings */}
            <Card>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Holdings</h2>
                <span className="text-xs text-slate-400">
                  Cost basis {formatCurrency(totalBasis)}
                  {hasPrices && (
                    <>
                      {' '}
                      · Market value {formatCurrency(totalMarketValue)} · Unrealized <GainCell value={totalUnrealized} />
                    </>
                  )}
                </span>
              </div>
              {holdings.length === 0 ? (
                <Empty title="No open positions" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-slate-400">
                        <th scope="col" className="py-2">Symbol</th>
                        <th scope="col">Name</th>
                        <th scope="col" className="text-right">Shares</th>
                        <th scope="col" className="text-right">Avg cost</th>
                        <th scope="col" className="text-right">Cost basis</th>
                        {hasPrices && <th scope="col" className="text-right">Price</th>}
                        {hasPrices && <th scope="col" className="text-right">Market value</th>}
                        {hasPrices && <th scope="col" className="text-right">Unrealized</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {holdings.map((h) => (
                        <tr
                          key={h.symbol}
                          data-testid={`holding-row-${h.symbol}`}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td className="py-2 font-medium">
                            {h.symbol}
                            {h.unresolved && (
                              <span className="ml-1 text-amber-500" title="Price provider couldn't resolve this symbol">
                                ⚠
                              </span>
                            )}
                            <div className="text-[10px] font-normal uppercase tracking-wide text-slate-400">
                              {h.valuationSource}
                              {h.snapshotDate ? ` · ${h.snapshotDate}` : ''}
                            </div>
                          </td>
                          <td className="text-slate-500">{h.name || '—'}</td>
                          <td className="text-right tabular-nums">{formatShares(h.quantity)}</td>
                          <td className="text-right tabular-nums text-slate-500">
                            {formatCurrency(avgCostPerShare(h.basis, h.quantity))}
                          </td>
                          <td className="text-right font-medium tabular-nums">{formatCurrency(h.basis)}</td>
                          {hasPrices && (
                            <td className="text-right tabular-nums text-slate-500">
                              {h.lastPrice != null ? formatCurrency(h.lastPrice) : '—'}
                            </td>
                          )}
                          {hasPrices && (
                            <td className="text-right font-medium tabular-nums">
                              {h.marketValue != null ? formatCurrency(h.marketValue) : '—'}
                            </td>
                          )}
                          {hasPrices && (
                            <td className="text-right tabular-nums">
                              {h.unrealized != null ? <GainCell value={h.unrealized} /> : '—'}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Realized gains */}
            <Card>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Realized gains</h2>
                <span className="text-xs text-slate-400">
                  Short <GainCell value={shortTotal} /> · Long <GainCell value={longTotal} /> · Total{' '}
                  <GainCell value={realizedTotal} />
                </span>
              </div>
              {realized.length === 0 ? (
                <Empty title="No realized gains yet" hint="Gains appear here once you sell a position." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-slate-400">
                        <th scope="col" className="py-2">Sold</th>
                        <th scope="col">Symbol</th>
                        <th scope="col" className="text-right">Shares</th>
                        <th scope="col" className="text-right">Proceeds</th>
                        <th scope="col" className="text-right">Cost basis</th>
                        <th scope="col" className="text-right">Gain / loss</th>
                        <th scope="col" className="text-right">Term</th>
                      </tr>
                    </thead>
                    <tbody>
                      {realized.map((r, i) => (
                        <tr
                          key={`${r.symbol}-${r.soldDate}-${r.acquiredDate}-${i}`}
                          data-testid={`realized-row-${r.symbol}`}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td className="py-2 tabular-nums text-slate-500">{r.soldDate}</td>
                          <td className="font-medium">{r.symbol}</td>
                          <td className="text-right tabular-nums">{formatShares(r.quantity)}</td>
                          <td className="text-right tabular-nums">{formatCurrency(r.proceeds)}</td>
                          <td className="text-right tabular-nums">
                            {formatCurrency(r.basis)}
                            {!r.basisKnown && <span className="ml-1 text-amber-500" title="Cost basis unknown — assumed $0">*</span>}
                          </td>
                          <td className="text-right">
                            <GainCell value={r.gain} />
                          </td>
                          <td className="text-right">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                r.term === 'long'
                                  ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {r.term === 'long' ? 'Long' : 'Short'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        ))}
    </div>
  );
}
