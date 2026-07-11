import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Button, Card, Empty, PageHeader, inputClass, queryState } from '../components/ui';
import type { TagWithCount } from '../../../shared/api';

export default function Tags() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const tags = useQuery({ queryKey: ['tags'], queryFn: () => api.listTags() });

  const onError = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  // Tag changes affect transaction chips + filters, so refresh broadly.
  const invalidate = () => {
    setError(null);
    return qc.invalidateQueries();
  };

  const create = useMutation({ mutationFn: (name: string) => api.createTag(name), onSuccess: invalidate, onError });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => api.renameTag(id, name),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({ mutationFn: (id: number) => api.deleteTag(id), onSuccess: invalidate, onError });

  const addTag = () => {
    const n = newName.trim();
    if (!n) return;
    create.mutate(n, { onSuccess: () => setNewName('') });
  };

  const rows = tags.data ?? [];

  return (
    <div className="p-6">
      <PageHeader title="Tags" subtitle="Free-form labels you can attach to any transaction" />

      {error && (
        <div
          className="mb-4 flex items-center justify-between rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          data-testid="tag-error"
        >
          <span>{error}</span>
          <button className="text-rose-500 underline" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <div className="mb-4 flex max-w-md gap-2">
        <input
          className={inputClass}
          data-testid="tag-new-name"
          placeholder="New tag name…"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addTag()}
        />
        <Button testId="tag-add" onClick={addTag} disabled={!newName.trim() || create.isPending}>
          Add tag
        </Button>
      </div>

      <Card>
        {queryState(tags) ??
          (rows.length === 0 ? (
            <Empty title="No tags yet" hint="Add one above, then attach it to transactions." />
          ) : (
            <div className="space-y-1" data-testid="tag-rows">
              <div className="grid grid-cols-[1fr_6rem_4rem] gap-4 px-1 pb-2 text-xs uppercase tracking-wide text-slate-400">
                <span>Name</span>
                <span className="text-right">Uses</span>
                <span className="text-right">Delete</span>
              </div>
              {rows.map((tag) => (
                <TagRow
                  key={tag.id}
                  tag={tag}
                  onRename={(name) => rename.mutate({ id: tag.id, name })}
                  onDelete={() => {
                    if (confirm(`Delete tag "${tag.name}"? It will be removed from ${tag.count} transaction(s).`))
                      remove.mutate(tag.id);
                  }}
                />
              ))}
            </div>
          ))}
      </Card>
    </div>
  );
}

function TagRow({
  tag,
  onRename,
  onDelete,
}: {
  tag: TagWithCount;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="grid grid-cols-[1fr_6rem_4rem] items-center gap-4 border-t border-slate-100 py-1.5 first:border-t-0 dark:border-slate-800"
      data-testid={`tag-row-${tag.id}`}
    >
      <input
        className={`${inputClass} py-1 text-sm`}
        data-testid={`tag-name-${tag.id}`}
        aria-label={`Rename tag ${tag.name}`}
        defaultValue={tag.name}
        key={tag.name}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== tag.name) onRename(v);
          else e.target.value = tag.name;
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <span className="text-right text-sm text-slate-500" data-testid={`tag-count-${tag.id}`}>
        {tag.count}
      </span>
      <div className="text-right">
        <button
          className="rounded px-2 py-1 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          data-testid={`tag-delete-${tag.id}`}
          onClick={onDelete}
          title="Delete tag"
          aria-label={`Delete tag ${tag.name}`}
        >
          ✕
        </button>
      </div>
    </div>
  );
}
