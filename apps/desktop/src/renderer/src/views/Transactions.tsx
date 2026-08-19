import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, formatMinor } from '@shiso/core';
import { api, formatCurrency, fileToBase64, formatBytes } from '../api';
import { Button, Card, Field, Modal, PageHeader, Empty, inputClass, queryState } from '../components/ui';
import { useAppStore } from '../store';
import type {
  AddAttachmentInput,
  AttachmentDTO,
  BulkTxnPatch,
  CreateTxnInput,
  SplitInput,
  TransactionDTO,
  TxnQuery,
  UpdateTxnInput,
} from '../../../shared/api';

// Category dropdown encodes three states: all / only-uncategorized / a specific id.
const ALL = '';
const UNCAT = 'uncat';
function encodeCat(id: number | null | undefined): string {
  if (id === undefined) return ALL;
  if (id === null) return UNCAT;
  return String(id);
}
function decodeCat(v: string): number | null | undefined {
  if (v === ALL) return undefined;
  if (v === UNCAT) return null;
  return Number(v);
}

// Modal category select: 'auto' = omit (apply rules, create only), 'none' = uncategorized.
const CAT_AUTO = 'auto';
const CAT_NONE = 'none';

interface TxnForm {
  accountId: string;
  postedDate: string;
  amount: string;
  description: string;
  merchant: string;
  category: string; // CAT_AUTO | CAT_NONE | stringified id
  isTransfer: boolean;
  notes: string;
}

const todayISO = () => new Date().toISOString().slice(0, 10);

function blankForm(accountId?: number): TxnForm {
  return {
    accountId: accountId != null ? String(accountId) : '',
    postedDate: todayISO(),
    amount: '',
    description: '',
    merchant: '',
    category: CAT_AUTO,
    isTransfer: false,
    notes: '',
  };
}

function formFromTxn(t: TransactionDTO): TxnForm {
  return {
    accountId: String(t.accountId),
    postedDate: t.postedDate,
    amount: formatMinor(t.amount),
    description: t.description,
    merchant: t.merchant,
    category: t.categoryId == null ? CAT_NONE : String(t.categoryId),
    isTransfer: t.isTransfer,
    notes: t.notes,
  };
}

