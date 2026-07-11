import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor, monthBounds, currentMonth, shiftMonth } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, Button, inputClass } from '../components/ui';

export default function Budgets() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => currentMonth());
  const bounds = monthBounds(month);

  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });
  const budgets = useQuery({ queryKey: ['budgets', month], queryFn: () => api.listBudgets(month) });
  const spending = useQuery({
    queryKey: ['spending', month],
    queryFn: () => api.spendingByCategory({ from: bounds.from, to: bounds.to }),
  });

  const invalidateMonth = () => qc.invalidateQueries({ queryKey: ['budgets', month] });

  const setBudget = useMutation({
    mutationFn: ({ categoryId, amount }: { categoryId: number; amount: number }) =>
      amount > 0 ? api.setBudget(categoryId, month, amount) : api.deleteBudget(categoryId, month),
    onSuccess: invalidateMonth,
  });

  const copyPrev = useMutation({
    mutationFn: () => api.copyBudgets(shiftMonth(month, -1), month),
    onSuccess: invalidateMonth,
  });

  const budgetMap = useMemo(
    () => new Map((budgets.data ?? []).map((b) => [b.categoryId, b.amount])),
    [budgets.data],
  );
  const actualMap = useMemo(
    () => new Map((spending.data ?? []).map((s) => [s.categoryId, s.total])),
    [spending.data],
  );

  // Expense categories only (you don't budget income/transfers), busiest first.
  const rows = useMemo(
    () =>
      (categories.data ?? [])
        .filter((c) => c.kind === 'expense')
        .map((c) => ({
          category: c,
          budget: budgetMap.get(c.id) ?? 0,
          actual: actualMap.get(c.id) ?? 0,
        }))
        .sort((a, b) => b.actual - a.actual || a.category.name.localeCompare(b.category.name)),
    [categories.data, budgetMap, actualMap],
  );

  const totalBudget = [...budgetMap.values()].reduce((a, b) => a + b, 0);
  // Actual is summed over budgeted categories so it's comparable to the budget total.
  const totalActual = rows.reduce((sum, r) => sum + (r.budget > 0 ? r.actual : 0), 0);

  const commit = (categoryId: number, raw: string) => {
    const amount = raw.trim() === '' ? 0 : Math.max(0, parseAmountToMinor(raw) ?? 0);
    setBudget.mutate({ categoryId, amount });
  };

  return (
    <div className="p-6">
      <PageHeader title="Budgets" subtitle="Set monthly targets and track spending against them" />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))}>
            ←
          </Button>
          <input
            type="month"
            className={`${inputClass} w-40`}
            data-testid="budget-month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
          <Button variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))}>
            →
          </Button>
        </div>
        <Button
          variant="ghost"
          onClick={() => copyPrev.mutate()}
          disabled={copyPrev.isPending}
        >
          Copy from {shiftMonth(month, -1)}
        </Button>

        <div className="ml-auto flex gap-6 text-sm">
          <Summary label="Budgeted" value={formatCurrency(totalBudget)} />
          <Summary
            label="Spent"
            value={formatCurrency(totalActual)}
            tone={totalActual > totalBudget && totalBudget > 0 ? 'over' : undefined}
          />
          <Summary label="Remaining" value={formatCurrency(totalBudget - totalActual)} />
        </div>
      </div>

      <Card>
        {rows.length === 0 ? (
          <Empty title="No expense categories" hint="Add categories to start budgeting." />
        ) : (
          <div className="space-y-1" data-testid="budget-rows">
            {rows.map(({ category, budget, actual }) => (
              <BudgetRow
                key={`${month}:${category.id}:${budget}`}
                name={category.name}
                budget={budget}
                actual={actual}
                testId={`budget-input-${category.id}`}
                onCommit={(raw) => commit(category.id, raw)}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function BudgetRow({
  name,
  budget,
  actual,
  testId,
  onCommit,
}: {
  name: string;
  budget: number;
  actual: number;
  testId: string;
  onCommit: (raw: string) => void;
}) {
  const hasBudget = budget > 0;
  const pct = hasBudget ? Math.min(100, (actual / budget) * 100) : 0;
  const over = hasBudget && actual > budget;
  const remaining = budget - actual;

  return (
    <div className="grid grid-cols-[10rem_7rem_1fr_9rem] items-center gap-4 border-t border-slate-100 py-2 first:border-t-0 dark:border-slate-800">
      <span className="truncate text-sm font-medium" title={name}>
        {name}
      </span>
      <div className="relative">
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">
          $
        </span>
        <input
          type="text"
          inputMode="decimal"
          data-testid={testId}
          defaultValue={hasBudget ? formatMinor(budget) : ''}
          placeholder="0.00"
          className={`${inputClass} pl-5 text-right text-sm`}
          onBlur={(e) => onCommit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {hasBudget && (
          <div
            className={`h-full rounded-full ${over ? 'bg-rose-500' : 'bg-emerald-500'}`}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
      <div className="text-right text-xs">
        <span className={over ? 'font-medium text-rose-600' : 'text-slate-600 dark:text-slate-300'}>
          {formatCurrency(actual)}
        </span>
        {hasBudget && (
          <span className="text-slate-400">
            {' '}
            / {formatCurrency(budget)}
            <span className={`block ${over ? 'text-rose-500' : 'text-slate-400'}`}>
              {over ? `${formatCurrency(-remaining)} over` : `${formatCurrency(remaining)} left`}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: 'over' }) {
  return (
    <div className="text-right">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`font-semibold ${tone === 'over' ? 'text-rose-600' : ''}`}>{value}</div>
    </div>
  );
}
