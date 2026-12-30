import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor } from '@shiso/core';
import { api, formatCurrency } from '../api';
import {
  Button,
  Card,
  Field,
  Modal,
  PageHeader,
  Empty,
  inputClass,
  queryState,
} from '../components/ui';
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

/**
 * Record what an account really held on a date, and optionally post an
 * adjustment. A cash account is *counted* (the money is in front of you and the
 * ledger is what's wrong-by-omission); a bank account is *reconciled* against a
 * statement. Same dialog, different language and different correction — see the
 * backend's reconcileAccount.
 */
function ReconcileModal({ account, onClose }: { account: AccountDTO; onClose: () => void }) {
  const qc = useQueryClient();
  const isWallet = account.type === 'cash';
  const [asOfDate, setAsOfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [asserted, setAsserted] = useState(formatMinor(account.balance));
  const [createAdjustment, setCreateAdjustment] = useState(true);

  const history = useQuery({
    queryKey: ['balanceAssertions', account.id],
    queryFn: () => api.listBalanceAssertions(account.id),
  });

  const assertedMinor = parseAmountToMinor(asserted);
  // The dialog compares against today's balance; the backend recomputes as of
  // the chosen date, so this preview is indicative until saved.
  const delta = assertedMinor == null ? null : assertedMinor - account.balance;

  const save = useMutation({
    mutationFn: () =>
      api.reconcileAccount({
        accountId: account.id,
        asOfDate,
        assertedBalance: assertedMinor!,
        createAdjustment,
      }),
    onSuccess: () => {
      qc.invalidateQueries();
      onClose();
    },
  });

  return (
    <Modal
      title={isWallet ? `Count ${account.name}` : `Reconcile ${account.name}`}
      onClose={onClose}
      testId="reconcile-modal"
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (assertedMinor != null) save.mutate();
        }}
      >
        <p className="text-sm text-slate-500">
          {isWallet
            ? 'Count the cash you actually have. Any difference is real spending or income that was never recorded.'
            : 'Enter the balance from your statement. Any difference usually means a missing import.'}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="As of date">
            <input
              type="date"
              className={inputClass}
              data-testid="reconcile-date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
            />
          </Field>
          <Field label={isWallet ? 'Amount counted' : 'Statement balance'}>
            <input
              className={inputClass}
              data-testid="reconcile-amount"
              value={asserted}
              onChange={(e) => setAsserted(e.target.value)}
            />
          </Field>
        </div>

        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
          <div className="flex justify-between">
            <span className="text-slate-500">Shiso computes</span>
            <span className="tabular-nums">{formatCurrency(account.balance, account.currency)}</span>
          </div>
          <div className="mt-1 flex justify-between font-medium">
            <span>Difference</span>
            <span
              className={`tabular-nums ${delta ? 'text-amber-600' : 'text-emerald-600'}`}
              data-testid="reconcile-delta"
            >
              {delta == null ? '—' : formatCurrency(delta, account.currency)}
            </span>
          </div>
        </div>

        {delta !== 0 && delta != null && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-emerald-600"
              data-testid="reconcile-adjust"
              checked={createAdjustment}
              onChange={(e) => setCreateAdjustment(e.target.checked)}
            />
            <span>
              Add a {formatCurrency(delta, account.currency)} adjustment so the ledger matches
              <span className="block text-xs text-slate-500">
                {isWallet
                  ? delta < 0
                    ? 'Recorded as cash spending.'
                    : 'Recorded as cash received.'
                  : 'Recorded as a transfer-kind adjustment, so it will not affect your spending reports.'}
              </span>
            </span>
          </label>
        )}

        {save.isError && (
          <p className="text-sm text-rose-600">{(save.error as Error).message}</p>
        )}

        <div className="flex gap-2">
          <Button type="submit" disabled={assertedMinor == null || save.isPending} testId="reconcile-save">
            {save.isPending ? 'Saving…' : 'Record'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>

      {(history.data?.length ?? 0) > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Earlier records
          </h3>
          <ul className="space-y-1 text-sm" data-testid="reconcile-history">
            {history.data!.slice(0, 5).map((a) => (
              <li key={a.id} className="flex justify-between gap-3">
                <span className="text-slate-500">{a.asOfDate}</span>
                <span className="tabular-nums">
                  {formatCurrency(a.assertedBalance, account.currency)}
                  {a.delta !== 0 && (
                    <span className="ml-2 text-amber-600">
                      ({formatCurrency(a.delta, account.currency)})
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

export default function Accounts() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const adapters = useQuery({ queryKey: ['adapters'], queryFn: () => api.listAdapters() });
  const [reconciling, setReconciling] = useState<AccountDTO | null>(null);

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
                          {a.accountClass !== 'investment' && (
                            <button
                              className="mr-3 text-xs text-slate-600 hover:underline dark:text-slate-300"
                              data-testid={`account-reconcile-${a.id}`}
                              onClick={() => setReconciling(a)}
                            >
                              {a.type === 'cash' ? 'count' : 'reconcile'}
                            </button>
                          )}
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

      {reconciling && (
        <ReconcileModal account={reconciling} onClose={() => setReconciling(null)} />
      )}
    </div>
  );
}