export default function Transactions() {
  const qc = useQueryClient();
  // A drill-down from the dashboard seeds account/date/category on first render.
  const consumeDrill = useAppStore((s) => s.consumeDrill);
  const [drill] = useState<TxnQuery | null>(() => consumeDrill());

  const [search, setSearch] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [tagId, setTagId] = useState<number | undefined>(undefined);
  const [categoryId, setCategoryId] = useState<number | null | undefined>(drill?.categoryId);
  const [merchant, setMerchant] = useState<string | undefined>(drill?.merchant);
  const [accountIds, setAccountIds] = useState<number[]>(drill?.accountIds ?? []);
  const [from, setFrom] = useState<string | undefined>(drill?.from);
  const [to, setTo] = useState<string | undefined>(drill?.to);

  // Add/edit modal + multi-select state.
  const [modalOpen, setModalOpen] = useState(false);
  const [editTxn, setEditTxn] = useState<TransactionDTO | null>(null);
  const [form, setForm] = useState<TxnForm>(() => blankForm());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Split editor lines (edit modal only); non-empty means the row is being split.
  const [splitLines, setSplitLines] = useState<{ category: string; amount: string }[]>([]);
  // Tags selected in the add/edit modal, plus the inline "new tag" input.
  const [selectedTagIds, setSelectedTagIds] = useState<Set<number>>(new Set());
  const [newTagName, setNewTagName] = useState('');
  const patchForm = (p: Partial<TxnForm>) => setForm((f) => ({ ...f, ...p }));

  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const tags = useQuery({ queryKey: ['tags'], queryFn: () => api.listTags() });

  const query: TxnQuery = {
    search: search || undefined,
    needsReview: reviewOnly || undefined,
    categoryId,
    tagId,
    merchant,
    accountIds: accountIds.length ? accountIds : undefined,
    from,
    to,
    limit: 200,
  };
  const txns = useQuery({
    queryKey: ['transactions', query],
    queryFn: () => api.listTransactions(query),
  });

  const setCategory = useMutation({
    mutationFn: ({ id, categoryId }: { id: number; categoryId: number | null }) =>
      api.setTransactionCategory(id, categoryId),
    onSuccess: () => qc.invalidateQueries(),
  });

  const setTransfer = useMutation({
    mutationFn: ({ id, isTransfer }: { id: number; isTransfer: boolean }) => api.setTransactionTransfer(id, isTransfer),
    onSuccess: () => qc.invalidateQueries(),
  });

  const closeModal = () => {
    setModalOpen(false);
    setEditTxn(null);
    setSplitLines([]);
    setSelectedTagIds(new Set());
    setNewTagName('');
  };

  const createTxn = useMutation({
    mutationFn: async ({ input, tagIds }: { input: CreateTxnInput; tagIds: number[] }) => {
      const created = await api.createTransaction(input);
      if (tagIds.length) await api.setTransactionTags(created.id, tagIds);
    },
    onSuccess: () => {
      qc.invalidateQueries();
      closeModal();
    },
  });
  const updateTxn = useMutation({
    mutationFn: async ({ id, patch, tagIds }: { id: number; patch: UpdateTxnInput; tagIds: number[] }) => {
      await api.updateTransaction(id, patch);
      await api.setTransactionTags(id, tagIds);
    },
    onSuccess: () => {
      qc.invalidateQueries();
      closeModal();
    },
  });
  const createTagMut = useMutation({
    mutationFn: (name: string) => api.createTag(name),
    onSuccess: (tag) => {
      qc.invalidateQueries({ queryKey: ['tags'] });
      setSelectedTagIds((prev) => new Set(prev).add(tag.id));
      setNewTagName('');
    },
  });
  const deleteTxn = useMutation({
    mutationFn: (id: number) => api.deleteTransaction(id),
    onSuccess: () => qc.invalidateQueries(),
  });
  const bulkUpdate = useMutation({
    mutationFn: ({ ids, patch }: { ids: number[]; patch: BulkTxnPatch }) => api.bulkUpdateTransactions(ids, patch),
    onSuccess: () => {
      qc.invalidateQueries();
      setSelected(new Set());
    },
  });
  const bulkDelete = useMutation({
    mutationFn: (ids: number[]) => api.bulkDeleteTransactions(ids),
    onSuccess: () => {
      qc.invalidateQueries();
      setSelected(new Set());
    },
  });
  const saveSplitsMut = useMutation({
    mutationFn: ({ id, splits }: { id: number; splits: SplitInput[] }) => api.setTransactionSplits(id, splits),
    onSuccess: () => {
      qc.invalidateQueries();
      closeModal();
    },
  });
  const clearSplitsMut = useMutation({
    mutationFn: (id: number) => api.clearTransactionSplits(id),
    onSuccess: () => {
      qc.invalidateQueries();
      closeModal();
    },
  });

  const accountName = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of accounts.data ?? []) m.set(a.id, a.name);
    return m;
  }, [accounts.data]);

  const accountCurrency = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of accounts.data ?? []) m.set(a.id, a.currency);
    return m;
  }, [accounts.data]);

  const openAdd = () => {
    const defaultAccount = accountIds[0] ?? accounts.data?.[0]?.id;
    setForm(blankForm(defaultAccount));
    setSplitLines([]);
    setSelectedTagIds(new Set());
    setNewTagName('');
    setEditTxn(null);
    setModalOpen(true);
  };
  const openEdit = async (t: TransactionDTO) => {
    // Seed the split editor from any existing lines so re-splitting starts populated.
    const splits = t.splitCount > 0 ? await api.listTransactionSplits(t.id) : [];
    setSplitLines(splits.map((s) => ({ category: s.categoryId == null ? '' : String(s.categoryId), amount: formatMinor(s.amount) })));
    setSelectedTagIds(new Set(t.tags.map((tg) => tg.id)));
    setNewTagName('');
    setForm(formFromTxn(t));
    setEditTxn(t);
    setModalOpen(true);
  };
  const toggleTag = (id: number) =>
    setSelectedTagIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Split editor derived state. `splitting` locks the parent amount/category so
  // the lines always reconcile against the persisted transaction total.
  const splitting = splitLines.length > 0;
  const splitTarget = editTxn?.amount ?? 0;
  const splitSum = splitLines.reduce((acc, l) => acc + (parseAmountToMinor(l.amount) ?? 0), 0);
  const splitRemainder = splitTarget - splitSum;
  const splitsSaveable =
    splitLines.length >= 2 &&
    splitLines.every((l) => l.amount !== '' && parseAmountToMinor(l.amount) !== null) &&
    splitRemainder === 0;
  const startSplit = () =>
    setSplitLines([
      { category: '', amount: '' },
      { category: '', amount: '' },
    ]);
  const addSplitLine = () => setSplitLines((ls) => [...ls, { category: '', amount: '' }]);
  const removeSplitLine = (i: number) => setSplitLines((ls) => ls.filter((_, idx) => idx !== i));
  const patchSplitLine = (i: number, p: Partial<{ category: string; amount: string }>) =>
    setSplitLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...p } : l)));
  const saveSplits = () => {
    if (!editTxn || !splitsSaveable) return;
    const splits: SplitInput[] = splitLines.map((l) => ({
      categoryId: l.category ? Number(l.category) : null,
      amount: parseAmountToMinor(l.amount)!,
    }));
    saveSplitsMut.mutate({ id: editTxn.id, splits });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseAmountToMinor(form.amount);
    if (!form.accountId || !form.postedDate || amount === null) return;
    const base = {
      accountId: Number(form.accountId),
      postedDate: form.postedDate,
      amount,
      description: form.description.trim(),
      isTransfer: form.isTransfer,
      notes: form.notes,
    };
    const tagIds = [...selectedTagIds];
    const merchantInput = form.merchant.trim();
    if (editTxn) {
      const categoryId = form.category === CAT_NONE ? null : Number(form.category);
      const patch: UpdateTxnInput = { ...base, categoryId };
      // Only send merchant when the user changed it; otherwise a description edit
      // re-derives it on the backend.
      if (merchantInput !== editTxn.merchant) patch.merchant = merchantInput;
      updateTxn.mutate({ id: editTxn.id, patch, tagIds });
    } else {
      // Omit categoryId on 'auto' so rules apply, mirroring import.
      const input: CreateTxnInput =
        form.category === CAT_AUTO
          ? { ...base }
          : { ...base, categoryId: form.category === CAT_NONE ? null : Number(form.category) };
      if (merchantInput) input.merchant = merchantInput; // else backend derives
      createTxn.mutate({ input, tagIds });
    }
  };

  const rows = txns.data?.rows ?? [];
  // The register column only appears when the backend confirms the query was
  // narrow enough for a running balance to mean anything (one account, no
  // row-excluding filter).
  const showRegister = txns.data?.registerScoped ?? false;
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleRow = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));

  const amountValid = parseAmountToMinor(form.amount) !== null;
  const formValid = !!form.accountId && !!form.postedDate && amountValid;
  const saving = createTxn.isPending || updateTxn.isPending;

  // A date/account scope can only arrive via drill-down; surface it as clearable chips.
  const scopeChips: string[] = [];
  if (from || to) scopeChips.push(`${from ?? '…'} → ${to ?? '…'}`);
  if (merchant) scopeChips.push(`Merchant: ${merchant || '(no merchant)'}`);
  for (const id of accountIds) scopeChips.push(accountName.get(id) ?? `Account ${id}`);
  const scoped = scopeChips.length > 0;
  const clearScope = () => {
    setFrom(undefined);
    setTo(undefined);
    setMerchant(undefined);
    setAccountIds([]);
  };

  const selectedIds = [...selected];

  return (
    <div className="p-6">
      <div className="flex items-start justify-between">
        <PageHeader title="Transactions" subtitle={`${txns.data?.total ?? 0} total`} />
        <Button onClick={openAdd} testId="txn-add">
          Add transaction
        </Button>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            className={`${inputClass} max-w-xs`}
            data-testid="txn-search"
            placeholder="Search description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className={`${inputClass} w-48`}
            data-testid="txn-category-filter"
            value={encodeCat(categoryId)}
            onChange={(e) => setCategoryId(decodeCat(e.target.value))}
          >
            <option value={ALL}>All categories</option>
            <option value={UNCAT}>Uncategorized</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            className={`${inputClass} w-40`}
            data-testid="txn-tag-filter"
            aria-label="Filter by tag"
            value={tagId ?? ''}
            onChange={(e) => setTagId(e.target.value ? Number(e.target.value) : undefined)}
          >
            <option value="">All tags</option>
            {tags.data?.map((tg) => (
              <option key={tg.id} value={tg.id}>
                {tg.name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-500">
            <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
            Needs review only
          </label>
        </div>

        {scoped && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs" data-testid="txn-scope">
            <span className="text-slate-400">Filtered from dashboard:</span>
            {scopeChips.map((c) => (
              <span
                key={c}
                className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                {c}
              </span>
            ))}
            <button
              className="text-slate-500 underline hover:text-slate-700"
              data-testid="txn-clear-scope"
              onClick={clearScope}
            >
              clear
            </button>
          </div>
        )}

        {selectedIds.length > 0 && (
          <div
            className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm dark:border-emerald-900 dark:bg-emerald-950/30"
            data-testid="txn-selection-bar"
          >
            <span className="font-medium text-emerald-800 dark:text-emerald-300">{selectedIds.length} selected</span>
            <select
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
              data-testid="txn-bulk-category"
              aria-label="Set category for selected"
              value=""
              onChange={(e) => {
                if (e.target.value === '') return;
                const categoryId = e.target.value === UNCAT ? null : Number(e.target.value);
                bulkUpdate.mutate({ ids: selectedIds, patch: { categoryId } });
              }}
            >
              <option value="">Set category…</option>
              <option value={UNCAT}>Uncategorized</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              className="text-xs text-slate-600 underline hover:text-slate-800 dark:text-slate-300"
              data-testid="txn-bulk-transfer"
              onClick={() => bulkUpdate.mutate({ ids: selectedIds, patch: { isTransfer: true } })}
            >
              Mark transfer
            </button>
            <button
              className="text-xs text-slate-600 underline hover:text-slate-800 dark:text-slate-300"
              data-testid="txn-bulk-untransfer"
              onClick={() => bulkUpdate.mutate({ ids: selectedIds, patch: { isTransfer: false } })}
            >
              Not transfer
            </button>
            <button
              className="text-xs text-rose-600 underline hover:text-rose-800"
              data-testid="txn-bulk-delete"
              onClick={() =>
                confirm(`Delete ${selectedIds.length} transaction(s)? This can't be undone.`) &&
                bulkDelete.mutate(selectedIds)
              }
            >
              Delete
            </button>
            <button className="ml-auto text-xs text-slate-500 underline" onClick={() => setSelected(new Set())}>
              Clear selection
            </button>
          </div>
        )}

        {queryState(txns) ??
          (rows.length === 0 ? (
            <Empty title="No transactions" hint="Add one manually, import a CSV, or adjust the filters above." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400">
                    <th scope="col" className="py-2 pr-2">
                      <input
                        type="checkbox"
                        data-testid="txn-select-all"
                        aria-label="Select all"
                        checked={allSelected}
                        onChange={toggleAll}
                      />
                    </th>
                    <th scope="col" className="py-2">Date</th>
                    <th scope="col">Description</th>
                    <th scope="col">Category</th>
                    <th scope="col" className="text-center">Transfer</th>
                    <th scope="col" className="text-right">Amount</th>
                    {showRegister && (
                      <th scope="col" className="text-right">Balance</th>
                    )}
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr
                      key={t.id}
                      data-testid={`txn-row-${t.id}`}
                      className={`border-t border-slate-100 dark:border-slate-800 ${t.needsReview ? 'bg-amber-50/60 dark:bg-amber-950/30' : ''} ${selected.has(t.id) ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''}`}
                    >
                      <td className="pr-2">
                        <input
                          type="checkbox"
                          data-testid={`txn-select-${t.id}`}
                          aria-label="Select transaction"
                          checked={selected.has(t.id)}
                          onChange={() => toggleRow(t.id)}
                        />
                      </td>
                      <td className="py-1.5 whitespace-nowrap">{t.postedDate}</td>
                      <td className="max-w-md truncate" title={t.description}>
                        {t.description}
                        {t.source === 'manual' && (
                          <span
                            className="ml-2 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                            data-testid={`txn-manual-${t.id}`}
                          >
                            manual
                          </span>
                        )}
                        {t.tags.map((tg) => (
                          <span
                            key={tg.id}
                            className="ml-1.5 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"
                            data-testid={`txn-tag-${t.id}-${tg.id}`}
                          >
                            {tg.name}
                          </span>
                        ))}
                        {t.attachmentCount > 0 && (
                          <button
                            type="button"
                            className="ml-1.5 text-xs text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
                            data-testid={`txn-attachments-${t.id}`}
                            title={`${t.attachmentCount} attachment${t.attachmentCount > 1 ? 's' : ''}`}
                            onClick={() => void openEdit(t)}
                          >
                            📎{t.attachmentCount > 1 ? ` ${t.attachmentCount}` : ''}
                          </button>
                        )}
                      </td>
                      <td>
                        {t.splitCount > 0 ? (
                          <button
                            type="button"
                            className="text-xs font-medium text-slate-500 underline decoration-dotted hover:text-slate-700 dark:text-slate-400"
                            data-testid={`txn-split-badge-${t.id}`}
                            onClick={() => void openEdit(t)}
                          >
                            Split ({t.splitCount})
                          </button>
                        ) : (
                          <select
                            className="rounded border border-slate-200 bg-transparent px-2 py-1 text-xs dark:border-slate-700"
                            data-testid={`txn-category-${t.id}`}
                            aria-label="Category"
                            value={t.categoryId ?? ''}
                            onChange={(e) =>
                              setCategory.mutate({ id: t.id, categoryId: e.target.value ? Number(e.target.value) : null })
                            }
                          >
                            <option value="">Uncategorized</option>
                            {categories.data?.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          data-testid={`txn-transfer-${t.id}`}
                          aria-label="Mark as transfer"
                          checked={t.isTransfer}
                          onChange={(e) => setTransfer.mutate({ id: t.id, isTransfer: e.target.checked })}
                        />
                      </td>
                      <td className={`text-right font-medium ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {formatCurrency(t.amount, accountCurrency.get(t.accountId))}
                      </td>
                      {showRegister && (
                        <td
                          className="text-right tabular-nums text-slate-500"
                          data-testid={`txn-running-balance-${t.id}`}
                        >
                          {t.runningBalance == null
                            ? '—'
                            : formatCurrency(t.runningBalance, accountCurrency.get(t.accountId))}
                        </td>
                      )}
                      <td className="whitespace-nowrap text-right">
                        <button
                          className="text-xs text-emerald-700 hover:underline dark:text-emerald-400"
                          data-testid={`txn-edit-${t.id}`}
                          onClick={() => void openEdit(t)}
                        >
                          edit
                        </button>
                        <button
                          className="ml-3 text-xs text-rose-500 hover:underline"
                          data-testid={`txn-delete-${t.id}`}
                          onClick={() => confirm('Delete this transaction? This can’t be undone.') && deleteTxn.mutate(t.id)}
                        >
                          delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </Card>

      {modalOpen && (
        <Modal title={editTxn ? 'Edit transaction' : 'Add transaction'} onClose={closeModal} testId="txn-modal">
          <form className="space-y-3" onSubmit={submit}>
            <Field label="Account">
              <select
                className={inputClass}
                data-testid="txn-form-account"
                value={form.accountId}
                onChange={(e) => patchForm({ accountId: e.target.value })}
              >
                <option value="" disabled>
                  Select an account…
                </option>
                {(accounts.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date">
                <input
                  type="date"
                  className={inputClass}
                  data-testid="txn-form-date"
                  value={form.postedDate}
                  onChange={(e) => patchForm({ postedDate: e.target.value })}
                />
              </Field>
              <Field label="Amount (− = spending)">
                <input
                  className={`${inputClass} disabled:opacity-60`}
                  data-testid="txn-form-amount"
                  placeholder="-12.34"
                  value={form.amount}
                  disabled={splitting}
                  onChange={(e) => patchForm({ amount: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Description">
              <input
                className={inputClass}
                data-testid="txn-form-description"
                value={form.description}
                onChange={(e) => patchForm({ description: e.target.value })}
                placeholder="Coffee shop"
              />
            </Field>
            <Field label="Merchant">
              <input
                className={inputClass}
                data-testid="txn-form-merchant"
                value={form.merchant}
                onChange={(e) => patchForm({ merchant: e.target.value })}
                placeholder={editTxn ? '' : 'Auto-derived from description'}
              />
            </Field>
            <Field label="Category">
              <select
                className={`${inputClass} disabled:opacity-60`}
                data-testid="txn-form-category"
                value={form.category}
                disabled={splitting}
                onChange={(e) => patchForm({ category: e.target.value })}
              >
                {!editTxn && <option value={CAT_AUTO}>Auto (apply rules)</option>}
                <option value={CAT_NONE}>Uncategorized</option>
                {categories.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {splitting && (
                <span className="mt-1 block text-xs text-slate-400">Category is set per split line below.</span>
              )}
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                data-testid="txn-form-transfer"
                checked={form.isTransfer}
                onChange={(e) => patchForm({ isTransfer: e.target.checked })}
              />
              Transfer between my accounts (excluded from income/spending)
            </label>
            <Field label="Notes">
              <input
                className={inputClass}
                data-testid="txn-form-notes"
                value={form.notes}
                onChange={(e) => patchForm({ notes: e.target.value })}
              />
            </Field>
            <Field label="Tags">
              <div className="flex flex-wrap gap-1.5" data-testid="txn-form-tags">
                {(tags.data ?? []).map((tg) => {
                  const on = selectedTagIds.has(tg.id);
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      data-testid={`txn-form-tag-${tg.id}`}
                      aria-pressed={on}
                      onClick={() => toggleTag(tg.id)}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                        on
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {tg.name}
                    </button>
                  );
                })}
                {(tags.data?.length ?? 0) === 0 && (
                  <span className="text-xs text-slate-400">No tags yet — create one below.</span>
                )}
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  className={`${inputClass} py-1 text-sm`}
                  data-testid="txn-form-new-tag"
                  placeholder="New tag…"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (newTagName.trim()) createTagMut.mutate(newTagName.trim());
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => newTagName.trim() && createTagMut.mutate(newTagName.trim())}
                  disabled={!newTagName.trim() || createTagMut.isPending}
                >
                  Add
                </Button>
              </div>
            </Field>
            {editTxn && (
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800" data-testid="txn-split-panel">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">Split into categories</span>
                  {!splitting && (
                    <button
                      type="button"
                      className="text-xs text-emerald-700 underline dark:text-emerald-400"
                      data-testid="txn-split-start"
                      onClick={startSplit}
                    >
                      Split this transaction
                    </button>
                  )}
                </div>
                {splitting && (
                  <div className="space-y-2">
                    {splitLines.map((l, i) => (
                      <div key={i} className="flex items-center gap-2" data-testid={`txn-split-line-${i}`}>
                        <select
                          className="min-w-0 flex-1 rounded border border-slate-200 bg-transparent px-2 py-1 text-xs dark:border-slate-700"
                          aria-label="Split category"
                          value={l.category}
                          onChange={(e) => patchSplitLine(i, { category: e.target.value })}
                        >
                          <option value="">Uncategorized</option>
                          {categories.data?.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <input
                          className="w-24 rounded border border-slate-200 bg-transparent px-2 py-1 text-right text-xs dark:border-slate-700"
                          data-testid={`txn-split-amount-${i}`}
                          aria-label="Split amount"
                          placeholder="-0.00"
                          value={l.amount}
                          onChange={(e) => patchSplitLine(i, { amount: e.target.value })}
                        />
                        <button
                          type="button"
                          aria-label="Remove line"
                          className="text-slate-400 hover:text-rose-500"
                          onClick={() => removeSplitLine(i)}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        className="text-xs text-emerald-700 underline dark:text-emerald-400"
                        data-testid="txn-split-add"
                        onClick={addSplitLine}
                      >
                        + Add line
                      </button>
                      <span
                        className={`text-xs ${splitRemainder === 0 ? 'text-slate-400' : 'text-rose-600'}`}
                        data-testid="txn-split-remainder"
                      >
                        {splitRemainder === 0
                          ? 'Balanced'
                          : `Remainder ${formatCurrency(splitRemainder, accountCurrency.get(editTxn.accountId))}`}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        onClick={saveSplits}
                        disabled={!splitsSaveable || saveSplitsMut.isPending}
                        testId="txn-split-save"
                      >
                        Save splits
                      </Button>
                      {editTxn.splitCount > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => clearSplitsMut.mutate(editTxn.id)}
                          testId="txn-split-clear"
                        >
                          Remove splits
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {editTxn && <AttachmentsPanel txnId={editTxn.id} />}

            {form.amount !== '' && !amountValid && (
              <p className="text-xs text-rose-600">Enter a valid amount, e.g. -12.34</p>
            )}
            <div className="flex gap-2 pt-1">
              <Button type="submit" disabled={!formValid || saving} testId="txn-form-submit">
                {saving ? 'Saving…' : editTxn ? 'Save changes' : 'Add transaction'}
              </Button>
              <Button type="button" variant="ghost" onClick={closeModal}>
                Cancel
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/**
 * Attach receipts/invoices to a saved transaction. Files are read to base64 in the
 * renderer and stored in the DB; preview fetches the bytes on demand and builds a
 * data URL (image previews inline; any type can be downloaded).
 */
function AttachmentsPanel({ txnId }: { txnId: number }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['attachments', txnId], queryFn: () => api.listAttachments(txnId) });
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: number; url: string; isImage: boolean; filename: string } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['attachments', txnId] });
    // Keep the transaction list's 📎 count in sync.
    qc.invalidateQueries({ queryKey: ['transactions'] });
  };
  const add = useMutation({
    mutationFn: (input: AddAttachmentInput) => api.addAttachment(txnId, input),
    onSuccess: refresh,
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteAttachment(id),
    onSuccess: (_data, id) => {
      if (preview?.id === id) setPreview(null);
      refresh();
    },
  });

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    try {
      const data = await fileToBase64(file);
      add.mutate({ filename: file.name, mimeType: file.type, data });
    } catch {
      setError('Could not read that file');
    }
  };

  const togglePreview = async (a: AttachmentDTO) => {
    if (preview?.id === a.id) {
      setPreview(null);
      return;
    }
    const full = await api.readAttachment(a.id);
    if (!full) return;
    const mime = full.mimeType || 'application/octet-stream';
    setPreview({
      id: a.id,
      url: `data:${mime};base64,${full.data}`,
      isImage: mime.startsWith('image/'),
      filename: full.filename,
    });
  };

  // Non-images can't preview inline — fetch the bytes and save them to Downloads.
  const download = async (a: AttachmentDTO) => {
    const full = await api.readAttachment(a.id);
    if (!full) return;
    const link = document.createElement('a');
    link.href = `data:${full.mimeType || 'application/octet-stream'};base64,${full.data}`;
    link.download = full.filename;
    link.click();
  };

  const rows = list.data ?? [];

  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800" data-testid="txn-attachments-panel">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">Attachments</span>
        <label className="cursor-pointer text-xs text-emerald-700 underline dark:text-emerald-400">
          Add file…
          <input
            type="file"
            className="hidden"
            data-testid="txn-attachment-input"
            accept="image/*,application/pdf"
            onChange={(e) => void onPick(e)}
          />
        </label>
      </div>

      {rows.length === 0 ? (
        <p className="text-xs text-slate-400">No files attached. Add a receipt or invoice (image or PDF).</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((a) => {
            const isImage = a.mimeType.startsWith('image/');
            return (
              <li key={a.id} className="flex items-center gap-2 text-sm" data-testid={`txn-attachment-${a.id}`}>
                <span className="min-w-0 flex-1 truncate" title={a.filename}>
                  📎 {a.filename}
                </span>
                <span className="whitespace-nowrap text-xs text-slate-400">{formatBytes(a.size)}</span>
                {isImage ? (
                  <button type="button" className="text-xs text-emerald-700 hover:underline dark:text-emerald-400" onClick={() => void togglePreview(a)}>
                    {preview?.id === a.id ? 'hide' : 'view'}
                  </button>
                ) : (
                  <button type="button" className="text-xs text-emerald-700 hover:underline dark:text-emerald-400" onClick={() => void download(a)}>
                    download
                  </button>
                )}
                <button
                  type="button"
                  className="text-xs text-rose-500 hover:underline"
                  data-testid={`txn-attachment-delete-${a.id}`}
                  onClick={() => confirm(`Remove "${a.filename}"?`) && remove.mutate(a.id)}
                >
                  delete
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {preview && (
        <div className="mt-3" data-testid="txn-attachment-preview">
          {preview.isImage ? (
            <img src={preview.url} alt={preview.filename} className="max-h-64 max-w-full rounded border border-slate-200 dark:border-slate-700" />
          ) : (
            <a href={preview.url} download={preview.filename} className="text-xs text-emerald-700 underline dark:text-emerald-400">
              Download {preview.filename} to open
            </a>
          )}
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </div>
  );
}
