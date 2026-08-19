import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, InfoTooltip, Button } from '../components/ui';
import { ControlBar } from '../components/ControlBar';
import { categorical, chartChrome } from '../components/palette';
import { useAppStore, toAnalyticsFilter, type DashboardWidgetId } from '../store';
import { alertMessage, ALERT_TARGET } from '../alerts';
import { monthBounds, currentMonth } from '@shiso/core';
import type { AlertSeverity } from '../../../shared/api';

/** The resolved analytics filter, shared by every chart widget so they re-query in lockstep. */
function useDashFilter() {
  const dashFilter = useAppStore((s) => s.filter);
  return toAnalyticsFilter(dashFilter);
}

/** Theme-aware chart chrome + the validated categorical palette for the active theme. */
function useChrome() {
  const dark = useAppStore((s) => s.resolvedTheme) === 'dark';
  return { dark, colors: categorical(dark), ...chartChrome(dark) };
}

// ── Widgets ─────────────────────────────────────────────────────────────────
// Each widget is self-contained: it reads the shared filter/theme from the store
// and runs its own queries (react-query dedupes shared keys), so the Dashboard
// can show, hide, and reorder them freely.

function StatsWidget() {
  const filter = useDashFilter();
  const key = JSON.stringify(filter);
  const cashflow = useQuery({ queryKey: ['cashflow', key], queryFn: () => api.cashFlow(filter) });
  const networth = useQuery({ queryKey: ['networth', key], queryFn: () => api.netWorth(filter) });

  const cf = cashflow.data ?? [];
  const totalIncome = cf.reduce((s, m) => s + m.income, 0);
  const totalExpense = cf.reduce((s, m) => s + m.expense, 0);
  const latestNetWorth = networth.data?.length ? networth.data[networth.data.length - 1]!.total : 0;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Stat label="Net worth" value={formatCurrency(latestNetWorth)} testId="stat-networth" />
      <Stat label="Total income" value={formatCurrency(totalIncome)} positive testId="stat-income" />
      <Stat label="Total spending" value={formatCurrency(totalExpense)} negative testId="stat-spending" />
      <Stat label="Net" value={formatCurrency(totalIncome - totalExpense)} testId="stat-net" />
    </div>
  );
}

/**
 * Cash on hand and total debt, straight from account balances rather than the
 * filtered analytics range — "how much do I have right now?" is a question about
 * today, not about the selected reporting window. Totals are per currency; the
 * single-currency case (nearly everyone) renders as one plain tile.
 */
