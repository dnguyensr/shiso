import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { resolveDateRange, type DateRangePreset } from '@shiso/core';
import type { AnalyticsFilter, TxnQuery } from '../../shared/api';

export type View =
  | 'dashboard'
  | 'transactions'
  | 'merchants'
  | 'recurring'
  | 'reports'
  | 'budgets'
  | 'goals'
  | 'bills'
  | 'alerts'
  | 'categories'
  | 'tags'
  | 'rules'
  | 'review'
  | 'accounts'
  | 'adapters'
  | 'import'
  | 'settings';

/**
 * The global dashboard filter: date range (preset or custom) + account subset.
 * These are the dimensions the backend's `AnalyticsFilter` understands, so the
 * same selection threads through every chart. Persisted so a reload keeps the
 * user's view; the drill-down handoff below is deliberately transient.
 */
export interface DashboardFilter {
  preset: DateRangePreset;
  from?: string;
  to?: string;
  accountIds: number[];
}

const DEFAULT_FILTER: DashboardFilter = { preset: 'all', accountIds: [] };

/** User theme preference; 'system' follows the OS via prefers-color-scheme. */
export type ThemePref = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
}

function resolveTheme(pref: ThemePref): ResolvedTheme {
  return pref === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : pref;
}

/** Resolve the persisted filter into the concrete shape the backend accepts. */
export function toAnalyticsFilter(f: DashboardFilter): AnalyticsFilter {
  const range = resolveDateRange(f.preset, { from: f.from, to: f.to });
  return {
    accountIds: f.accountIds.length ? f.accountIds : undefined,
    from: range.from,
    to: range.to,
  };
}

interface AppState {
  view: View;
  setView: (view: View) => void;

  filter: DashboardFilter;
  setFilter: (patch: Partial<DashboardFilter>) => void;
  resetFilter: () => void;

  /** Pending pre-filtered Transactions query, set when drilling down from a chart. */
  drill: TxnQuery | null;
  /** Navigate to Transactions pre-filtered to `query`. */
  openTransactions: (query: TxnQuery) => void;
  /** Read and clear the pending drill-down (call once on the Transactions view). */
  consumeDrill: () => TxnQuery | null;

  /** Last adapter used to import into each account, so the wizard can default to it. */
  lastAdapterByAccount: Record<number, string>;
  rememberAdapter: (accountId: number, adapterId: string) => void;

  /** Theme preference and the currently applied (resolved) theme. */
  theme: ThemePref;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: ThemePref) => void;
  /** Recompute the resolved theme from the preference + OS and stamp it on <html>. */
  applyTheme: () => void;

  /** Fire native desktop notifications for new alerts while the app is open. Off by default. */
  notifications: boolean;
  setNotifications: (on: boolean) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      view: 'dashboard',
      setView: (view) => set({ view }),

      filter: DEFAULT_FILTER,
      setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
      resetFilter: () => set({ filter: DEFAULT_FILTER }),

      drill: null,
      openTransactions: (query) => set({ drill: query, view: 'transactions' }),
      consumeDrill: () => {
        const { drill } = get();
        if (drill) set({ drill: null });
        return drill;
      },

      lastAdapterByAccount: {},
      rememberAdapter: (accountId, adapterId) =>
        set((s) => ({ lastAdapterByAccount: { ...s.lastAdapterByAccount, [accountId]: adapterId } })),

      theme: 'system',
      resolvedTheme: resolveTheme('system'),
      setTheme: (theme) => {
        set({ theme });
        get().applyTheme();
      },
      applyTheme: () => {
        const resolved = resolveTheme(get().theme);
        if (typeof document !== 'undefined') {
          document.documentElement.classList.toggle('dark', resolved === 'dark');
          document.documentElement.dataset.theme = resolved;
        }
        set({ resolvedTheme: resolved });
      },

      notifications: false,
      setNotifications: (on) => set({ notifications: on }),
    }),
    {
      name: 'shiso-ui',
      // Only the durable UI selection is persisted; `drill` is a one-shot handoff.
      partialize: (s) => ({
        view: s.view,
        filter: s.filter,
        lastAdapterByAccount: s.lastAdapterByAccount,
        theme: s.theme,
        notifications: s.notifications,
      }),
    },
  ),
);
