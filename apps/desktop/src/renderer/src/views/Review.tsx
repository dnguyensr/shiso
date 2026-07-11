import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, Button, queryState } from '../components/ui';
import type { ReviewItemDTO, TransactionDTO } from '../../../shared/api';

export default function Review() {
  const qc = useQueryClient();
  const queue = useQuery({ queryKey: ['reviewQueue'], queryFn: () => api.listReviewQueue() });
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.listCategories() });

  const catName = useMemo(() => {
    const m = new Map((categories.data ?? []).map((c) => [c.id, c.name]));
    return (id: number | null) => (id == null ? 'Uncategorized' : m.get(id) ?? 'Unknown');
  }, [categories.data]);

  // Any resolution changes both the queue and the nav badge / transaction lists.
  const invalidate = () => qc.invalidateQueries();

  const resolve = useMutation({
    mutationFn: ({ id, keep }: { id: number; keep: boolean }) => api.resolveReview(id, keep),
    onSuccess: invalidate,
  });
  const merge = useMutation({
    mutationFn: ({ reviewId, targetId }: { reviewId: number; targetId: number }) => api.mergeReview(reviewId, targetId),
    onSuccess: invalidate,
  });

  const items = queue.data ?? [];

  return (
    <div className="p-6">
      <PageHeader title="Review" subtitle="Resolve near-duplicate transactions flagged during import" />

      {queryState(queue) ??
        (items.length === 0 ? (
        <Empty title="Nothing to review" hint="Imports flag same-date, same-amount rows that look like possible duplicates." />
      ) : (
        <div className="space-y-4" data-testid="review-items">
          {items.map((item) => (
            <ReviewCard
              key={item.transaction.id}
              item={item}
              catName={catName}
              busy={resolve.isPending || merge.isPending}
              onKeep={() => resolve.mutate({ id: item.transaction.id, keep: true })}
              onDiscard={() => resolve.mutate({ id: item.transaction.id, keep: false })}
              onMerge={(targetId) => merge.mutate({ reviewId: item.transaction.id, targetId })}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function ReviewCard({
  item,
  catName,
  busy,
  onKeep,
  onDiscard,
  onMerge,
}: {
  item: ReviewItemDTO;
  catName: (id: number | null) => string;
  busy: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onMerge: (targetId: number) => void;
}) {
  const { transaction: flagged, matches } = item;
  const [targetId, setTargetId] = useState<number | null>(matches[0]?.id ?? null);
  const canMerge = matches.length > 0 && targetId != null;

  return (
    <Card>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-600">Flagged (new)</div>
          <TxnCard txn={flagged} catName={catName} highlight />
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Resembles {matches.length === 1 ? 'existing' : `${matches.length} existing`}
          </div>
          {matches.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 p-3 text-sm text-slate-400 dark:border-slate-700">
              No existing match found — keep it or discard it.
            </p>
          ) : (
            <div className="space-y-2">
              {matches.map((m) => (
                <label key={m.id} className="flex items-start gap-2">
                  {matches.length > 1 && (
                    <input
                      type="radio"
                      className="mt-3"
                      name={`merge-target-${flagged.id}`}
                      checked={targetId === m.id}
                      onChange={() => setTargetId(m.id)}
                    />
                  )}
                  <div className="flex-1">
                    <TxnCard txn={m} catName={catName} />
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Button variant="ghost" onClick={onKeep} disabled={busy} testId={`review-keep-${flagged.id}`}>
          Keep both
        </Button>
        <Button variant="danger" onClick={onDiscard} disabled={busy} testId={`review-discard-${flagged.id}`}>
          Discard duplicate
        </Button>
        <Button
          onClick={() => targetId != null && onMerge(targetId)}
          disabled={busy || !canMerge}
          testId={`review-merge-${flagged.id}`}
        >
          Merge into existing
        </Button>
        <span className="text-xs text-slate-400">
          Keep = distinct transaction · Discard = delete the new row · Merge = enrich the existing row, drop the new one
        </span>
      </div>
    </Card>
  );
}

function TxnCard({
  txn,
  catName,
  highlight,
}: {
  txn: TransactionDTO;
  catName: (id: number | null) => string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border p-3 ${
        highlight ? 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20' : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-sm font-medium" title={txn.description}>
          {txn.description}
        </span>
        <span className={`shrink-0 text-sm font-semibold ${txn.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
          {formatCurrency(txn.amount)}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
        <span>{txn.postedDate}</span>
        <span>{catName(txn.categoryId)}</span>
        {txn.isTransfer && <span className="text-sky-600">transfer</span>}
      </div>
    </div>
  );
}
