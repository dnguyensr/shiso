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
  | 'investments'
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

/**
 * The Dashboard is user-composed: a widget can be hidden and the surviving ones
 * reordered. `WIDGET_IDS` is the canonical set (also the default order); a
 * persisted layout is reconciled against it on load so widgets added in a later
 * version show up and removed ones drop out (see `reconcileLayout`).
 */
export type DashboardWidgetId =
  | 'stats'
  | 'spending'
  | 'cashflow'
  | 'networth'
  | 'budgets'
  | 'alerts'
  | 'bills'
  | 'goals';

export const WIDGET_IDS: DashboardWidgetId[] = [
  'stats',
  'spending',
  'cashflow',
  'networth',
  'budgets',
  'alerts',
  'bills',
  'goals',
];

export interface DashboardWidgetPref {
  id: DashboardWidgetId;
  enabled: boolean;
}

const DEFAULT_LAYOUT: DashboardWidgetPref[] = WIDGET_IDS.map((id) => ({ id, enabled: true }));

/** Fold a persisted layout onto the canonical widget set: keep known ids in the
 * user's order, drop unknown ones, and append any new widgets (enabled). */
function reconcileLayout(persisted: DashboardWidgetPref[] | undefined): DashboardWidgetPref[] {
  if (!persisted?.length) return DEFAULT_LAYOUT;
  const known = new Set<DashboardWidgetId>(WIDGET_IDS);
  const seen = new Set<DashboardWidgetId>();
  const result: DashboardWidgetPref[] = [];
  for (const w of persisted) {
    if (known.has(w.id) && !seen.has(w.id)) {
      result.push({ id: w.id, enabled: w.enabled });
      seen.add(w.id);
    }
  }
  for (const id of WIDGET_IDS) {
    if (!seen.has(id)) result.push({ id, enabled: true });
  }
  return result;
}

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

  /** Ordered Dashboard widget list with per-widget visibility (user-customizable). */
  dashboardLayout: DashboardWidgetPref[];
  /** Show/hide a single widget. */
  toggleWidget: (id: DashboardWidgetId) => void;
  /** Move a widget one slot up (-1) or down (+1) within the layout. */
  moveWidget: (id: DashboardWidgetId, dir: -1 | 1) => void;
  /** Restore the default order with every widget visible. */
  resetDashboardLayout: () => void;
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

      dashboardLayout: DEFAULT_LAYOUT,
      toggleWidget: (id) =>
        set((s) => ({
          dashboardLayout: s.dashboardLayout.map((w) =>
            w.id === id ? { ...w, enabled: !w.enabled } : w,
          ),
        })),
      moveWidget: (id, dir) =>
        set((s) => {
          const layout = [...s.dashboardLayout];
          const from = layout.findIndex((w) => w.id === id);
          if (from < 0) return {};
          // Reorder relative to *visible* widgets: step over hidden neighbors so
          // moving up/down always swaps with the next shown widget.
          let to = from + dir;
          while (to >= 0 && to < layout.length && !layout[to]!.enabled) to += dir;
          if (to < 0 || to >= layout.length) return {};
          [layout[from], layout[to]] = [layout[to]!, layout[from]!];
          return { dashboardLayout: layout };
        }),
      resetDashboardLayout: () => set({ dashboardLayout: DEFAULT_LAYOUT }),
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
        dashboardLayout: s.dashboardLayout,
      }),
      // Reconcile the persisted widget layout against the current widget set so a
      // build that adds/removes widgets doesn't strand an out-of-date layout.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { ...current, ...p, dashboardLayout: reconcileLayout(p.dashboardLayout) };
      },
    },
  ),
);
