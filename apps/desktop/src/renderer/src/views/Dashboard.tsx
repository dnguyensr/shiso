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
import { Card, PageHeader, Empty } from '../components/ui';

// Brand-neutral categorical palette (placeholder — refine via dataviz skill).
const PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#64748b'];

export default function Dashboard() {
  const spending = useQuery({ queryKey: ['spending'], queryFn: () => api.spendingByCategory({}) });
  const cashflow = useQuery({ queryKey: ['cashflow'], queryFn: () => api.cashFlow({}) });
  const networth = useQuery({ queryKey: ['networth'], queryFn: () => api.netWorth({}) });

  const totalSpend = (spending.data ?? []).reduce((s, r) => s + r.total, 0);
  const cf = cashflow.data ?? [];
  const totalIncome = cf.reduce((s, m) => s + m.income, 0);
  const totalExpense = cf.reduce((s, m) => s + m.expense, 0);
  const latestNetWorth = networth.data?.length ? networth.data[networth.data.length - 1]!.total : 0;

  const hasData = (spending.data?.length ?? 0) > 0 || cf.length > 0;

  return (
    <div className="p-6">
      <PageHeader title="Dashboard" subtitle="Your money at a glance" />

      {!hasData ? (
        <Empty
          title="No data yet"
          hint="Add an account and import a CSV to populate your dashboards."
        />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Net worth" value={formatCurrency(latestNetWorth)} />
            <Stat label="Total income" value={formatCurrency(totalIncome)} positive />
            <Stat label="Total spending" value={formatCurrency(totalExpense)} negative />
            <Stat label="Net" value={formatCurrency(totalIncome - totalExpense)} />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Spending by category">
              {spending.data && spending.data.length > 0 ? (
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={spending.data}
                      dataKey="total"
                      nameKey="categoryName"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={2}
                    >
                      {spending.data.map((_, i) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => formatCurrency(v)} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <Empty title="No spending" hint="Categorize some transactions to see this chart." />
              )}
              <p className="mt-2 text-right text-sm text-slate-500">Total: {formatCurrency(totalSpend)}</p>
            </Card>

            <Card title="Cash flow by month">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={cf}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={12} tickFormatter={(v: number) => formatCurrency(v)} width={80} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Legend />
                  <Bar dataKey="income" name="Income" fill={PALETTE[0]} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="expense" name="Expense" fill={PALETTE[3]} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card title="Net worth over time" className="lg:col-span-2">
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={networth.data ?? []}>
                  <defs>
                    <linearGradient id="nw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={PALETTE[1]} stopOpacity={0.5} />
                      <stop offset="95%" stopColor={PALETTE[1]} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={12} tickFormatter={(v: number) => formatCurrency(v)} width={80} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Area type="monotone" dataKey="total" name="Net worth" stroke={PALETTE[1]} fill="url(#nw)" />
                </AreaChart>
              </ResponsiveContainer>
            </Card>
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
}: {
  label: string;
  value: string;
  positive?: boolean;
  negative?: boolean;
}) {
  const tone = positive ? 'text-emerald-600' : negative ? 'text-rose-600' : 'text-slate-900 dark:text-slate-100';
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${tone}`}>{value}</div>
    </div>
  );
}
