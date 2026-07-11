import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { orderCategoryTree, parseAmountToMinor, formatMinor, type RuleMatcher } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, Button, Field, inputClass } from '../components/ui';
import type { AccountDTO, CategoryDTO, RuleDTO } from '../../../shared/api';

// ---- matcher <-> editable form -------------------------------------------

interface MatcherForm {
  descMode: 'contains' | 'regex';
  desc: string;
  amountMin: string; // dollars, as typed
  amountMax: string;
  accountId: number | null;
}

const EMPTY_FORM: MatcherForm = { descMode: 'contains', desc: '', amountMin: '', amountMax: '', accountId: null };

function matcherToForm(m: RuleMatcher | undefined): MatcherForm {
  if (!m) return EMPTY_FORM;
  return {
    descMode: m.descriptionRegex !== undefined ? 'regex' : 'contains',
    desc: m.descriptionRegex ?? m.descriptionContains ?? '',
    amountMin: m.amountMin !== undefined ? formatMinor(m.amountMin) : '',
    amountMax: m.amountMax !== undefined ? formatMinor(m.amountMax) : '',
    accountId: m.accountId ?? null,
  };
}

/** Build a validated-shape matcher, or null if the form specifies no condition. */
function formToMatcher(f: MatcherForm): RuleMatcher | null {
  const m: RuleMatcher = {};
  const desc = f.desc.trim();
  if (desc) {
    if (f.descMode === 'regex') m.descriptionRegex = desc;
    else m.descriptionContains = desc;
  }
  const min = f.amountMin.trim() ? parseAmountToMinor(f.amountMin) : null;
  const max = f.amountMax.trim() ? parseAmountToMinor(f.amountMax) : null;
  if (min !== null && min !== undefined) m.amountMin = min;
  if (max !== null && max !== undefined) m.amountMax = max;
  if (f.accountId !== null) m.accountId = f.accountId;
  return Object.keys(m).length > 0 ? m : null;
}

function matcherSummary(m: RuleMatcher, accountName: (id: number) => string): string {
  const parts: string[] = [];
  if (m.descriptionContains) parts.push(`contains “${m.descriptionContains}”`);
  if (m.descriptionRegex) parts.push(`matches /${m.descriptionRegex}/`);
  if (m.amountMin !== undefined) parts.push(`≥ ${formatCurrency(m.amountMin)}`);
  if (m.amountMax !== undefined) parts.push(`≤ ${formatCurrency(m.amountMax)}`);
  if (m.accountId !== undefined) parts.push(`in ${accountName(m.accountId)}`);
  return parts.join(' · ') || 'any transaction';
}

// ---- view -----------------------------------------------------------------

