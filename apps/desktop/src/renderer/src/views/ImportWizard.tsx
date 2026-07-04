import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Button, Card, Field, PageHeader, Empty, inputClass } from '../components/ui';
import type { ImportPreview } from '../../../shared/api';

export default function ImportWizard() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const adapters = useQuery({ queryKey: ['adapters'], queryFn: () => api.listAdapters() });

  const [accountId, setAccountId] = useState<number | null>(null);
  const [adapterId, setAdapterId] = useState<string>('');
  const [csvText, setCsvText] = useState('');
  const [filename, setFilename] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [committed, setCommitted] = useState<string | null>(null);

  const account = accounts.data?.find((a) => a.id === accountId) ?? null;
  const effectiveAdapter = adapterId || account?.adapterId || 'generic';

  const doPreview = useMutation({
    mutationFn: () =>
      api.previewImport({ accountId: accountId!, adapterId: effectiveAdapter, csvText, filename }),
    onSuccess: (p) => {
      setPreview(p);
      setCommitted(null);
    },
  });

  const doCommit = useMutation({
    mutationFn: () =>
      api.commitImport({ accountId: accountId!, adapterId: effectiveAdapter, csvText, filename }),
    onSuccess: (r) => {
      setCommitted(
        `Imported ${r.inserted} transaction(s) — ${r.duplicates} duplicate(s) skipped, ${r.review} flagged for review.`,
      );
      setPreview(null);
      qc.invalidateQueries();
    },
  });

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result ?? ''));
    reader.readAsText(file);
  }

  const ready = accountId != null && csvText.trim().length > 0;

  return (
    <div className="p-6">
      <PageHeader title="Import CSV" subtitle="Export a CSV from your institution, then load it here." />

      {(accounts.data?.length ?? 0) === 0 ? (
        <Empty title="Add an account first" hint="Go to Accounts to create one, then come back to import." />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card title="1. Choose file & account" className="lg:col-span-1">
            <div className="space-y-3">
              <Field label="Account">
                <select
                  className={inputClass}
                  value={accountId ?? ''}
                  onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Select…</option>
                  {accounts.data!.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Adapter (override)">
                <select className={inputClass} value={effectiveAdapter} onChange={(e) => setAdapterId(e.target.value)}>
                  {(adapters.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="CSV file">
                <input type="file" accept=".csv,text/csv" onChange={onFile} className="text-sm" />
              </Field>
              {filename && <p className="text-xs text-slate-500">Loaded: {filename}</p>}
              <Button onClick={() => doPreview.mutate()} disabled={!ready || doPreview.isPending}>
                {doPreview.isPending ? 'Parsing…' : 'Preview'}
              </Button>
            </div>
          </Card>

          <Card title="2. Preview & confirm" className="lg:col-span-2">
            {committed && (
              <div className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                {committed}
              </div>
            )}
            {doPreview.isError && (
              <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {(doPreview.error as Error).message}
              </div>
            )}
            {!preview && !committed && <Empty title="Nothing to preview" hint="Pick a file and click Preview." />}
            {preview && (
              <div>
                <div className="mb-3 flex gap-4 text-sm">
                  <span className="text-emerald-600">{preview.counts.new} new</span>
                  <span className="text-slate-500">{preview.counts.duplicate} duplicate</span>
                  <span className="text-amber-600">{preview.counts.review} to review</span>
                  {preview.errors.length > 0 && (
                    <span className="text-rose-600">{preview.errors.length} error(s)</span>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-400 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th>Description</th>
                        <th className="text-right">Amount</th>
                        <th className="px-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.slice(0, 200).map((r, i) => (
                        <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-3 py-1.5 whitespace-nowrap">{r.postedDate}</td>
                          <td className="max-w-xs truncate">{r.description}</td>
                          <td className={`text-right ${r.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {formatCurrency(r.amount)}
                          </td>
                          <td className="px-3 text-right">
                            <StatusBadge status={r.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex justify-end">
                  <Button onClick={() => doCommit.mutate()} disabled={doCommit.isPending || preview.counts.new + preview.counts.review === 0}>
                    {doCommit.isPending ? 'Importing…' : `Import ${preview.counts.new + preview.counts.review} transaction(s)`}
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: 'new' | 'duplicate' | 'review' }) {
  const map = {
    new: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-200',
    duplicate: 'bg-slate-100 text-slate-500 dark:bg-slate-800',
    review: 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-200',
  };
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${map[status]}`}>{status}</span>;
}
