import { useQuery } from '@tanstack/react-query';
import { DATE_RANGE_PRESETS } from '@shiso/core';
import { api } from '../api';
import { useAppStore } from '../store';
import { inputClass } from './ui';

/**
 * Global dashboard control bar: date range (presets + custom) and an account
 * multi-select. Writes straight to the shared filter store, so every chart that
 * reads `toAnalyticsFilter(filter)` re-queries in lockstep. Category filtering
 * lives on the Transactions view (it's meaningless against category-breakdown
 * charts), reachable here via chart drill-down.
 */
export function ControlBar() {
  const filter = useAppStore((s) => s.filter);
  const setFilter = useAppStore((s) => s.setFilter);
  const resetFilter = useAppStore((s) => s.resetFilter);
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });

  const allAccounts = filter.accountIds.length === 0;
  const toggleAccount = (id: number) => {
    const set = new Set(filter.accountIds);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    setFilter({ accountIds: [...set] });
  };

  const dirty =
    filter.preset !== 'all' || filter.accountIds.length > 0 || filter.from != null || filter.to != null;

  return (
    <div
      className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      data-testid="control-bar"
    >
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-500">Date range</span>
        <select
          className={`${inputClass} w-44`}
          data-testid="date-preset"
          value={filter.preset}
          onChange={(e) => setFilter({ preset: e.target.value as typeof filter.preset })}
        >
          {DATE_RANGE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>

      {filter.preset === 'custom' && (
        <>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">From</span>
            <input
              type="date"
              className={`${inputClass} w-40`}
              data-testid="date-from"
              value={filter.from ?? ''}
              onChange={(e) => setFilter({ from: e.target.value || undefined })}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">To</span>
            <input
              type="date"
              className={`${inputClass} w-40`}
              data-testid="date-to"
              value={filter.to ?? ''}
              onChange={(e) => setFilter({ to: e.target.value || undefined })}
            />
          </label>
        </>
      )}

      <div className="min-w-0">
        <span className="mb-1 block text-xs font-medium text-slate-500">Accounts</span>
        <div className="flex flex-wrap items-center gap-1.5" data-testid="account-filter">
          <Chip active={allAccounts} onClick={() => setFilter({ accountIds: [] })}>
            All
          </Chip>
          {accounts.data?.map((a) => (
            <Chip
              key={a.id}
              active={!allAccounts && filter.accountIds.includes(a.id)}
              onClick={() => toggleAccount(a.id)}
            >
              {a.name}
            </Chip>
          ))}
        </div>
      </div>

      {dirty && (
        <button
          onClick={resetFilter}
          className="ml-auto self-center text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          data-testid="reset-filter"
        >
          Reset
        </button>
      )}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
        active
          ? 'bg-emerald-600 text-white'
          : 'border border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}
