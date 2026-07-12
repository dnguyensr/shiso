import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Button, Card, Empty, Field, Modal, PageHeader, inputClass, queryState } from '../components/ui';
import type { CreateGoalInput, GoalDTO, UpdateGoalInput } from '../../../shared/api';

const BLANK = {
  name: '',
  kind: 'savings' as GoalDTO['kind'],
  accountIds: [] as number[],
  targetAmount: '',
  targetDate: '',
  notes: '',
};

export default function Goals() {
  const qc = useQueryClient();
  const goals = useQuery({ queryKey: ['goals'], queryFn: () => api.listGoals() });
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });

  const [editing, setEditing] = useState<GoalDTO | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ ...BLANK });
  const patch = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));

  const close = () => {
    setCreating(false);
    setEditing(null);
    setForm({ ...BLANK });
  };
  const onSaved = () => {
    close();
    qc.invalidateQueries({ queryKey: ['goals'] });
  };

  const openCreate = () => {
    setForm({ ...BLANK });
    setCreating(true);
  };
  const openEdit = (g: GoalDTO) => {
    setForm({
      name: g.name,
      kind: g.kind,
      accountIds: g.accountIds,
      targetAmount: formatMinor(g.targetAmount),
      targetDate: g.targetDate ?? '',
      notes: g.notes,
    });
    setEditing(g);
  };

  const toInput = (): CreateGoalInput => ({
    name: form.name.trim(),
    kind: form.kind,
    accountIds: form.accountIds,
    targetAmount: parseAmountToMinor(form.targetAmount || '0') ?? 0,
    targetDate: form.targetDate || null,
    notes: form.notes,
  });

  const create = useMutation({ mutationFn: () => api.createGoal(toInput()), onSuccess: onSaved });
  const update = useMutation({
    mutationFn: () => api.updateGoal(editing!.id, toInput() as UpdateGoalInput),
    onSuccess: onSaved,
  });
  const setArchived = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) => api.updateGoal(id, { archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals'] }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteGoal(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals'] }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || form.accountIds.length === 0) return;
    (editing ? update : create).mutate();
  };

  const toggleAccount = (id: number) =>
    patch({
      accountIds: form.accountIds.includes(id)
        ? form.accountIds.filter((a) => a !== id)
        : [...form.accountIds, id],
    });

  const rows = goals.data ?? [];
  const active = rows.filter((g) => !g.archived);
  const archived = rows.filter((g) => g.archived);
  const mutationError = create.error ?? update.error;
  const pending = create.isPending || update.isPending;

  return (
    <div className="p-6">
      <div className="flex items-start justify-between">
        <PageHeader title="Goals" subtitle="Savings and debt-payoff targets tracked against your account balances" />
        <Button onClick={openCreate} testId="goal-new">
          New goal
        </Button>
      </div>

      {queryState(goals) ??
        (rows.length === 0 ? (
          <Empty
            title="No goals yet"
            hint="Create a goal — an emergency fund, a down payment, a card to pay off — and link it to the accounts that fund it."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {active.map((g) => (
                <GoalCard
                  key={g.id}
                  goal={g}
                  accountNames={(accounts.data ?? []).filter((a) => g.accountIds.includes(a.id)).map((a) => a.name)}
                  onEdit={() => openEdit(g)}
                  onArchive={() => setArchived.mutate({ id: g.id, archived: true })}
                  onDelete={() => confirm(`Delete goal "${g.name}"?`) && remove.mutate(g.id)}
                />
              ))}
            </div>
            {archived.length > 0 && (
              <div className="mt-8">
                <h2 className="mb-3 text-sm font-semibold text-slate-500">Archived</h2>
                <div className="grid grid-cols-1 gap-4 opacity-70 lg:grid-cols-2">
                  {archived.map((g) => (
                    <GoalCard
                      key={g.id}
                      goal={g}
                      accountNames={(accounts.data ?? []).filter((a) => g.accountIds.includes(a.id)).map((a) => a.name)}
                      onEdit={() => openEdit(g)}
                      onArchive={() => setArchived.mutate({ id: g.id, archived: false })}
                      onDelete={() => confirm(`Delete goal "${g.name}"?`) && remove.mutate(g.id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        ))}

      {(creating || editing) && (
        <Modal title={editing ? 'Edit goal' : 'New goal'} onClose={close} testId="goal-modal">
          <form className="space-y-3" onSubmit={submit}>
            <Field label="Name">
              <input
                className={inputClass}
                data-testid="goal-name"
                value={form.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder="Emergency fund"
              />
            </Field>
            <Field label="Type">
              <select
                className={inputClass}
                data-testid="goal-kind"
                value={form.kind}
                onChange={(e) => {
                  const kind = e.target.value as GoalDTO['kind'];
                  // A payoff goal targets a zero balance by default.
                  patch({ kind, ...(kind === 'debt' && !editing ? { targetAmount: '0' } : {}) });
                }}
              >
                <option value="savings">Savings</option>
                <option value="debt">Debt payoff</option>
              </select>
            </Field>
            <Field label="Linked accounts">
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                {(accounts.data ?? []).length === 0 && (
                  <p className="text-xs text-slate-400">No accounts yet — add one under Accounts first.</p>
                )}
                {(accounts.data ?? []).map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      data-testid={`goal-account-${a.id}`}
                      checked={form.accountIds.includes(a.id)}
                      onChange={() => toggleAccount(a.id)}
                    />
                    {a.name}
                  </label>
                ))}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={form.kind === 'debt' ? 'Target balance (usually 0)' : 'Target amount'}>
                <input
                  className={inputClass}
                  data-testid="goal-target"
                  value={form.targetAmount}
                  onChange={(e) => patch({ targetAmount: e.target.value })}
                  placeholder="10000.00"
                />
              </Field>
              <Field label="Target date (optional)">
                <input
                  type="date"
                  className={inputClass}
                  data-testid="goal-date"
                  value={form.targetDate}
                  onChange={(e) => patch({ targetDate: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Notes">
              <input className={inputClass} value={form.notes} onChange={(e) => patch({ notes: e.target.value })} />
            </Field>
            {mutationError != null && (
              <p className="text-sm text-rose-600">
                {mutationError instanceof Error ? mutationError.message : String(mutationError)}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending || !form.name.trim() || form.accountIds.length === 0} testId="goal-submit">
                {pending ? 'Saving…' : editing ? 'Save changes' : 'Create goal'}
              </Button>
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function GoalCard({
  goal: g,
  accountNames,
  onEdit,
  onArchive,
  onDelete,
}: {
  goal: GoalDTO;
  accountNames: string[];
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const pct = Math.round(g.progress * 100);
  const bar = g.complete ? 'bg-emerald-500' : g.onTrack === false ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <Card className="relative">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold" data-testid={`goal-card-${g.id}`}>
            {g.name}
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {g.kind === 'debt' ? 'Debt payoff' : 'Savings'} · {accountNames.join(', ') || 'no linked accounts'}
          </p>
        </div>
        <div className="flex shrink-0 gap-3 text-xs">
          <button className="text-emerald-700 hover:underline dark:text-emerald-400" onClick={onEdit} data-testid={`goal-edit-${g.id}`}>
            edit
          </button>
          <button className="text-slate-500 hover:underline" onClick={onArchive}>
            {g.archived ? 'unarchive' : 'archive'}
          </button>
          <button className="text-rose-500 hover:underline" onClick={onDelete} data-testid={`goal-delete-${g.id}`}>
            delete
          </button>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-medium">{formatCurrency(g.currentAmount)}</span>
          <span className="text-slate-400">of {formatCurrency(g.targetAmount)}</span>
        </div>
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} data-testid={`goal-bar-${g.id}`} />
        </div>
        <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
          <span>
            {pct}%{!g.complete && <> · {formatCurrency(g.amountRemaining)} to go</>}
          </span>
          {g.complete ? (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">Complete 🎉</span>
          ) : g.onTrack != null ? (
            <span className={g.onTrack ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
              {g.onTrack ? 'On track' : 'Behind pace'}
            </span>
          ) : null}
        </div>
      </div>

      {!g.complete && (g.targetDate || g.projectedDate) && (
        <div className="mt-3 space-y-0.5 text-xs text-slate-500">
          {g.targetDate && (
            <p>
              Target {g.targetDate}
              {g.monthlyNeeded != null && <> — needs {formatCurrency(g.monthlyNeeded)}/mo</>}
            </p>
          )}
          {g.projectedDate && <p>At your current pace: done around {g.projectedDate}</p>}
        </div>
      )}
      {g.notes && <p className="mt-3 text-xs text-slate-400">{g.notes}</p>}
    </Card>
  );
}
