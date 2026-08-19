import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Button, Card, Field, PageHeader, Empty, inputClass, queryState } from '../components/ui';
import type { AccountDTO } from '../../../shared/api';

const ACCOUNT_TYPES = [
  'checking',
  'savings',
  'credit_card',
  'debit_card',
  'cash',
  'investment',
  'loan',
  'other',
];

const BLANK = {
  name: '',
  institution: '',
  type: 'checking',
  adapterId: 'generic',
  startingBalance: '0',
  startingBalanceDate: '',
};

/** Account classes in display order, assets before liabilities. */
const GROUPS: { id: string; label: string; classes: string[] }[] = [
  { id: 'cash', label: 'Cash', classes: ['cash'] },
  { id: 'investment', label: 'Investments', classes: ['investment'] },
  { id: 'credit', label: 'Credit cards', classes: ['credit'] },
  { id: 'loan', label: 'Loans', classes: ['loan'] },
  { id: 'other', label: 'Other', classes: ['other'] },
];

interface AccountGroup {
  id: string;
  label: string;
  accounts: AccountDTO[];
  total: number;
  currency: string;
  /** A subtotal across currencies would be meaningless, so it is not shown. */
  mixedCurrency: boolean;
}

/** Bucket accounts by class for display, dropping groups nobody has. */
function groupAccounts(accounts: AccountDTO[]): AccountGroup[] {
  return GROUPS.flatMap((group) => {
    const members = accounts.filter((a) => group.classes.includes(a.accountClass));
    if (members.length === 0) return [];
    const currencies = new Set(members.map((a) => a.currency));
    return [
      {
        id: group.id,
        label: group.label,
        accounts: members,
        total: members.reduce((sum, a) => sum + a.balance, 0),
        currency: members[0]!.currency,
        mixedCurrency: currencies.size > 1,
      },
    ];
  });
}

export default function Accounts() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const adapters = useQuery({ queryKey: ['adapters'], queryFn: () => api.listAdapters() });

  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...BLANK });
  const patch = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));

  const reset = () => {
    setEditingId(null);
    setForm({ ...BLANK });
  };
  const onSaved = () => {
    reset();
    qc.invalidateQueries({ queryKey: ['accounts'] });
  };

  const toInput = () => ({
    name: form.name.trim(),
    institution: form.institution,
    type: form.type,
    adapterId: form.adapterId,
    startingBalance: parseAmountToMinor(form.startingBalance || '0') ?? 0,
    startingBalanceDate: form.startingBalanceDate || null,
  });

  const create = useMutation({
    mutationFn: () => api.createAccount(toInput()),
    onSuccess: onSaved,
  });
  const update = useMutation({
    mutationFn: () => api.updateAccount(editingId!, toInput()),
    onSuccess: onSaved,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteAccount(id),
    onSuccess: () => {
      if (editingId) reset();
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });

  const startEdit = (a: AccountDTO) => {
    setEditingId(a.id);
    setForm({
      name: a.name,
      institution: a.institution,
      type: a.type,
      adapterId: a.adapterId ?? 'generic',
      startingBalance: formatMinor(a.startingBalance),
      startingBalanceDate: a.startingBalanceDate ?? '',
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    (editingId ? update : create).mutate();
  };

  const pending = create.isPending || update.isPending;

  return (
    <div className="p-6">
      <PageHeader
        title="Accounts"
        subtitle="Each account maps to an institution CSV format (adapter)."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title={editingId ? 'Edit account' : 'Add account'} className="lg:col-span-1">
          <form className="space-y-3" onSubmit={submit}>
            <Field label="Name">
              <input
                className={inputClass}
                data-testid="account-name"
                value={form.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder="Everyday Checking"
              />
            </Field>
            <Field label="Institution">
              <input
                className={inputClass}
                value={form.institution}
                onChange={(e) => patch({ institution: e.target.value })}
                placeholder="Chase"
              />
            </Field>
            <Field label="Type">
              <select
                className={inputClass}
                data-testid="account-type"
                value={form.type}
                onChange={(e) => patch({ type: e.target.value })}
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="CSV adapter">
              <select
                className={inputClass}
                data-testid="account-adapter"
                value={form.adapterId}
                onChange={(e) => patch({ adapterId: e.target.value })}
              >
                {(adapters.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starting balance">
                <input
                  className={inputClass}
                  data-testid="account-starting"
                  value={form.startingBalance}
                  onChange={(e) => patch({ startingBalance: e.target.value })}
                />
              </Field>
              <Field label="As of date">
                <input
                  type="date"
                  className={inputClass}
                  data-testid="account-starting-date"
                  value={form.startingBalanceDate}
                  onChange={(e) => patch({ startingBalanceDate: e.target.value })}
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={pending || !form.name.trim()} testId="account-submit">
                {pending ? 'Saving…' : editingId ? 'Save changes' : 'Add account'}
              </Button>
              {editingId && (
                <Button type="button" variant="ghost" onClick={reset}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>

        <Card title="Your accounts" className="lg:col-span-2">
          {queryState(accounts) ??
            ((accounts.data?.length ?? 0) === 0 ? (
              <Empty title="No accounts yet" hint="Add your first account to start importing." />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400">
                    <th scope="col" className="py-2">
                      Name
                    </th>
                    <th scope="col">Institution</th>
                    <th scope="col" className="text-right">
                      Current
                    </th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                {groupAccounts(accounts.data!).map((group) => (
                  <tbody key={group.id} data-testid={`account-group-${group.id}`}>
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={2}
                        className="pt-4 pb-1 text-left text-xs font-semibold uppercase tracking-wide text-slate-400"
                      >
                        {group.label}
                      </th>
                      <th
                        className="pt-4 pb-1 text-right text-xs font-semibold tabular-nums text-slate-500"
                        data-testid={`account-group-total-${group.id}`}
                      >
                        {group.mixedCurrency
                          ? '—'
                          : formatCurrency(group.total, group.currency)}
                      </th>
                      <th />
                    </tr>
                    {group.accounts.map((a) => (
                      <tr
                        key={a.id}
                        data-testid={`account-row-${a.id}`}
                        className={`border-t border-slate-100 dark:border-slate-800 ${editingId === a.id ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''}`}
                      >
                        <td className="py-2">
                          <span className="font-medium">{a.name}</span>
                          <span className="block text-xs text-slate-400">
                            {a.type.replace('_', ' ')}
                            {a.transactionCount === 0 && ' · no transactions yet'}
                          </span>
                        </td>
                        <td className="text-slate-500">{a.institution || '—'}</td>
                        <td
                          className="text-right tabular-nums"
                          data-testid={`account-balance-${a.id}`}
                        >
                          <span className={a.balance < 0 ? 'text-rose-600' : ''}>
                            {formatCurrency(a.balance, a.currency)}
                          </span>
                          <span className="block text-xs text-slate-400">
                            from {formatCurrency(a.startingBalance, a.currency)}
                          </span>
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <button
                            className="text-xs text-emerald-700 hover:underline dark:text-emerald-400"
                            data-testid={`account-edit-${a.id}`}
                            onClick={() => startEdit(a)}
                          >
                            edit
                          </button>
                          <button
                            className="ml-3 text-xs text-rose-500 hover:underline"
                            data-testid={`account-delete-${a.id}`}
                            onClick={() =>
                              confirm(
                                `Delete "${a.name}"? This removes its transactions and import history.`,
                              ) && remove.mutate(a.id)
                            }
                          >
                            delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            ))}
        </Card>
      </div>
    </div>
  );
}