function CashWidget() {
  const summary = useQuery({ queryKey: ['balanceSummary'], queryFn: () => api.balanceSummary() });
  const currencies = summary.data?.currencies ?? [];

  if (currencies.length === 0) {
    return (
      <Card title="Cash on hand">
        <Empty title="No accounts yet" hint="Add an account to see your balances." />
      </Card>
    );
  }

  return (
    <Card title="Cash on hand">
      <div className="space-y-4" data-testid="dashboard-cash">
        {currencies.map((code) => {
          const t = summary.data!.byCurrency[code]!;
          const debt = t.credit + t.loan; // both signed negative
          return (
            <div key={code}>
              {currencies.length > 1 && (
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {code}
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Cash on hand
                  </div>
                  <div
                    className="mt-1 text-2xl font-semibold tabular-nums"
                    data-testid={`cash-on-hand-${code}`}
                  >
                    {formatCurrency(t.cashOnHand, code)}
                  </div>
                </div>
                {debt !== 0 && (
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Total debt
                    </div>
                    <div
                      className="mt-1 text-2xl font-semibold tabular-nums text-rose-600"
                      data-testid={`total-debt-${code}`}
                    >
                      {formatCurrency(debt, code)}
                    </div>
                  </div>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                {t.byTier.on_hand !== 0 && (
                  <span>On hand {formatCurrency(t.byTier.on_hand, code)}</span>
                )}
                {t.byTier.available !== 0 && (
                  <span>Available {formatCurrency(t.byTier.available, code)}</span>
                )}
                {t.byTier.near !== 0 && <span>Near {formatCurrency(t.byTier.near, code)}</span>}
              </div>
              {/* Term money is reported beside cash, never inside it: you cannot
                  spend it today, so it must not inflate the number you use to
                  decide whether you can spend today. */}
              {t.term !== 0 && (
                <div className="mt-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
                  <span className="text-slate-500">Term (not spendable today) </span>
                  <span className="font-medium tabular-nums" data-testid={`term-${code}`}>
                    {formatCurrency(t.term, code)}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function SpendingWidget() {
  const filter = useDashFilter();
  const openTransactions = useAppStore((s) => s.openTransactions);
  const { colors, tooltip } = useChrome();
  const spending = useQuery({
    queryKey: ['spending', JSON.stringify(filter)],
    queryFn: () => api.spendingByCategory(filter),
  });

  const spendingRows = spending.data ?? [];
  // A category can net negative (refunds > spending); a pie can't render that, so
  // show only positive slices and surface the rest as a "net refunds" note.
  const pieData = spendingRows.filter((s) => s.total > 0);
  const refundedCategories = spendingRows.filter((s) => s.total < 0);
  const totalSpend = spendingRows.reduce((s, r) => s + r.total, 0);

  return (
    <Card>
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Spending by category</h2>
        {refundedCategories.length > 0 && (
          <InfoTooltip label="Net refunds" testId="spending-refunds-info">
            <p className="mb-1 font-medium text-slate-700 dark:text-slate-200">Not shown: net refunds</p>
            <p className="mb-2 text-slate-500 dark:text-slate-400">
              More refunded than spent in this range, so these are left off the pie (but still counted in the total):
            </p>
            <ul className="space-y-0.5" data-testid="spending-refunds-list">
              {refundedCategories.map((c) => (
                <li key={String(c.categoryId)} className="flex justify-between gap-3">
                  <span className="truncate">{c.categoryName}</span>
                  <span className="font-medium text-emerald-600">+{formatCurrency(-c.total)}</span>
                </li>
              ))}
            </ul>
          </InfoTooltip>
        )}
      </div>
      {pieData.length > 0 ? (
        <div data-testid="chart-spending" role="img" aria-label="Spending by category, donut chart">
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie
                data={pieData}
                dataKey="total"
                nameKey="categoryName"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={2}
                className="cursor-pointer"
                onClick={(_, i) => openTransactions({ ...filter, categoryId: pieData[i]!.categoryId })}
              >
                {pieData.map((_, i) => (
                  <Cell key={i} fill={colors[i % colors.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltip} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Empty title="No net spending" hint="Categorize some transactions to see this chart." />
      )}
      <p className="mt-2 text-right text-sm text-slate-500">Total: {formatCurrency(totalSpend)}</p>
    </Card>
  );
}

function CashflowWidget() {
  const filter = useDashFilter();
  const openTransactions = useAppStore((s) => s.openTransactions);
  const { colors, grid, mutedInk, tooltip } = useChrome();
  const cashflow = useQuery({
    queryKey: ['cashflow', JSON.stringify(filter)],
    queryFn: () => api.cashFlow(filter),
  });
  const cf = cashflow.data ?? [];

  return (
    <Card title="Cash flow by month">
      {cf.length > 0 ? (
        <div data-testid="chart-cashflow" role="img" aria-label="Income and expense by month, bar chart">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart
              data={cf}
              className="cursor-pointer"
              onClick={(state) => {
                const month = state?.activeLabel;
                if (month) openTransactions({ accountIds: filter.accountIds, ...monthBounds(month) });
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={grid} />
              <XAxis dataKey="month" fontSize={12} tick={{ fill: mutedInk }} />
              <YAxis fontSize={12} tickFormatter={(v: number) => formatCurrency(v)} width={80} tick={{ fill: mutedInk }} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltip} />
              <Legend />
              <Bar dataKey="income" name="Income" fill={colors[1]} radius={[3, 3, 0, 0]} />
              <Bar dataKey="expense" name="Expense" fill={colors[5]} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Empty title="No cash flow in range" hint="Import transactions or widen the date range." />
      )}
    </Card>
  );
}

function NetWorthWidget() {
  const filter = useDashFilter();
  const { colors, grid, mutedInk, tooltip } = useChrome();
  const networth = useQuery({
    queryKey: ['networth', JSON.stringify(filter)],
    queryFn: () => api.netWorth(filter),
  });

  return (
    <Card title="Net worth over time">
      <div data-testid="chart-networth" role="img" aria-label="Net worth over time, area chart">
        <ResponsiveContainer width="100%" height={280}>
          <AreaChart data={networth.data ?? []}>
            <defs>
              <linearGradient id="nw" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={colors[0]} stopOpacity={0.5} />
                <stop offset="95%" stopColor={colors[0]} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={grid} />
            <XAxis dataKey="month" fontSize={12} tick={{ fill: mutedInk }} />
            <YAxis fontSize={12} tickFormatter={(v: number) => formatCurrency(v)} width={80} tick={{ fill: mutedInk }} />
            <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltip} />
            <Area type="monotone" dataKey="total" name="Net worth" stroke={colors[0]} fill="url(#nw)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function BudgetsWidget() {
  const filter = useDashFilter();
  const openTransactions = useAppStore((s) => s.openTransactions);
  // Budgets are inherently monthly, but respect the account filter from the control bar.
  const month = currentMonth();
  const budget = useQuery({
    queryKey: ['budgetProgress', month, JSON.stringify(filter.accountIds ?? null)],
    queryFn: () => api.budgetProgress(month, { accountIds: filter.accountIds }),
  });
  const rows = budget.data ?? [];

  return (
    <Card title={`Budgets · ${month}`}>
      {rows.length > 0 ? (
        <div className="space-y-2.5" data-testid="dashboard-budgets">
          {rows.map((b) => {
            const pct = b.budget > 0 ? Math.min(100, (b.actual / b.budget) * 100) : 0;
            return (
              <button
                key={b.categoryId}
                onClick={() => openTransactions({ accountIds: filter.accountIds, categoryId: b.categoryId, ...monthBounds(month) })}
                className="block w-full text-left"
              >
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium">{b.categoryName}</span>
                  <span className={b.over ? 'text-rose-600' : 'text-slate-500'}>
                    {formatCurrency(b.actual)} / {formatCurrency(b.budget)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${b.over ? 'bg-rose-500' : 'bg-emerald-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <Empty title="No budgets set" hint="Set monthly targets in the Budgets view." />
      )}
    </Card>
  );
}

const ALERT_DOT: Record<AlertSeverity, string> = {
  critical: 'bg-rose-500',
  warning: 'bg-amber-500',
  info: 'bg-sky-500',
};

function AlertsWidget() {
  const setView = useAppStore((s) => s.setView);
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => api.listAlerts() });
  const rows = (alerts.data ?? []).slice(0, 5);
  const more = (alerts.data?.length ?? 0) - rows.length;

  return (
    <Card title="Alerts">
      {rows.length > 0 ? (
        <ul className="space-y-2" data-testid="dashboard-alerts">
          {rows.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => setView(ALERT_TARGET[a.kind])}
                className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ALERT_DOT[a.severity]}`} />
                <span className="min-w-0 flex-1 text-slate-700 dark:text-slate-200">{alertMessage(a)}</span>
              </button>
            </li>
          ))}
          {more > 0 && (
            <li>
              <button onClick={() => setView('alerts')} className="px-2 text-xs font-medium text-emerald-600 hover:underline">
                +{more} more →
              </button>
            </li>
          )}
        </ul>
      ) : (
        <Empty title="All clear" hint="No overdue bills, budget overruns, or low balances." />
      )}
    </Card>
  );
}

const todayISO = () => new Date().toISOString().slice(0, 10);
function daysUntil(date: string): number {
  const DAY = 86400000;
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayISO()}T00:00:00Z`)) / DAY);
}

function BillsWidget() {
  const setView = useAppStore((s) => s.setView);
  const bills = useQuery({ queryKey: ['bills'], queryFn: () => api.listBills() });
  // Backend already sorts active bills (overdue first, then by due date); take the soonest few.
  const rows = (bills.data ?? []).filter((b) => !b.archived).slice(0, 5);

  return (
    <Card title="Upcoming bills">
      {rows.length > 0 ? (
        <ul className="space-y-1.5" data-testid="dashboard-bills">
          {rows.map((b) => {
            const days = daysUntil(b.dueDate);
            const when = b.overdue
              ? { text: `Overdue · due ${b.dueDate}`, tone: 'text-rose-600' }
              : b.paid
                ? { text: `Paid · next ${b.dueDate}`, tone: 'text-emerald-600' }
                : { text: days === 0 ? 'Due today' : `Due in ${days}d · ${b.dueDate}`, tone: 'text-slate-500' };
            return (
              <li key={b.id}>
                <button
                  onClick={() => setView('bills')}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{b.name}</span>
                    <span className={`text-xs ${when.tone}`}>{when.text}</span>
                  </span>
                  {b.amount > 0 && <span className="shrink-0 text-sm tabular-nums text-slate-600 dark:text-slate-300">{formatCurrency(b.amount)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty title="No bills tracked" hint="Add bills in the Bills view to see them here." />
      )}
    </Card>
  );
}

function GoalsWidget() {
  const setView = useAppStore((s) => s.setView);
  const goals = useQuery({ queryKey: ['goals'], queryFn: () => api.listGoals() });
  const rows = (goals.data ?? []).filter((g) => !g.archived).slice(0, 4);

  return (
    <Card title="Goals">
      {rows.length > 0 ? (
        <div className="space-y-3" data-testid="dashboard-goals">
          {rows.map((g) => {
            const pct = Math.round(Math.max(0, Math.min(1, g.progress)) * 100);
            return (
              <button key={g.id} onClick={() => setView('goals')} className="block w-full text-left">
                <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium">{g.name}</span>
                  <span className={g.complete ? 'text-emerald-600' : g.onTrack === false ? 'text-amber-600' : 'text-slate-500'}>
                    {formatCurrency(g.currentAmount)} / {formatCurrency(g.targetAmount)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${g.complete ? 'bg-emerald-500' : g.onTrack === false ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <Empty title="No goals yet" hint="Create a savings or debt goal in the Goals view." />
      )}
    </Card>
  );
}

/** Widget registry: title (shown in the customize tray), grid span, and renderer. */
const WIDGETS: Record<DashboardWidgetId, { title: string; span: 1 | 2; Component: () => ReactNode }> = {
  stats: { title: 'Summary tiles', span: 2, Component: StatsWidget },
  cash: { title: 'Cash on hand', span: 1, Component: CashWidget },
  spending: { title: 'Spending by category', span: 1, Component: SpendingWidget },
  cashflow: { title: 'Cash flow by month', span: 1, Component: CashflowWidget },
  networth: { title: 'Net worth over time', span: 2, Component: NetWorthWidget },
  budgets: { title: 'Budgets', span: 2, Component: BudgetsWidget },
  alerts: { title: 'Alerts', span: 1, Component: AlertsWidget },
  bills: { title: 'Upcoming bills', span: 1, Component: BillsWidget },
  goals: { title: 'Goals', span: 2, Component: GoalsWidget },
};

// ── Dashboard shell ───────────────────────────────────────────────────────────

export default function Dashboard() {
  const filter = useDashFilter();
  const layout = useAppStore((s) => s.dashboardLayout);
  const moveWidget = useAppStore((s) => s.moveWidget);
  const toggleWidget = useAppStore((s) => s.toggleWidget);
  const resetLayout = useAppStore((s) => s.resetDashboardLayout);
  const [editing, setEditing] = useState(false);

  // Gate on the same signal the charts use, so a brand-new / empty range shows one
  // clear call to action instead of a grid of empty widgets — but never while
  // customizing, so the layout can be arranged before any data exists.
  const key = JSON.stringify(filter);
  const spending = useQuery({ queryKey: ['spending', key], queryFn: () => api.spendingByCategory(filter) });
  const cashflow = useQuery({ queryKey: ['cashflow', key], queryFn: () => api.cashFlow(filter) });
  const hasData = (spending.data?.length ?? 0) > 0 || (cashflow.data?.length ?? 0) > 0;

  const visible = layout.filter((w) => w.enabled);
  const hidden = layout.filter((w) => !w.enabled);

  return (
    <div className="p-6">
      <div className="flex items-start justify-between gap-4">
        <PageHeader title="Dashboard" subtitle="Your money at a glance" />
        <div className="mt-1 flex shrink-0 items-center gap-2">
          {editing && (
            <button
              onClick={resetLayout}
              data-testid="dashboard-reset-layout"
              className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            >
              Reset
            </button>
          )}
          <Button variant={editing ? 'primary' : 'ghost'} onClick={() => setEditing((e) => !e)} testId="dashboard-customize">
            {editing ? 'Done' : 'Customize'}
          </Button>
        </div>
      </div>

      <ControlBar />

      {!hasData && !editing ? (
        <Empty title="No data in range" hint="Import a CSV, or widen the date range / account filter above." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {visible.map((pref, i) => {
              const meta = WIDGETS[pref.id];
              const Component = meta.Component;
              return (
                <div
                  key={pref.id}
                  data-testid={`widget-${pref.id}`}
                  className={meta.span === 2 ? 'lg:col-span-2' : ''}
                >
                  {editing && (
                    <div className="mb-2 flex items-center gap-1.5">
                      <span className="mr-auto text-xs font-semibold uppercase tracking-wide text-slate-400">{meta.title}</span>
                      <IconBtn
                        label={`Move ${meta.title} up`}
                        disabled={i === 0}
                        onClick={() => moveWidget(pref.id, -1)}
                        testId={`widget-up-${pref.id}`}
                      >
                        ↑
                      </IconBtn>
                      <IconBtn
                        label={`Move ${meta.title} down`}
                        disabled={i === visible.length - 1}
                        onClick={() => moveWidget(pref.id, 1)}
                        testId={`widget-down-${pref.id}`}
                      >
                        ↓
                      </IconBtn>
                      <IconBtn
                        label={`Hide ${meta.title}`}
                        onClick={() => toggleWidget(pref.id)}
                        testId={`widget-hide-${pref.id}`}
                      >
                        ✕
                      </IconBtn>
                    </div>
                  )}
                  <div className={editing ? 'pointer-events-none select-none rounded-xl ring-2 ring-emerald-400/50' : ''}>
                    <Component />
                  </div>
                </div>
              );
            })}
          </div>

          {editing && (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700" data-testid="dashboard-hidden-tray">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Hidden widgets</h3>
              {hidden.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {hidden.map((pref) => (
                    <button
                      key={pref.id}
                      onClick={() => toggleWidget(pref.id)}
                      data-testid={`widget-add-${pref.id}`}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      + {WIDGETS[pref.id].title}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-400">All widgets are shown. Use ✕ on a widget to hide it.</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function IconBtn({
  children,
  onClick,
  disabled,
  label,
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  label: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      data-testid={testId}
      className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 text-sm text-slate-600 transition hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      {children}
    </button>
  );
}

function Stat({
  label,
  value,
  positive,
  negative,
  testId,
}: {
  label: string;
  value: string;
  positive?: boolean;
  negative?: boolean;
  testId?: string;
}) {
  const tone = positive ? 'text-emerald-600' : negative ? 'text-rose-600' : 'text-slate-900 dark:text-slate-100';
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" data-testid={testId}>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${tone}`}>{value}</div>
    </div>
  );
}
