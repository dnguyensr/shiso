import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor, monthBounds, currentMonth, shiftMonth, orderCategoryTree } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, Button, inputClass } from '../components/ui';
import type { BudgetProgressDTO, CategoryDTO } from '../../../shared/api';

export default function Budgets() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => currentMonth());
  const bounds = monthBounds(month);

  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });
  const budgets = useQuery({ queryKey: ['budgets', month], queryFn: () => api.listBudgets(month) });
  const progress = useQuery({ queryKey: ['budgetProgress', month, 'all'], queryFn: () => api.budgetProgress(month) });
  const spending = useQuery({
    queryKey: ['spending', month],
    queryFn: () => api.spendingByCategory({ from: bounds.from, to: bounds.to }),
  });

  // Budgets, rollover, and carry-in all shift together, so refresh the month broadly.
  const invalidateMonth = () => {
    qc.invalidateQueries({ queryKey: ['budgets', month] });
    qc.invalidateQueries({ queryKey: ['budgetProgress', month, 'all'] });
  };

  const setBudget = useMutation({
    mutationFn: ({ categoryId, amount, rollover }: { categoryId: number; amount: number; rollover: boolean }) =>
      amount > 0 ? api.setBudget(categoryId, month, amount, rollover) : api.deleteBudget(categoryId, month),
    onSuccess: invalidateMonth,
  });

  const copyPrev = useMutation({
    mutationFn: () => api.copyBudgets(shiftMonth(month, -1), month),
    onSuccess: invalidateMonth,
  });

  const base = useMemo(
    () => new Map((budgets.data ?? []).map((b) => [b.categoryId, { amount: b.amount, rollover: b.rollover }])),
    [budgets.data],
  );
  const prog = useMemo(
    () => new Map((progress.data ?? []).map((p) => [p.categoryId, p])),
    [progress.data],
  );
  const directActual = useMemo(
    () => new Map((spending.data ?? []).map((s) => [s.categoryId, s.total])),
    [spending.data],
  );

  // Expense categories as an indented tree, so a group (parent) budget reads above its children.
  const expenseTree = useMemo(() => {
    const expense = (categories.data ?? []).filter((c) => c.kind === 'expense');
    return orderCategoryTree(expense as CategoryDTO[]);
  }, [categories.data]);

  const totalBudget = (progress.data ?? []).reduce((s, p) => s + p.budget, 0);
  const totalActual = (progress.data ?? []).reduce((s, p) => s + p.actual, 0);

  return (
    <div className="p-6">
      <PageHeader title="Budgets" subtitle="Monthly targets — budget a whole group, and roll unspent balances forward" />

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
        <Button variant="ghost" onClick={() => copyPrev.mutate()} disabled={copyPrev.isPending}>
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
        {expenseTree.length === 0 ? (
          <Empty title="No expense categories" hint="Add categories to start budgeting." />
        ) : (
          <div className="space-y-1" data-testid="budget-rows">
            <div className="grid grid-cols-[14rem_7rem_4rem_1fr_9rem] gap-4 px-1 pb-2 text-xs uppercase tracking-wide text-slate-400">
              <span>Category</span>
              <span>Budget</span>
              <span className="text-center">Roll</span>
              <span>Progress</span>
              <span className="text-right">Spent</span>
            </div>
            {expenseTree.map(({ node, depth }) => {
              const b = base.get(node.id);
              const p = prog.get(node.id);
              return (
                <BudgetRow
                  key={`${month}:${node.id}:${b?.amount ?? 0}:${b?.rollover ?? false}`}
                  name={node.name}
                  depth={depth}
                  baseAmount={b?.amount ?? 0}
                  rollover={b?.rollover ?? false}
                  progress={p}
                  directActual={directActual.get(node.id) ?? 0}
                  testId={`budget-input-${node.id}`}
                  onCommitAmount={(raw) => {
                    const amount = raw.trim() === '' ? 0 : Math.max(0, parseAmountToMinor(raw) ?? 0);
                    setBudget.mutate({ categoryId: node.id, amount, rollover: b?.rollover ?? false });
                  }}
                  onToggleRollover={(rollover) =>
                    setBudget.mutate({ categoryId: node.id, amount: b?.amount ?? 0, rollover })
                  }
                />
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

function BudgetRow({
  name,
  depth,
  baseAmount,
  rollover,
  progress,
  directActual,
  testId,
  onCommitAmount,
  onToggleRollover,
}: {
  name: string;
  depth: number;
  baseAmount: number;
  rollover: boolean;
  progress?: BudgetProgressDTO;
  directActual: number;
  testId: string;
  onCommitAmount: (raw: string) => void;
  onToggleRollover: (rollover: boolean) => void;
}) {
  const hasBudget = baseAmount > 0;
  // Budgeted rows use the group-aware progress (subtree actual, effective budget);
  // unbudgeted rows just show their own direct spend.
  const actual = progress?.actual ?? directActual;
  const effective = progress?.budget ?? 0;
  const carryIn = progress?.carryIn ?? 0;
  const over = progress?.over ?? false;
  const pct = effective > 0 ? Math.min(100, (actual / effective) * 100) : 0;
  const remaining = effective - actual;

  return (
    <div className="grid grid-cols-[14rem_7rem_4rem_1fr_9rem] items-center gap-4 border-t border-slate-100 py-2 first:border-t-0 dark:border-slate-800">
      <span
        className="flex items-center gap-1 truncate text-sm font-medium"
        style={{ paddingLeft: `${depth * 1.1}rem` }}
        title={name}
      >
        {depth > 0 && <span className="text-slate-300">↳</span>}
        {name}
      </span>
      <div className="relative">
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">$</span>
        <input
          type="text"
          inputMode="decimal"
          data-testid={testId}
          defaultValue={hasBudget ? formatMinor(baseAmount) : ''}
          placeholder="0.00"
          className={`${inputClass} pl-5 text-right text-sm`}
          onBlur={(e) => onCommitAmount(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="text-center">
        {hasBudget && (
          <input
            type="checkbox"
            data-testid={`budget-rollover-${testId}`}
            aria-label={`Roll ${name} balance forward`}
            title="Roll unspent/overspent into next month"
            checked={rollover}
            onChange={(e) => onToggleRollover(e.target.checked)}
          />
        )}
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
            / {formatCurrency(effective)}
            <span className={`block ${over ? 'text-rose-500' : 'text-slate-400'}`}>
              {over ? `${formatCurrency(-remaining)} over` : `${formatCurrency(remaining)} left`}
            </span>
            {carryIn !== 0 && (
              <span className="block" style={{ color: carryIn > 0 ? '#0ca30c' : '#d03b3b' }} data-testid={`budget-carry-${testId}`}>
                {carryIn > 0 ? '+' : '−'}
                {formatCurrency(Math.abs(carryIn))} rolled
              </span>
            )}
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