export default function Rules() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [applied, setApplied] = useState<number | null>(null);

  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.listRules() });
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });

  const onError = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const invalidate = () => {
    setError(null);
    return qc.invalidateQueries();
  };

  const create = useMutation({
    mutationFn: (input: { matcher: RuleMatcher; categoryId: number }) => api.createRule(input),
    onSuccess: invalidate,
    onError,
  });
  const update = useMutation({
    mutationFn: ({ id, matcher, categoryId }: { id: number; matcher: RuleMatcher; categoryId: number }) =>
      api.updateRule(id, { matcher, categoryId }),
    onSuccess: () => {
      setEditingId(null);
      return invalidate();
    },
    onError,
  });
  const remove = useMutation({ mutationFn: (id: number) => api.deleteRule(id), onSuccess: invalidate, onError });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) => api.toggleRule(id, enabled),
    onSuccess: invalidate,
    onError,
  });
  const reorder = useMutation({ mutationFn: (ids: number[]) => api.reorderRules(ids), onSuccess: invalidate, onError });
  const apply = useMutation({
    mutationFn: () => api.applyRules(),
    onSuccess: (count) => {
      setApplied(count);
      return invalidate();
    },
    onError,
  });

  const catList = categories.data ?? [];
  const catName = useMemo(() => {
    const map = new Map(catList.map((c) => [c.id, c.name]));
    return (id: number) => map.get(id) ?? 'Unknown';
  }, [catList]);
  const acctName = useMemo(() => {
    const map = new Map((accounts.data ?? []).map((a) => [a.id, a.name]));
    return (id: number) => map.get(id) ?? `Account ${id}`;
  }, [accounts.data]);

  const ordered = rules.data ?? []; // listRules returns ascending priority (evaluation order)

  const move = (index: number, delta: number) => {
    const ids = ordered.map((r) => r.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    reorder.mutate(ids);
  };

  return (
    <div className="p-6">
      <PageHeader title="Rules" subtitle="Auto-categorize transactions; the first matching rule wins" />

      {error && (
        <div
          className="mb-4 flex items-center justify-between rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          data-testid="rule-error"
        >
          <span>{error}</span>
          <button className="text-rose-500 underline" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <Card className="mb-6" title="New rule">
        <RuleForm
          key="new"
          categories={catList}
          accounts={accounts.data ?? []}
          submitLabel="Add rule"
          pending={create.isPending}
          onSubmit={(matcher, categoryId) => create.mutate({ matcher, categoryId })}
        />
      </Card>

      <div className="mb-4 flex items-center gap-3">
        <Button variant="ghost" onClick={() => apply.mutate()} disabled={apply.isPending} testId="rules-apply">
          Apply rules to uncategorized
        </Button>
        {applied !== null && (
          <span className="text-sm text-slate-500" data-testid="rules-applied">
            Categorized {applied} transaction{applied === 1 ? '' : 's'}.
          </span>
        )}
      </div>

      <Card>
        {ordered.length === 0 ? (
          <Empty title="No rules yet" hint="Add a rule above, or use “Make a rule” when recategorizing a transaction." />
        ) : (
          <div className="space-y-1" data-testid="rule-rows">
            {ordered.map((rule, i) =>
              editingId === rule.id ? (
                <div key={rule.id} className="border-t border-slate-100 py-3 first:border-t-0 dark:border-slate-800">
                  <RuleForm
                    categories={catList}
                    accounts={accounts.data ?? []}
                    initialMatcher={rule.matcher}
                    initialCategoryId={rule.categoryId}
                    submitLabel="Save"
                    pending={update.isPending}
                    onCancel={() => setEditingId(null)}
                    onSubmit={(matcher, categoryId) => update.mutate({ id: rule.id, matcher, categoryId })}
                  />
                </div>
              ) : (
                <RuleRow
                  key={rule.id}
                  rule={rule}
                  index={i}
                  count={ordered.length}
                  categoryName={catName(rule.categoryId)}
                  summary={matcherSummary(rule.matcher, acctName)}
                  onEdit={() => setEditingId(rule.id)}
                  onDelete={() => remove.mutate(rule.id)}
                  onToggle={(enabled) => toggle.mutate({ id: rule.id, enabled })}
                  onMove={(delta) => move(i, delta)}
                />
              ),
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function RuleRow({
  rule,
  index,
  count,
  categoryName,
  summary,
  onEdit,
  onDelete,
  onToggle,
  onMove,
}: {
  rule: RuleDTO;
  index: number;
  count: number;
  categoryName: string;
  summary: string;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: (enabled: boolean) => void;
  onMove: (delta: number) => void;
}) {
  return (
    <div
      className={`grid grid-cols-[auto_1fr_10rem_auto] items-center gap-3 border-t border-slate-100 py-2 first:border-t-0 dark:border-slate-800 ${rule.enabled ? '' : 'opacity-50'}`}
      data-testid={`rule-row-${rule.id}`}
    >
      <div className="flex flex-col text-slate-400">
        <button
          className="leading-none hover:text-slate-700 disabled:opacity-30"
          onClick={() => onMove(-1)}
          disabled={index === 0}
          title="Move up"
          aria-label="Move rule up"
          data-testid={`rule-up-${rule.id}`}
        >
          ▲
        </button>
        <button
          className="leading-none hover:text-slate-700 disabled:opacity-30"
          onClick={() => onMove(1)}
          disabled={index === count - 1}
          title="Move down"
          aria-label="Move rule down"
          data-testid={`rule-down-${rule.id}`}
        >
          ▼
        </button>
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm" title={summary}>
          {summary}
        </div>
      </div>
      <div className="truncate text-sm font-medium text-emerald-700 dark:text-emerald-400" title={categoryName}>
        → {categoryName}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <label className="flex items-center gap-1 text-slate-500" title="Enable / disable">
          <input
            type="checkbox"
            checked={rule.enabled}
            data-testid={`rule-toggle-${rule.id}`}
            onChange={(e) => onToggle(e.target.checked)}
          />
        </label>
        <button className="text-slate-500 hover:text-slate-800" data-testid={`rule-edit-${rule.id}`} onClick={onEdit}>
          Edit
        </button>
        <button
          className="text-rose-600 hover:text-rose-700"
          data-testid={`rule-delete-${rule.id}`}
          onClick={onDelete}
          title="Delete rule"
          aria-label="Delete rule"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

function RuleForm({
  categories,
  accounts,
  initialMatcher,
  initialCategoryId,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  categories: CategoryDTO[];
  accounts: AccountDTO[];
  initialMatcher?: RuleMatcher;
  initialCategoryId?: number;
  submitLabel: string;
  pending?: boolean;
  onSubmit: (matcher: RuleMatcher, categoryId: number) => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState<MatcherForm>(() => matcherToForm(initialMatcher));
  const [categoryId, setCategoryId] = useState<number>(initialCategoryId ?? categories[0]?.id ?? 0);
  const patch = (p: Partial<MatcherForm>) => setForm((f) => ({ ...f, ...p }));

  const matcher = formToMatcher(form);
  const test = useQuery({
    queryKey: ['testRule', matcher],
    queryFn: () => api.testRule(matcher!),
    enabled: matcher !== null,
  });

  const catOptions = useMemo(() => orderCategoryTree(categories), [categories]);
  const canSubmit = matcher !== null && categoryId > 0;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <select
          className={inputClass}
          data-testid="rule-desc-mode"
          value={form.descMode}
          onChange={(e) => patch({ descMode: e.target.value as MatcherForm['descMode'] })}
        >
          <option value="contains">contains</option>
          <option value="regex">regex</option>
        </select>
        <input
          className={inputClass}
          data-testid="rule-desc"
          placeholder={form.descMode === 'regex' ? 'e.g. ^amzn( mktp)?' : 'e.g. safeway'}
          value={form.desc}
          onChange={(e) => patch({ desc: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-4 gap-3">
        <Field label="Amount ≥ ($)">
          <input
            className={inputClass}
            inputMode="decimal"
            data-testid="rule-amount-min"
            placeholder="any"
            value={form.amountMin}
            onChange={(e) => patch({ amountMin: e.target.value })}
          />
        </Field>
        <Field label="Amount ≤ ($)">
          <input
            className={inputClass}
            inputMode="decimal"
            data-testid="rule-amount-max"
            placeholder="any"
            value={form.amountMax}
            onChange={(e) => patch({ amountMax: e.target.value })}
          />
        </Field>
        <Field label="Account">
          <select
            className={inputClass}
            data-testid="rule-account"
            value={form.accountId ?? ''}
            onChange={(e) => patch({ accountId: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">any account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Category">
          <select
            className={inputClass}
            data-testid="rule-category"
            value={categoryId || ''}
            onChange={(e) => setCategoryId(Number(e.target.value))}
          >
            {catOptions.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {' '.repeat(depth * 2) + node.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="flex items-center gap-3">
        <Button testId="rule-submit" onClick={() => matcher && onSubmit(matcher, categoryId)} disabled={!canSubmit || pending}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <span className="text-sm text-slate-500" data-testid="rule-test-count">
          {matcher === null
            ? 'Add at least one condition'
            : test.isLoading
              ? 'Testing…'
              : `Matches ${test.data ?? 0} existing transaction${test.data === 1 ? '' : 's'}`}
        </span>
      </div>
    </div>
  );
}
