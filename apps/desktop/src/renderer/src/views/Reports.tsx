import { useQuery } from '@tanstack/react-query';
import { ResponsiveContainer, PieChart, Pie, Cell, Legend, Tooltip, Sankey } from 'recharts';
import { previousRange } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, InfoTooltip } from '../components/ui';
import { ControlBar } from '../components/ControlBar';
import { useAppStore, toAnalyticsFilter } from '../store';
import { categorical, STATUS, chartChrome } from '../components/palette';
import type { AnalyticsFilter, NamedCategoryTotal } from '../../../shared/api';

const sum = (rows: { total: number }[]) => rows.reduce((s, r) => s + r.total, 0);

/** Sort descending and fold everything past `n` into one "Other" slice. */
function foldTop(rows: { name: string; total: number }[], n: number, otherLabel: string) {
  const sorted = [...rows].filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
  if (sorted.length <= n) return sorted;
  const head = sorted.slice(0, n);
  const rest = sum(sorted.slice(n));
  if (rest > 0) head.push({ name: otherLabel, total: rest });
  return head;
}

export default function Reports() {
  const dashFilter = useAppStore((s) => s.filter);
  const dark = useAppStore((s) => s.resolvedTheme) === 'dark';
  const chrome = chartChrome(dark);
  const colors = categorical(dark);

  const filter = toAnalyticsFilter(dashFilter);
  const prev = previousRange({ from: filter.from, to: filter.to });
  const prevFilter: AnalyticsFilter | null = prev
    ? { accountIds: filter.accountIds, from: prev.from, to: prev.to }
    : null;
  const key = JSON.stringify(filter);

  const curExpense = useQuery({ queryKey: ['rep-exp', key], queryFn: () => api.spendingByCategory(filter) });
  const curIncome = useQuery({ queryKey: ['rep-inc', key], queryFn: () => api.incomeByCategory(filter) });
  const prevExpense = useQuery({
    queryKey: ['rep-exp-prev', key],
    queryFn: () => (prevFilter ? api.spendingByCategory(prevFilter) : Promise.resolve([])),
    enabled: !!prevFilter,
  });
  const prevIncome = useQuery({
    queryKey: ['rep-inc-prev', key],
    queryFn: () => (prevFilter ? api.incomeByCategory(prevFilter) : Promise.resolve([])),
    enabled: !!prevFilter,
  });

  const expense = curExpense.data ?? [];
  const income = curIncome.data ?? [];
  const incomeTotal = sum(income);
  const expenseTotal = sum(expense);
  const net = incomeTotal - expenseTotal;

  const hasData = income.length > 0 || expense.length > 0;

  return (
    <div className="p-6">
      <PageHeader title="Reports" subtitle="Trends, comparisons, and where your money flows" />
      <ControlBar />

      {!hasData ? (
        <Empty title="No data in range" hint="Import transactions or widen the date range / account filter above." />
      ) : (
        <div className="space-y-6">
          <ComparisonTiles
            prev={prev}
            income={incomeTotal}
            expense={expenseTotal}
            net={net}
            prevIncome={sum(prevIncome.data ?? [])}
            prevExpense={sum(prevExpense.data ?? [])}
          />

          <SankeyCard income={income} expense={expense} net={net} chrome={chrome} />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <IncomeCard income={income} colors={colors} chrome={chrome} />
            {prevFilter && <TopMovers current={expense} previous={prevExpense.data ?? []} />}
          </div>
        </div>
      )}
    </div>
  );
}

