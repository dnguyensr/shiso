import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Button, Card, Field, PageHeader, Empty, inputClass } from '../components/ui';
import { useAppStore } from '../store';
import type {
  BalanceAssertionDTO,
  ImportFileMatch,
  ImportPreview,
  PositionsImportPreview,
} from '../../../shared/api';

export default function ImportWizard() {
  const qc = useQueryClient();
  const setView = useAppStore((s) => s.setView);
  const lastAdapterByAccount = useAppStore((s) => s.lastAdapterByAccount);
  const rememberAdapter = useAppStore((s) => s.rememberAdapter);
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const adapters = useQuery({ queryKey: ['adapters'], queryFn: () => api.listAdapters() });
  const positionsAdapters = useQuery({
    queryKey: ['positionsAdapters'],
    queryFn: () => api.listPositionsAdapters(),
  });

  const [mode, setMode] = useState<'transactions' | 'positions'>('transactions');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [adapterOverride, setAdapterOverride] = useState<string>('');
  const [csvText, setCsvText] = useState('');
  const [filename, setFilename] = useState('');
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [positionsPreview, setPositionsPreview] = useState<PositionsImportPreview | null>(null);
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [committed, setCommitted] = useState<string | null>(null);
  const [balanceCheck, setBalanceCheck] = useState<BalanceAssertionDTO | null>(null);

  const account = accounts.data?.find((a) => a.id === accountId) ?? null;
  // Precedence: an explicit override for this session, then the adapter last used
  // for this account, then the account's configured adapter, then generic.
  const effectiveAdapter =
    mode === 'positions'
      ? adapterOverride || positionsAdapters.data?.[0]?.id || ''
      : adapterOverride ||
        (accountId != null ? lastAdapterByAccount[accountId] : '') ||
        account?.adapterId ||
        'generic';

  const batches = useQuery({
    queryKey: ['importBatches', accountId],
    queryFn: () => api.listImportBatches(accountId!),
    enabled: accountId != null && mode === 'transactions',
  });
  const snapshots = useQuery({
    queryKey: ['holdingSnapshots', accountId],
    queryFn: () => api.listHoldingSnapshots(accountId!),
    enabled: accountId != null && mode === 'positions',
  });

  const selectAccount = (id: number | null) => {
    setAccountId(id);
    setAdapterOverride(''); // let the remembered/account adapter take over
    setPreview(null);
    setPositionsPreview(null);
    setCommitted(null);
  };

  const doPreview = useMutation({
    mutationFn: () => api.previewImport({ accountId: accountId!, adapterId: effectiveAdapter, csvText, filename }),
    onSuccess: (p) => {
      setPreview(p);
      setCommitted(null);
    },
  });

  const doCommit = useMutation({
    mutationFn: () => api.commitImport({ accountId: accountId!, adapterId: effectiveAdapter, csvText, filename }),
    onSuccess: (r) => {
      if (accountId != null) rememberAdapter(accountId, effectiveAdapter);
      setCommitted(
        `Imported ${r.inserted} transaction(s) — ${r.duplicates} duplicate(s) skipped, ${r.review} flagged for review${
          r.errors ? `, ${r.errors} row(s) skipped due to errors` : ''
        }${r.warnings ? `, ${r.warnings} warning(s)` : ''}.`,
      );
      setBalanceCheck(r.balanceCheck ?? null);
      setPreview(null);
      qc.invalidateQueries();
    },
  });

  const positionsRequest = () => ({
    accountId: accountId!,
    adapterId: effectiveAdapter,
    csvText,
    filename,
    effectiveDate,
  });

  const doPositionsPreview = useMutation({
    mutationFn: () => api.previewPositionsImport(positionsRequest()),
    onSuccess: (result) => {
      setPositionsPreview(result);
      setCommitted(null);
    },
  });

  const doPositionsCommit = useMutation({
    mutationFn: () => api.commitPositionsImport(positionsRequest()),
    onSuccess: (result) => {
      setCommitted(
        result.duplicate
          ? `This file was already saved for this account — kept the existing snapshot instead of adding a duplicate.`
          : `Saved a ${result.inserted}-holding positions snapshot dated ${effectiveDate}.`,
      );
      setPositionsPreview(null);
      qc.invalidateQueries();
    },
  });

  const undo = useMutation({
    mutationFn: (batchId: number) => api.undoImport(batchId),
    onSuccess: () => qc.invalidateQueries(),
  });
  const undoSnapshot = useMutation({
    mutationFn: (snapshotId: number) => api.undoHoldingSnapshot(snapshotId),
    onSuccess: () => qc.invalidateQueries(),
  });

  function loadFile(file: File | undefined) {
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result ?? ''));
    reader.readAsText(file);
  }

  const ready = accountId != null && !!effectiveAdapter && csvText.trim().length > 0;
  const fileMatch = preview?.fileMatch ?? positionsPreview?.fileMatch ?? null;
  const availableAccounts =
    mode === 'positions' ? (accounts.data ?? []).filter((candidate) => candidate.type === 'investment') : accounts.data ?? [];

  return (
    <div className="p-6">
      <PageHeader title="Import CSV" subtitle="Export a CSV from your institution, then load it here." />

      <div className="mb-4 inline-flex rounded-lg border border-slate-200 p-1 dark:border-slate-700">
        {(['transactions', 'positions'] as const).map((value) => (
          <button
            key={value}
            type="button"
            data-testid={`import-mode-${value}`}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              mode === value
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
            onClick={() => {
              setMode(value);
              setAccountId(null);
              setAdapterOverride('');
              setPreview(null);
              setPositionsPreview(null);
              setCommitted(null);
            }}
          >
            {value === 'transactions' ? 'Transactions' : 'Positions snapshot'}
          </button>
        ))}
      </div>

      {(accounts.data?.length ?? 0) === 0 ? (
        <Empty title="Add an account first" hint="Go to Accounts to create one, then come back to import." />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-1">
            <Card title="1. Choose file & account">
              <div className="space-y-3">
                <Field label="Account">
                  <select
                    className={inputClass}
                    data-testid="import-account"
                    value={accountId ?? ''}
                    onChange={(e) => selectAccount(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">Select…</option>
                    {availableAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Adapter">
                  <select
                    className={inputClass}
                    data-testid="import-adapter"
                    value={effectiveAdapter}
                    onChange={(e) => setAdapterOverride(e.target.value)}
                  >
                    {(mode === 'positions' ? positionsAdapters.data ?? [] : adapters.data ?? []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  {mode === 'transactions' && <button
                    type="button"
                    className="mt-1 text-xs text-emerald-700 hover:underline dark:text-emerald-400"
                    onClick={() => setView('adapters')}
                  >
                    Format doesn't match? Edit adapters…
                  </button>}
                </Field>
                {mode === 'positions' && (
                  <Field label="Statement date">
                    <input
                      type="date"
                      className={inputClass}
                      value={effectiveDate}
                      onChange={(event) => setEffectiveDate(event.target.value)}
                    />
                  </Field>
                )}
                <div
                  data-testid="import-dropzone"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    loadFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`rounded-lg border border-dashed p-4 text-center text-sm transition ${
                    dragging
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <p className="mb-2 text-slate-500">Drag a CSV here, or</p>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    data-testid="import-file"
                    onChange={(e) => loadFile(e.target.files?.[0])}
                    className="text-sm"
                  />
                  {filename && (
                    <p className="mt-2 text-xs text-slate-500" data-testid="import-filename">
                      Loaded: {filename}
                    </p>
                  )}
                </div>
                <Button
                  onClick={() =>
                    mode === 'positions' ? doPositionsPreview.mutate() : doPreview.mutate()
                  }
                  disabled={!ready || doPreview.isPending || doPositionsPreview.isPending}
                  testId="import-preview"
                >
                  {doPreview.isPending || doPositionsPreview.isPending ? 'Parsing…' : 'Preview'}
                </Button>
              </div>
            </Card>

            {accountId != null && (batches.data?.length ?? 0) > 0 && (
              <Card title="Recent imports">
                <ul className="space-y-1" data-testid="import-batches">
                  {batches.data!.map((b) => (
                    <li
                      key={b.id}
                      className="flex items-center justify-between gap-2 border-t border-slate-100 py-1.5 text-sm first:border-t-0 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium" title={b.filename}>
                          {b.filename || '(unnamed)'}
                        </div>
                        <div className="text-xs text-slate-400">
                          {b.importedAt} · {b.rowCount} row{b.rowCount === 1 ? '' : 's'}
                        </div>
                      </div>
                      <button
                        className="shrink-0 text-xs text-rose-600 hover:underline"
                        data-testid={`import-undo-${b.id}`}
                        disabled={undo.isPending}
                        onClick={() => confirm(`Undo import of "${b.filename}"? This removes its ${b.rowCount} row(s).`) && undo.mutate(b.id)}
                      >
                        Undo
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {accountId != null && mode === 'positions' && (snapshots.data?.length ?? 0) > 0 && (
              <Card title="Saved snapshots">
                <ul className="space-y-1" data-testid="holding-snapshots">
                  {snapshots.data!.map((snapshot) => (
                    <li
                      key={snapshot.id}
                      className="flex items-center justify-between gap-2 border-t border-slate-100 py-1.5 text-sm first:border-t-0 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="font-medium">{snapshot.effectiveDate}</div>
                        <div className="truncate text-xs text-slate-400" title={snapshot.filename}>
                          {snapshot.filename || '(unnamed)'} · {snapshot.holdingCount} holdings ·{' '}
                          {snapshot.completeness === 'complete' ? 'complete value' : 'securities only'}
                        </div>
                      </div>
                      <button
                        className="shrink-0 text-xs text-rose-600 hover:underline"
                        disabled={undoSnapshot.isPending}
                        onClick={() =>
                          confirm(`Delete the ${snapshot.effectiveDate} positions snapshot?`) &&
                          undoSnapshot.mutate(snapshot.id)
                        }
                      >
                        Undo
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          <Card title="2. Preview & confirm" className="lg:col-span-2">
            {committed && (
              <div
                className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                data-testid="import-committed"
              >
                {committed}
              </div>
            )}
            {/* Free reconciliation: the file's own balance column against the
                ledger. Reported, never acted on — what to do about a gap is the
                user's call. */}
            {balanceCheck && (
              <div
                className={`mb-4 rounded-lg px-4 py-3 text-sm ${
                  balanceCheck.status === 'balanced'
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                    : 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100'
                }`}
                data-testid="import-balance-check"
              >
                {balanceCheck.status === 'balanced' ? (
                  <>
                    Balance check ✓ — your bank and Shiso both say{' '}
                    <strong>{formatCurrency(balanceCheck.assertedBalance)}</strong> on{' '}
                    {balanceCheck.asOfDate}.
                  </>
                ) : (
                  <>
                    Balance check — your file says{' '}
                    <strong>{formatCurrency(balanceCheck.assertedBalance)}</strong> on{' '}
                    {balanceCheck.asOfDate}, but Shiso computes{' '}
                    <strong>{formatCurrency(balanceCheck.computedBalance)}</strong>, a difference of{' '}
                    <strong>{formatCurrency(balanceCheck.delta)}</strong>. This usually means an
                    earlier statement has not been imported, or the account&rsquo;s starting balance
                    needs setting.
                  </>
                )}
              </div>
            )}
            {doPreview.isError && (
              <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {(doPreview.error as Error).message}
              </div>
            )}
            {doPositionsPreview.isError && (
              <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {(doPositionsPreview.error as Error).message}
              </div>
            )}
            {(doCommit.isError || doPositionsCommit.isError) && (
              <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {((doCommit.error ?? doPositionsCommit.error) as Error).message}
              </div>
            )}
            {!preview && !positionsPreview && !committed && (
              <Empty title="Nothing to preview" hint="Pick a file and click Preview." />
            )}
            {fileMatch && <FileMatchNotice match={fileMatch} mode={mode} />}
            {mode === 'transactions' && preview && (
              <div>
                <div className="mb-3 flex gap-4 text-sm">
                  <span className="text-emerald-600">{preview.counts.new} new</span>
                  <span className="text-slate-500">{preview.counts.duplicate} duplicate</span>
                  <span className="text-amber-600">{preview.counts.review} to review</span>
                  {preview.errors.length > 0 && <span className="text-rose-600">{preview.errors.length} error(s)</span>}
                  {preview.warnings.length > 0 && (
                    <span className="text-amber-600">{preview.warnings.length} warning(s)</span>
                  )}
                </div>

                {preview.errors.length > 0 && (
                  <div
                    className="mb-3 max-h-32 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50/60 p-2 text-xs dark:border-rose-900 dark:bg-rose-950/20"
                    data-testid="import-errors"
                  >
                    <p className="mb-1 font-medium text-rose-700 dark:text-rose-300">
                      These rows couldn't be parsed and will be skipped — you can still import the rest:
                    </p>
                    {preview.errors.slice(0, 30).map((e, i) => (
                      <div key={i} className="text-rose-700 dark:text-rose-300">
                        line {e.sourceLine}: {e.reason}
                      </div>
                    ))}
                  </div>
                )}

                {preview.warnings.length > 0 && (
                  <div className="mb-3 max-h-32 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/60 p-2 text-xs dark:border-amber-900 dark:bg-amber-950/20">
                    <p className="mb-1 font-medium text-amber-800 dark:text-amber-300">
                      These rows will import, but their investment behavior is not fully supported:
                    </p>
                    {preview.warnings.slice(0, 30).map((warning, index) => (
                      <div key={index} className="text-amber-700 dark:text-amber-300">
                        line {warning.sourceLine}: {warning.reason}
                      </div>
                    ))}
                  </div>
                )}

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
                  <Button
                    onClick={() => doCommit.mutate()}
                    disabled={doCommit.isPending || preview.counts.new + preview.counts.review === 0}
                    testId="import-commit"
                  >
                    {doCommit.isPending ? 'Importing…' : `Import ${preview.counts.new + preview.counts.review} transaction(s)`}
                  </Button>
                </div>
              </div>
            )}
            {mode === 'positions' && positionsPreview && (
              <div>
                <div className="mb-3 flex flex-wrap gap-4 text-sm">
                  <span className="text-emerald-600">{positionsPreview.holdings.length} holdings</span>
                  <span className="text-slate-500">{positionsPreview.skipped} summary/footer rows</span>
                  <span className={positionsPreview.errors.length ? 'text-rose-600' : 'text-slate-500'}>
                    {positionsPreview.errors.length} errors
                  </span>
                  <span
                    className={positionsPreview.completeness === 'complete' ? 'text-emerald-600' : 'text-amber-600'}
                  >
                    {positionsPreview.completeness === 'complete' ? 'Complete account value' : 'Securities only'}
                  </span>
                </div>
                {positionsPreview.completeness === 'securities_only' && (
                  <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                    No explicit cash balance or account total was found. Shiso will use these quantities for holdings,
                    but will not treat their sum as the full account value.
                  </p>
                )}
                {positionsPreview.errors.length > 0 && (
                  <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50/60 p-2 text-xs text-rose-700">
                    {positionsPreview.errors.map((error, index) => (
                      <div key={index}>
                        line {error.sourceLine}: {error.reason}
                      </div>
                    ))}
                  </div>
                )}
                <div className="mb-3 flex gap-4 text-sm text-slate-500">
                  {positionsPreview.cashValue != null && <span>Cash {formatCurrency(positionsPreview.cashValue)}</span>}
                  {positionsPreview.accountTotal != null && (
                    <span>Account total {formatCurrency(positionsPreview.accountTotal)}</span>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-400 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2">Symbol</th>
                        <th>Name</th>
                        <th className="text-right">Shares</th>
                        <th className="px-3 text-right">Market value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {positionsPreview.holdings.map((holding) => (
                        <tr key={holding.symbol} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-3 py-1.5 font-medium">{holding.symbol}</td>
                          <td className="max-w-xs truncate text-slate-500">{holding.name || '—'}</td>
                          <td className="text-right tabular-nums">
                            {(holding.quantity / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 6 })}
                          </td>
                          <td className="px-3 text-right tabular-nums">
                            {holding.marketValue != null ? formatCurrency(holding.marketValue) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex justify-end">
                  <Button
                    onClick={() => doPositionsCommit.mutate()}
                    disabled={
                      doPositionsCommit.isPending ||
                      positionsPreview.errors.length > 0 ||
                      positionsPreview.holdings.length === 0
                    }
                    testId="import-commit"
                  >
                    {doPositionsCommit.isPending
                      ? 'Saving…'
                      : `Save ${positionsPreview.holdings.length}-holding snapshot`}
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

/**
 * Names a file the user has already imported, matched on contents rather than
 * filename. The cross-account case is the loud one: per-account dedup can't see
 * it, so every row looks new and committing would double-count.
 */
function FileMatchNotice({
  match,
  mode,
}: {
  match: ImportFileMatch;
  mode: 'transactions' | 'positions';
}) {
  const when = match.importedAt.slice(0, 10);
  const asName = match.filename ? ` as “${match.filename}”` : '';
  return (
    <div
      data-testid="import-file-match"
      className={`mb-4 rounded-lg px-4 py-3 text-sm ${
        match.sameAccount
          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
          : 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-200'
      }`}
    >
      {match.sameAccount ? (
        <>
          You already imported this exact file into this account on {when}
          {asName}.{' '}
          {mode === 'positions'
            ? 'Saving again will reuse that snapshot rather than creating a second one.'
            : 'Its rows are already here, so they show below as duplicates.'}
        </>
      ) : (
        <>
          <strong>This file was imported into a different account.</strong> It went to{' '}
          {match.accountName} on {when}
          {asName}. Duplicate detection is per-account, so importing it here would double-count —
          check the account selection before continuing.
        </>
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
