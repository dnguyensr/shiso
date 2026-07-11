import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { orderCategoryTree, wouldCreateCycle, findCategoryConflict, type CategoryKind } from '@shiso/core';
import { api } from '../api';
import { Card, PageHeader, Empty, Button, Field, Modal, inputClass } from '../components/ui';
import type { CategoryDTO, CreateCategoryInput } from '../../../shared/api';

const KINDS: CategoryKind[] = ['expense', 'income', 'transfer'];

export default function Categories() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });

  // Any change can reassign a transaction's category, so refresh broadly.
  const onError = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const invalidate = () => {
    setError(null);
    return qc.invalidateQueries();
  };

  const create = useMutation({
    mutationFn: (input: CreateCategoryInput) => api.createCategory(input),
    onSuccess: invalidate,
    onError,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Parameters<typeof api.updateCategory>[1] }) =>
      api.updateCategory(id, patch),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({ mutationFn: (id: number) => api.deleteCategory(id), onSuccess: invalidate, onError });

  const cats = categories.data ?? [];
  const ordered = useMemo(() => orderCategoryTree(cats), [cats]);

  const [showAdd, setShowAdd] = useState(false);

  return (
    <div className="p-6">
      <PageHeader title="Categories" subtitle="Organize the tree used to classify every transaction" />

      {error && (
        <div
          className="mb-4 flex items-center justify-between rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          data-testid="category-error"
        >
          <span>{error}</span>
          <button className="text-rose-500 underline" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <div className="mb-4 flex justify-end">
        <Button testId="category-add-open" onClick={() => setShowAdd(true)}>
          + Add category
        </Button>
      </div>

      {showAdd && (
        <AddCategoryModal
          categories={cats}
          options={ordered}
          pending={create.isPending}
          onClose={() => setShowAdd(false)}
          onCreate={(input) => create.mutate(input, { onSuccess: () => setShowAdd(false) })}
        />
      )}

      <Card>
        {ordered.length === 0 ? (
          <Empty title="No categories" hint="Add one above to start classifying transactions." />
        ) : (
          <div className="space-y-1" data-testid="category-rows">
            <div className="grid grid-cols-[1fr_9rem_12rem_5rem] gap-4 px-1 pb-2 text-xs uppercase tracking-wide text-slate-400">
              <span>Name</span>
              <span>Kind</span>
              <span>Parent</span>
              <span className="text-right">Delete</span>
            </div>
            {ordered.map(({ node, depth }) => (
              <CategoryRow
                key={node.id}
                category={node}
                depth={depth}
                allCategories={cats}
                onRename={(name) => update.mutate({ id: node.id, patch: { name } })}
                onKind={(kind) => update.mutate({ id: node.id, patch: { kind } })}
                onReparent={(parentId) => update.mutate({ id: node.id, patch: { parentId } })}
                onDelete={() => {
                  if (confirm(`Delete "${node.name}"? Its transactions move to its parent (or Uncategorized).`))
                    remove.mutate(node.id);
                }}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function AddCategoryModal({
  categories,
  options,
  pending,
  onClose,
  onCreate,
}: {
  categories: CategoryDTO[];
  options: { node: CategoryDTO; depth: number }[];
  pending: boolean;
  onClose: () => void;
  onCreate: (input: CreateCategoryInput) => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [parentId, setParentId] = useState<number | null>(null);

  // Reuse the same pure check the backend enforces, so the warning the user sees
  // matches what will actually be blocked.
  const conflict = useMemo(
    () => (name.trim() ? findCategoryConflict(categories, { name, parentId }) : null),
    [categories, name, parentId],
  );
  const blocked = conflict?.type === 'duplicate';
  const canSubmit = name.trim().length > 0 && !blocked && !pending;

  const submit = () => {
    if (!canSubmit) return;
    onCreate({ name: name.trim(), kind, parentId });
  };

  const label = blocked ? 'Duplicate name' : conflict ? 'Add anyway' : 'Add category';

  return (
    <Modal title="Add category" onClose={onClose} testId="category-add-modal">
      <div className="space-y-3">
        <Field label="Name">
          <input
            className={inputClass}
            data-testid="category-add-name"
            autoFocus
            placeholder="e.g. Pet Care"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind">
            <select className={inputClass} data-testid="category-add-kind" value={kind} onChange={(e) => setKind(e.target.value as CategoryKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Parent">
            <ParentSelect testId="category-add-parent" options={options} value={parentId} onChange={setParentId} />
          </Field>
        </div>

        {conflict && (
          <p
            data-testid="category-add-conflict"
            className={`text-sm ${blocked ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}
          >
            {blocked ? conflict.reason : `${conflict.reason} You can still add it if that's intended.`}
          </p>
        )}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button testId="category-add-submit" onClick={submit} disabled={!canSubmit}>
            {label}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const KIND_BADGE: Record<CategoryKind, string> = {
  income: 'text-emerald-600',
  expense: 'text-slate-500',
  transfer: 'text-sky-600',
};

function CategoryRow({
  category,
  depth,
  allCategories,
  onRename,
  onKind,
  onReparent,
  onDelete,
}: {
  category: CategoryDTO;
  depth: number;
  allCategories: CategoryDTO[];
  onRename: (name: string) => void;
  onKind: (kind: CategoryKind) => void;
  onReparent: (parentId: number | null) => void;
  onDelete: () => void;
}) {
  // A category cannot become its own child/descendant; hide those from the picker.
  const parentOptions = useMemo(
    () => orderCategoryTree(allCategories.filter((c) => !wouldCreateCycle(allCategories, category.id, c.id))),
    [allCategories, category.id],
  );

  return (
    <div
      className="grid grid-cols-[1fr_9rem_12rem_5rem] items-center gap-4 border-t border-slate-100 py-1.5 first:border-t-0 dark:border-slate-800"
      data-testid={`category-row-${category.id}`}
    >
      <div className="flex items-center gap-2" style={{ paddingLeft: `${depth * 1.25}rem` }}>
        {depth > 0 && <span className="text-slate-300">↳</span>}
        <input
          className={`${inputClass} py-1 text-sm ${KIND_BADGE[category.kind]}`}
          data-testid={`category-name-${category.id}`}
          aria-label={`Rename category ${category.name}`}
          defaultValue={category.name}
          key={category.name}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== category.name) onRename(v);
            else e.target.value = category.name;
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </div>
      <select
        className={`${inputClass} py-1 text-sm`}
        data-testid={`category-kind-${category.id}`}
        aria-label="Category kind"
        value={category.kind}
        onChange={(e) => onKind(e.target.value as CategoryKind)}
      >
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
      <ParentSelect
        testId={`category-parent-${category.id}`}
        options={parentOptions}
        value={category.parentId}
        onChange={onReparent}
      />
      <div className="text-right">
        <button
          className="rounded px-2 py-1 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          data-testid={`category-delete-${category.id}`}
          onClick={onDelete}
          title="Delete category"
          aria-label={`Delete category ${category.name}`}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

function ParentSelect({
  options,
  value,
  onChange,
  testId,
}: {
  options: { node: CategoryDTO; depth: number }[];
  value: number | null;
  onChange: (parentId: number | null) => void;
  testId: string;
}) {
  return (
    <select
      className={`${inputClass} py-1 text-sm`}
      data-testid={testId}
      aria-label="Parent category"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">— none (top level) —</option>
      {options.map(({ node, depth }) => (
        <option key={node.id} value={node.id}>
          {' '.repeat(depth * 2) + node.name}
        </option>
      ))}
    </select>
  );
}
