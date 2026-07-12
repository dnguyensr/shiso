import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Button, Card, Empty, Field, Modal, PageHeader, inputClass, queryState } from '../components/ui';
import { useAppStore } from '../store';
import type { BillCadence, BillDTO, CreateBillInput, RecurringSeries, UpdateBillInput } from '../../../shared/api';

const CADENCE_LABEL: Record<BillCadence, string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
  once: 'One-time',
};

/** Per-month equivalent of one bill, for the headline total. */
const MONTHLY_FACTOR: Record<BillCadence, number> = {
  weekly: 30.44 / 7,
  biweekly: 30.44 / 14,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
  once: 0,
};

const todayISO = () => new Date().toISOString().slice(0, 10);
/** Whole days from today to an ISO date (negative = overdue). */
function daysUntil(date: string): number {
  const DAY = 86400000;
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayISO()}T00:00:00Z`)) / DAY);
}

const BLANK = {
  name: '',
  merchant: '',
  amount: '',
  cadence: 'monthly' as BillCadence,
  anchorDate: '',
  autopay: false,
  notes: '',
};

export default function Bills() {
  const qc = useQueryClient();
  const openTransactions = useAppStore((s) => s.openTransactions);
  const bills = useQuery({ queryKey: ['bills'], queryFn: () => api.listBills() });
  const recurring = useQuery({ queryKey: ['recurring'], queryFn: () => api.listRecurring() });

  const [editing, setEditing] = useState<BillDTO | null>(null);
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
    qc.invalidateQueries({ queryKey: ['bills'] });
  };

  const openCreate = (prefill?: Partial<typeof form>) => {
    setForm({ ...BLANK, anchorDate: todayISO(), ...prefill });
    setCreating(true);
  };
  const openEdit = (b: BillDTO) => {
    setForm({
      name: b.name,
      merchant: b.merchant,
      amount: b.amount ? formatMinor(b.amount) : '',
      cadence: b.cadence,
      anchorDate: b.anchorDate,
      autopay: b.autopay,
      notes: b.notes,
    });
    setEditing(b);
  };

  const toInput = (): CreateBillInput => ({
    name: form.name.trim(),
    merchant: form.merchant.trim(),
    amount: parseAmountToMinor(form.amount || '0') ?? 0,
    cadence: form.cadence,
    anchorDate: form.anchorDate,
    autopay: form.autopay,
    notes: form.notes,
  });

  const create = useMutation({ mutationFn: () => api.createBill(toInput()), onSuccess: onSaved });
  const update = useMutation({
    mutationFn: () => api.updateBill(editing!.id, toInput() as UpdateBillInput),
    onSuccess: onSaved,
  });
  const setArchived = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) => api.updateBill(id, { archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bills'] }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteBill(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bills'] }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.anchorDate) return;
    (editing ? update : create).mutate();
  };

  const rows = bills.data ?? [];
  const active = rows.filter((b) => !b.archived);
  const archived = rows.filter((b) => b.archived);
  const monthlyTotal = active.reduce((sum, b) => sum + b.amount * MONTHLY_FACTOR[b.cadence], 0);
  const dueSoon = active.filter((b) => !b.paid && daysUntil(b.dueDate) <= 14);

  // Detected recurring expenses that aren't tracked as a bill yet — one click away.
  const knownMerchants = new Set(rows.map((b) => b.merchant).filter(Boolean));
  const suggestions = (recurring.data ?? []).filter((r) => r.typicalAmount < 0 && !knownMerchants.has(r.merchant));

  const suggest = (r: RecurringSeries) =>
    openCreate({
      name: r.merchant,
      merchant: r.merchant,
      amount: formatMinor(Math.abs(r.typicalAmount)),
      cadence: r.cadence,
      anchorDate: r.nextDate,
    });

  const mutationError = create.error ?? update.error;
  const pending = create.isPending || update.isPending;

  return (
    <div className="p-6">
      <div className="flex items-start justify-between">
        <PageHeader title="Bills" subtitle="Upcoming and recurring bills, tracked from your own ledger" />
        <Button onClick={() => openCreate()} testId="bill-new">
          New bill
        </Button>
      </div>

      {active.length > 0 && (
        <div className="mb-4 text-sm text-slate-500">
          Est. bills:{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(Math.round(monthlyTotal))}</span> / month
          {dueSoon.length > 0 && (
            <>
              {' · '}
              <span className="font-medium text-amber-600 dark:text-amber-400">{dueSoon.length} due in the next 14 days</span>
            </>
          )}
        </div>
      )}

      <Card>
        {queryState(bills) ??
          (rows.length === 0 ? (
            <Empty
              title="No bills yet"
              hint="Add a bill by hand, or pick one up from the detected recurring transactions below."
            />
          ) : (
            <BillTable
              bills={active}
              onEdit={openEdit}
              onArchive={(b) => setArchived.mutate({ id: b.id, archived: !b.archived })}
              onDelete={(b) => confirm(`Delete bill "${b.name}"?`) && remove.mutate(b.id)}
              onOpenMerchant={(m) => openTransactions({ merchant: m })}
            />
          ))}
      </Card>

      {suggestions.length > 0 && (
        <Card title="Detected recurring charges — track as bills?" className="mt-6">
          <div className="flex flex-wrap gap-2">
            {suggestions.map((r) => (
              <button
                key={r.merchant}
                data-testid={`bill-suggest-${r.merchant}`}
                onClick={() => suggest(r)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:hover:text-emerald-400"
              >
                {r.merchant} · {formatCurrency(Math.abs(r.typicalAmount))} {CADENCE_LABEL[r.cadence].toLowerCase()}
              </button>
            ))}
          </div>
        </Card>
      )}

      {archived.length > 0 && (
        <Card title="Archived" className="mt-6 opacity-70">
          <BillTable
            bills={archived}
            onEdit={openEdit}
            onArchive={(b) => setArchived.mutate({ id: b.id, archived: !b.archived })}
            onDelete={(b) => confirm(`Delete bill "${b.name}"?`) && remove.mutate(b.id)}
            onOpenMerchant={(m) => openTransactions({ merchant: m })}
          />
        </Card>
      )}

      {(creating || editing) && (
        <Modal title={editing ? 'Edit bill' : 'New bill'} onClose={close} testId="bill-modal">
          <form className="space-y-3" onSubmit={submit}>
            <Field label="Name">
              <input
                className={inputClass}
                data-testid="bill-name"
                value={form.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder="Rent"
              />
            </Field>
            <Field label="Merchant (optional — matches transactions to mark the bill paid)">
              <input
                className={inputClass}
                data-testid="bill-merchant"
                value={form.merchant}
                onChange={(e) => patch({ merchant: e.target.value })}
                placeholder="Rent Mgmt Co"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Expected amount">
                <input
                  className={inputClass}
                  data-testid="bill-amount"
                  value={form.amount}
                  onChange={(e) => patch({ amount: e.target.value })}
                  placeholder="1500.00"
                />
              </Field>
              <Field label="Repeats">
                <select
                  className={inputClass}
                  data-testid="bill-cadence"
                  value={form.cadence}
                  onChange={(e) => patch({ cadence: e.target.value as BillCadence })}
                >
                  {(Object.keys(CADENCE_LABEL) as BillCadence[]).map((c) => (
                    <option key={c} value={c}>
                      {CADENCE_LABEL[c]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={form.cadence === 'once' ? 'Due date' : 'First due date'}>
              <input
                type="date"
                className={inputClass}
                data-testid="bill-anchor"
                value={form.anchorDate}
                onChange={(e) => patch({ anchorDate: e.target.value })}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.autopay} onChange={(e) => patch({ autopay: e.target.checked })} />
              Autopay (paid automatically — shown as a reminder only)
            </label>
            <Field label="Notes">
              <input className={inputClass} value={form.notes} onChange={(e) => patch({ notes: e.target.value })} />
            </Field>
            {mutationError != null && (
              <p className="text-sm text-rose-600">
                {mutationError instanceof Error ? mutationError.message : String(mutationError)}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending || !form.name.trim() || !form.anchorDate} testId="bill-submit">
                {pending ? 'Saving…' : editing ? 'Save changes' : 'Add bill'}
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

function BillTable({
  bills,
  onEdit,
  onArchive,
  onDelete,
  onOpenMerchant,
}: {
  bills: BillDTO[];
  onEdit: (b: BillDTO) => void;
  onArchive: (b: BillDTO) => void;
  onDelete: (b: BillDTO) => void;
  onOpenMerchant: (merchant: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-400">
            <th scope="col" className="py-2">Bill</th>
            <th scope="col">Repeats</th>
            <th scope="col" className="text-right">Amount</th>
            <th scope="col">Due</th>
            <th scope="col">Status</th>
            <th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {bills.map((b) => {
            const due = daysUntil(b.dueDate);
            const soon = !b.paid && !b.overdue && due <= 14;
            return (
              <tr key={b.id} data-testid={`bill-row-${b.id}`} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-2">
                  <span className="font-medium">{b.name}</span>
                  {b.autopay && (
                    <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                      autopay
                    </span>
                  )}
                  {b.merchant && (
                    <button
                      className="ml-2 text-xs text-slate-400 hover:text-emerald-700 hover:underline dark:hover:text-emerald-400"
                      onClick={() => onOpenMerchant(b.merchant)}
                      title="Show matching transactions"
                    >
                      {b.merchant}
                    </button>
                  )}
                </td>
                <td className="text-slate-500">{CADENCE_LABEL[b.cadence]}</td>
                <td className="text-right font-medium">{b.amount ? formatCurrency(b.amount) : '—'}</td>
                <td>
                  <span className={b.overdue ? 'font-medium text-rose-600' : soon ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-slate-500'}>
                    {b.dueDate}
                  </span>
                  {!b.paid && due >= 0 && due <= 14 && (
                    <span className="ml-1 text-xs text-slate-400">({due === 0 ? 'today' : `${due}d`})</span>
                  )}
                </td>
                <td data-testid={`bill-status-${b.id}`}>
                  {b.overdue ? (
                    <span className="font-medium text-rose-600">Overdue</span>
                  ) : b.paid ? (
                    <span className="text-emerald-600 dark:text-emerald-400" title={b.paidDate ? `Paid ${b.paidDate}` : undefined}>
                      Paid ✓
                    </span>
                  ) : b.paid === null ? (
                    <span className="text-slate-400" title="Set a merchant to detect payments automatically">
                      —
                    </span>
                  ) : (
                    <span className="text-slate-500">Upcoming</span>
                  )}
                </td>
                <td className="whitespace-nowrap text-right">
                  <button className="text-xs text-emerald-700 hover:underline dark:text-emerald-400" data-testid={`bill-edit-${b.id}`} onClick={() => onEdit(b)}>
                    edit
                  </button>
                  <button className="ml-3 text-xs text-slate-500 hover:underline" onClick={() => onArchive(b)}>
                    {b.archived ? 'unarchive' : 'archive'}
                  </button>
                  <button className="ml-3 text-xs text-rose-500 hover:underline" data-testid={`bill-delete-${b.id}`} onClick={() => onDelete(b)}>
                    delete
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