function pctDelta(cur: number, prev: number): number | null {
  if (prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

function DeltaLabel({ pct, goodWhenUp }: { pct: number | null; goodWhenUp: boolean }) {
  if (pct === null) return <span className="text-xs text-slate-400">— no prior period</span>;
  const up = pct > 0;
  const good = up === goodWhenUp;
  const color = pct === 0 ? 'text-slate-400' : good ? '' : '';
  const style = pct === 0 ? undefined : { color: good ? STATUS.good : STATUS.critical };
  return (
    <span className={`text-xs font-medium ${color}`} style={style}>
      {up ? '▲' : '▼'} {Math.abs(pct).toFixed(0)}% vs prior
    </span>
  );
}

function ComparisonTiles({
  prev,
  income,
  expense,
  net,
  prevIncome,
  prevExpense,
}: {
  prev: { from: string; to: string } | null;
  income: number;
  expense: number;
  net: number;
  prevIncome: number;
  prevExpense: number;
}) {
  const prevNet = prevIncome - prevExpense;
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">This period vs previous</h2>
        {prev && (
          <InfoTooltip label="Comparison window" testId="reports-compare-info">
            <p className="text-slate-500 dark:text-slate-400">
              Compared against the equal-length window immediately before: {prev.from} → {prev.to}.
            </p>
          </InfoTooltip>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Tile label="Income" value={income} pct={pctDelta(income, prevIncome)} goodWhenUp={!!prev} showDelta={!!prev} tone="positive" />
        <Tile label="Spending" value={expense} pct={pctDelta(expense, prevExpense)} goodWhenUp={false} showDelta={!!prev} tone="negative" />
        <Tile label="Net" value={net} pct={pctDelta(net, prevNet)} goodWhenUp={!!prev} showDelta={!!prev} tone={net >= 0 ? 'positive' : 'negative'} />
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  pct,
  goodWhenUp,
  showDelta,
  tone,
}: {
  label: string;
  value: number;
  pct: number | null;
  goodWhenUp: boolean;
  showDelta: boolean;
  tone: 'positive' | 'negative';
}) {
  const toneClass = tone === 'positive' ? 'text-emerald-600' : 'text-rose-600';
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${toneClass}`}>{formatCurrency(value)}</div>
      {showDelta && (
        <div className="mt-1">
          <DeltaLabel pct={pct} goodWhenUp={goodWhenUp} />
        </div>
      )}
    </div>
  );
}

function IncomeCard({
  income,
  colors,
  chrome,
}: {
  income: NamedCategoryTotal[];
  colors: string[];
  chrome: ReturnType<typeof chartChrome>;
}) {
  const rows = foldTop(
    income.map((i) => ({ name: i.categoryName, total: i.total })),
    colors.length - 1,
    'Other',
  );
  return (
    <Card title="Income by source">
      {rows.length === 0 ? (
        <Empty title="No income in range" />
      ) : (
        <>
          <div data-testid="reports-income-donut" role="img" aria-label="Income by source, donut chart">
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie data={rows} dataKey="total" nameKey="name" innerRadius={56} outerRadius={92} paddingAngle={2}>
                  {rows.map((_, i) => (
                    <Cell key={i} fill={colors[i % colors.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={chrome.tooltip} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.name} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1.5">
                    <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ backgroundColor: colors[i % colors.length] }} />
                    {r.name}
                  </td>
                  <td className="py-1.5 text-right font-medium tabular-nums">{formatCurrency(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}

function TopMovers({ current, previous }: { current: NamedCategoryTotal[]; previous: NamedCategoryTotal[] }) {
  const name = new Map<number | null, string>();
  const cur = new Map<number | null, number>();
  const prev = new Map<number | null, number>();
  for (const c of current) {
    name.set(c.categoryId, c.categoryName);
    cur.set(c.categoryId, c.total);
  }
  for (const p of previous) {
    if (!name.has(p.categoryId)) name.set(p.categoryId, p.categoryName);
    prev.set(p.categoryId, p.total);
  }
  const movers = [...name.keys()]
    .map((id) => {
      const c = cur.get(id) ?? 0;
      const p = prev.get(id) ?? 0;
      return { id, name: name.get(id)!, current: c, previous: p, delta: c - p };
    })
    .filter((m) => m.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 8);

  if (movers.length === 0) return null;

  return (
    <Card title="Biggest spending changes">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th scope="col" className="py-2">Category</th>
              <th scope="col" className="text-right">Previous</th>
              <th scope="col" className="text-right">Current</th>
              <th scope="col" className="text-right">Change</th>
            </tr>
          </thead>
          <tbody>
            {movers.map((m) => (
              <tr key={String(m.id)} className="border-t border-slate-100 dark:border-slate-800" data-testid={`mover-${m.name}`}>
                <td className="py-1.5 font-medium">{m.name}</td>
                <td className="py-1.5 text-right tabular-nums text-slate-500">{formatCurrency(m.previous)}</td>
                <td className="py-1.5 text-right tabular-nums text-slate-500">{formatCurrency(m.current)}</td>
                <td className="py-1.5 text-right font-medium tabular-nums" style={{ color: m.delta > 0 ? STATUS.critical : STATUS.good }}>
                  {m.delta > 0 ? '▲' : '▼'} {formatCurrency(Math.abs(m.delta))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ---- Sankey ---------------------------------------------------------------

type NodeKind = 'income' | 'hub' | 'expense' | 'savings';

function buildSankey(income: NamedCategoryTotal[], expense: NamedCategoryTotal[], net: number) {
  const inc = foldTop(income.map((i) => ({ name: i.categoryName, total: i.total })), 6, 'Other income');
  const exp = foldTop(expense.map((e) => ({ name: e.categoryName, total: e.total })), 8, 'Other');
  if (inc.length === 0 || exp.length === 0) return null;

  const nodes: { name: string }[] = [];
  const nodeKinds: NodeKind[] = [];
  const push = (label: string, kind: NodeKind) => {
    const idx = nodes.length;
    nodes.push({ name: label });
    nodeKinds.push(kind);
    return idx;
  };

  const incIdx = inc.map((i) => push(i.name, 'income'));
  const hubIdx = push('Total income', 'hub');
  const expIdx = exp.map((e) => push(e.name, 'expense'));
  const savIdx = net > 0 ? push('Savings', 'savings') : -1;

  const links: { source: number; target: number; value: number }[] = [];
  const linkKinds: ('income' | 'expense' | 'savings')[] = [];
  inc.forEach((i, k) => {
    links.push({ source: incIdx[k]!, target: hubIdx, value: i.total });
    linkKinds.push('income');
  });
  exp.forEach((e, k) => {
    links.push({ source: hubIdx, target: expIdx[k]!, value: e.total });
    linkKinds.push('expense');
  });
  if (savIdx >= 0) {
    links.push({ source: hubIdx, target: savIdx, value: net });
    linkKinds.push('savings');
  }

  return { data: { nodes, links }, nodeKinds, linkKinds };
}

function SankeyCard({
  income,
  expense,
  net,
  chrome,
}: {
  income: NamedCategoryTotal[];
  expense: NamedCategoryTotal[];
  net: number;
  chrome: ReturnType<typeof chartChrome>;
}) {
  const built = buildSankey(income, expense, net);

  return (
    <Card title="Cash flow">
      {!built ? (
        <Empty title="Need both income and spending" hint="This flow appears once the range has income and expenses." />
      ) : (
        <div data-testid="reports-sankey" role="img" aria-label="Cash flow from income sources to spending categories">
          <ResponsiveContainer width="100%" height={360}>
            <Sankey
              data={built.data}
              nodePadding={22}
              nodeWidth={12}
              // Wide side margins leave room for the outside node labels (left =
              // income sources, right = expense categories) so they don't clip.
              margin={{ left: 120, right: 120, top: 16, bottom: 16 }}
              link={<SankeyLink linkKinds={built.linkKinds} />}
              node={<SankeyNode nodeKinds={built.nodeKinds} ink={chrome.mutedInk} hubInk={chrome.ink} />}
            >
              <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={chrome.tooltip} />
            </Sankey>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

// Recharts injects geometry props and clones these elements per node/link.
interface SankeyNodeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  payload?: { name: string };
  nodeKinds: NodeKind[];
  ink: string;
  hubInk: string;
}

function SankeyNode({ x = 0, y = 0, width = 0, height = 0, index = 0, payload, nodeKinds, ink, hubInk }: SankeyNodeProps) {
  const kind = nodeKinds[index] ?? 'expense';
  const fill = kind === 'income' || kind === 'savings' ? STATUS.good : kind === 'expense' ? STATUS.critical : '#898781';
  const leftSide = kind === 'income';
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={2} fill={fill} fillOpacity={0.9} />
      {kind === 'hub' ? (
        <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill={hubInk}>
          {payload?.name}
        </text>
      ) : (
        <text
          x={leftSide ? x - 6 : x + width + 6}
          y={y + height / 2}
          textAnchor={leftSide ? 'end' : 'start'}
          dominantBaseline="central"
          fontSize={11}
          fill={ink}
        >
          {payload?.name}
        </text>
      )}
    </g>
  );
}

interface SankeyLinkProps {
  sourceX?: number;
  sourceY?: number;
  sourceControlX?: number;
  targetControlX?: number;
  targetX?: number;
  targetY?: number;
  linkWidth?: number;
  index?: number;
  linkKinds: ('income' | 'expense' | 'savings')[];
}

function SankeyLink({
  sourceX = 0,
  sourceY = 0,
  sourceControlX = 0,
  targetControlX = 0,
  targetX = 0,
  targetY = 0,
  linkWidth = 0,
  index = 0,
  linkKinds,
}: SankeyLinkProps) {
  const stroke = linkKinds[index] === 'expense' ? STATUS.critical : STATUS.good;
  return (
    <path
      d={`M${sourceX},${sourceY}C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke={stroke}
      strokeWidth={Math.max(1, linkWidth)}
      strokeOpacity={0.32}
    />
  );
}
