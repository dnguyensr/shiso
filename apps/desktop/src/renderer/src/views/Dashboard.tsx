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
import { Card, PageHeader, Empty, InfoTooltip } from '../components/ui';
import { ControlBar } from '../components/ControlBar';
import { useAppStore, toAnalyticsFilter } from '../store';
import { monthBounds, currentMonth } from '@shiso/core';

// Brand-neutral categorical palette (placeholder — refine via dataviz skill).
const PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#64748b'];

export default function Dashboard() {
  const dashFilter = useAppStore((s) => s.filter);
  const openTransactions = useAppStore((s) => s.openTransactions);
  const dark = useAppStore((s) => s.resolvedTheme) === 'dark';
  // Theme-aware chart chrome (recharts renders raw SVG, so it can't inherit our
  // Tailwind dark classes — pass explicit colors instead).
  const axisColor = dark ? '#94a3b8' : '#475569';
  const tooltipStyle = {
    backgroundColor: dark ? '#1e293b' : '#ffffff',
    border: `1px solid ${dark ? '#334155' : '#e2e8f0'}`,
    borderRadius: 8,
    color: dark ? '#e2e8f0' : '#0f172a',
  };
  const filter = toAnalyticsFilter(dashFilter);
  // Serialize the resolved filter into the query keys so charts refetch on change.
  const key = JSON.stringify(filter);

  const spending = useQuery({ queryKey: ['spending', key], queryFn: () => api.spendingByCategory(filter) });
  const cashflow = useQuery({ queryKey: ['cashflow', key], queryFn: () => api.cashFlow(filter) });
  const networth = useQuery({ queryKey: ['networth', key], queryFn: () => api.netWorth(filter) });

  // Budget panel always tracks the current month (budgets are inherently monthly),
  // but respects the account filter from the control bar.
  const month = currentMonth();
  const budget = useQuery({
    queryKey: ['budgetProgress', month, JSON.stringify(filter.accountIds ?? null)],
    queryFn: () => api.budgetProgress(month, { accountIds: filter.accountIds }),
  });

  // Drill-down: carry the active account/date filter into a pre-filtered Transactions view.
  const drillCategory = (categoryId: number | null) =>
    openTransactions({ ...filter, categoryId });
  const drillMonth = (month: string) =>
    openTransactions({ accountIds: filter.accountIds, ...monthBounds(month) });
  const drillBudget = (categoryId: number) =>
    openTransactions({ accountIds: filter.accountIds, categoryId, ...monthBounds(month) });

  const spendingRows = spending.data ?? [];
  // A category can net negative (refunds > spending); a pie can't render that, so
  // show only positive slices and surface the rest as a "net refunds" note.
  const pieData = spendingRows.filter((s) => s.total > 0);
  const refundedCategories = spendingRows.filter((s) => s.total < 0);
  const totalSpend = spendingRows.reduce((s, r) => s + r.total, 0);
  const cf = cashflow.data ?? [];
  const totalIncome = cf.reduce((s, m) => s + m.income, 0);
  const totalExpense = cf.reduce((s, m) => s + m.expense, 0);
  const latestNetWorth = networth.data?.length ? networth.data[networth.data.length - 1]!.total : 0;

  const hasData = (spending.data?.length ?? 0) > 0 || cf.length > 0;

  return (
    <div className="p-6">
      <PageHeader title="Dashboard" subtitle="Your money at a glance" />

      <ControlBar />

      {!hasData ? (
        <Empty
          title="No data in range"
          hint="Import a CSV, or widen the date range / account filter above."
        />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Net worth" value={formatCurrency(latestNetWorth)} testId="stat-networth" />
            <Stat label="Total income" value={formatCurrency(totalIncome)} positive testId="stat-income" />
            <Stat label="Total spending" value={formatCurrency(totalExpense)} negative testId="stat-spending" />
            <Stat label="Net" value={formatCurrency(totalIncome - totalExpense)} testId="stat-net" />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <div className="mb-4 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Spending by category</h2>
                {refundedCategories.length > 0 && (
                  <InfoTooltip label="Net refunds" testId="spending-refunds-info">
                    <p className="mb-1 font-medium text-slate-700 dark:text-slate-200">Not shown: net refunds</p>
                    <p className="mb-2 text-slate-500 dark:text-slate-400">
                      More refunded than spent in this range, so these are left off the pie (but still counted in the
                      total):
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
                        onClick={(_, i) => drillCategory(pieData[i]!.categoryId)}
                      >
                        {pieData.map((_, i) => (
                          <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Empty title="No net spending" hint="Categorize some transactions to see this chart." />
              )}
              <p className="mt-2 text-right text-sm text-slate-500">Total: {formatCurrency(totalSpend)}</p>
            </Card>

            <Card title="Cash flow by month">
              <div data-testid="chart-cashflow" role="img" aria-label="Income and expense by month, bar chart">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart
                    data={cf}
                    className="cursor-pointer"
                    onClick={(state) => {
                      const month = state?.activeLabel;
                      if (month) drillMonth(month);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                    <XAxis dataKey="month" fontSize={12} tick={{ fill: axisColor }} />
                    <YAxis fontSize={12} tickFormatter={(v: number) => formatCurrency(v)} width={80} tick={{ fill: axisColor }} />
                    <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                    <Legend />
                    <Bar dataKey="income" name="Income" fill={PALETTE[0]} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="expense" name="Expense" fill={PALETTE[3]} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="Net worth over time" className="lg:col-span-2">
              <div data-testid="chart-networth" role="img" aria-label="Net worth over time, area chart">
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={networth.data ?? []}>
                  <defs>
                    <linearGradient id="nw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={PALETTE[1]} stopOpacity={0.5} />
                      <stop offset="95%" stopColor={PALETTE[1]} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="month" fontSize={12} tick={{ fill: axisColor }} />
                  <YAxis fontSize={12} tickFormatter={(v: number) => formatCurrency(v)} width={80} tick={{ fill: axisColor }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="total" name="Net worth" stroke={PALETTE[1]} fill="url(#nw)" />
                </AreaChart>
              </ResponsiveContainer>
              </div>
            </Card>

            {(budget.data?.length ?? 0) > 0 && (
              <Card title={`Budgets · ${month}`} className="lg:col-span-2">
                <div className="space-y-2.5" data-testid="dashboard-budgets">
                  {budget.data!.map((b) => {
                    const pct = b.budget > 0 ? Math.min(100, (b.actual / b.budget) * 100) : 0;
                    return (
                      <button
                        key={b.categoryId}
                        onClick={() => drillBudget(b.categoryId)}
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
              </Card>
            )}
          </div>
        </>
      )}
    </div>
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
