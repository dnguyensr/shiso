import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  sampleCsv,
  inferAdapter,
  parseCsv,
  type AdapterConfig,
  type CsvSample,
} from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Card, PageHeader, Empty, Button, Field, inputClass } from '../components/ui';
import type { AdapterDTO } from '../../../shared/api';

const DATE_FORMAT_SUGGESTIONS = ['MM/DD/YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY', 'MM-DD-YYYY', 'MMM DD, YYYY'];

const BLANK_CONFIG: AdapterConfig = {
  columns: { date: '', description: '' },
  amount: { kind: 'signed', column: '', negativeIsDebit: true, invert: false },
  dateFormat: 'MM/DD/YYYY',
  decimalSeparator: '.',
  thousandsSeparator: ',',
  minorUnitsPerMajor: 100,
  skipLines: 0,
  hasHeader: true,
  delimiter: '',
};

interface Draft {
  id: string;
  name: string;
  config: AdapterConfig;
  isNew: boolean;
}

const slug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'my-adapter';

export default function AdapterEditor() {
  const qc = useQueryClient();
  const adapters = useQuery({ queryKey: ['adapters'], queryFn: () => api.listAdapters() });

  const [draft, setDraft] = useState<Draft | null>(null);
  const [sampleText, setSampleText] = useState('');
  const [filename, setFilename] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['adapters'] });
  const save = useMutation({
    mutationFn: (a: AdapterDTO) => api.saveAdapter(a),
    onSuccess: (a) => {
      setError(null);
      setSaved(`Saved “${a.name}”.`);
      setDraft((d) => (d ? { ...d, isNew: false } : d));
      return invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteAdapter(id),
    onSuccess: () => {
      setDraft(null);
      return invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  const sample: CsvSample | null = useMemo(
    () => (sampleText.trim() ? sampleCsv(sampleText) : null),
    [sampleText],
  );

  // The live preview runs the exact same parseCsv the importer uses, so what the
  // user sees here is what an import will produce.
  const preview = useMemo(() => {
    if (!draft || !sampleText.trim()) return null;
    try {
      return parseCsv(sampleText, draft.config);
    } catch {
      return null;
    }
  }, [draft, sampleText]);

  const columnOptions = useMemo(() => {
    if (!sample) return [] as { value: string; label: string }[];
    if (draft?.config.hasHeader ?? true)
      return sample.headers.map((h, i) => ({ value: h, label: h || `(column ${i})` }));
    const width = Math.max(sample.headers.length, ...sample.rows.map((r) => r.length), 0);
    return Array.from({ length: width }, (_, i) => ({ value: String(i), label: `Column ${i}` }));
  }, [sample, draft?.config.hasHeader]);

  function newAdapter() {
    setDraft({ id: '', name: '', config: structuredClone(BLANK_CONFIG), isNew: true });
    setWarnings([]);
    setSaved(null);
    setError(null);
  }
  function editAdapter(a: AdapterDTO) {
    setDraft({ id: a.id, name: a.name, config: a.config as AdapterConfig, isNew: false });
    setWarnings([]);
    setSaved(null);
    setError(null);
  }
  function cloneAdapter(a: AdapterDTO) {
    setDraft({
      id: `${a.id}-copy`,
      name: `${a.name} (copy)`,
      config: structuredClone(a.config as AdapterConfig),
      isNew: true,
    });
    setWarnings([]);
    setSaved(null);
    setError(null);
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => setSampleText(String(reader.result ?? ''));
    reader.readAsText(file);
  }

  function autoDetect() {
    if (!sample || !draft) return;
    const { config, warnings } = inferAdapter(sample.headers, sample.rows);
    setDraft({ ...draft, config: { ...config, skipLines: sample.skipLines } });
    setWarnings(warnings);
    setSaved(null);
  }

  const patchConfig = (patch: Partial<AdapterConfig>) =>
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  const patchColumns = (patch: Partial<AdapterConfig['columns']>) =>
    setDraft((d) => (d ? { ...d, config: { ...d.config, columns: { ...d.config.columns, ...patch } } } : d));
  const setAmount = (amount: AdapterConfig['amount']) => patchConfig({ amount });

  const canSave = !!draft && draft.name.trim().length > 0 && (draft.isNew ? draft.id.trim().length > 0 : true);

  function doSave() {
    if (!draft) return;
    const id = draft.isNew ? slug(draft.id || draft.name) : draft.id;
    save.mutate({ id, name: draft.name.trim(), builtin: false, config: draft.config });
  }

  return (
    <div className="p-6">
      <PageHeader title="Adapters" subtitle="Map your institution's CSV columns; preview uses the real importer" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[18rem_1fr]">
        <AdapterList
          adapters={adapters.data ?? []}
          activeId={draft?.id ?? null}
          onNew={newAdapter}
          onEdit={editAdapter}
          onClone={cloneAdapter}
          onDelete={(id) => confirm('Delete this adapter?') && remove.mutate(id)}
        />

        {!draft ? (
          <Card>
            <Empty title="No adapter selected" hint="Pick one to edit or clone, or create a new adapter." />
          </Card>
        ) : (
          <div className="space-y-4">
            {error && (
              <div
                className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                data-testid="adapter-error"
              >
                {error}
              </div>
            )}
            {saved && !error && (
              <div className="rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                {saved}
              </div>
            )}

            <Card title="Identity">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name">
                  <input
                    className={inputClass}
                    data-testid="adapter-name"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </Field>
                <Field label="Id">
                  <input
                    className={`${inputClass} ${draft.isNew ? '' : 'opacity-60'}`}
                    data-testid="adapter-id"
                    value={draft.id}
                    disabled={!draft.isNew}
                    placeholder={slug(draft.name)}
                    onChange={(e) => setDraft({ ...draft, id: e.target.value })}
                  />
                </Field>
              </div>
            </Card>

            <Card title="Sample CSV">
              <div className="flex flex-wrap items-center gap-3">
                <input type="file" accept=".csv,text/csv" onChange={onFile} className="text-sm" data-testid="adapter-file" />
                {filename && <span className="text-xs text-slate-500">Loaded: {filename}</span>}
                <Button variant="ghost" onClick={autoDetect} disabled={!sample} testId="adapter-autodetect">
                  Auto-detect mapping
                </Button>
              </div>
              {warnings.length > 0 && (
                <p className="mt-2 text-xs text-amber-600" data-testid="adapter-warnings">
                  Low confidence — please confirm: {warnings.join(', ')}.
                </p>
              )}
              {sample && (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 text-xs dark:border-slate-800">
                  <table className="w-full">
                    <thead className="bg-slate-50 text-left text-slate-400 dark:bg-slate-800">
                      <tr>
                        {sample.headers.map((h, i) => (
                          <th key={i} className="px-2 py-1 font-medium">
                            {h || `col ${i}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sample.rows.slice(0, 4).map((r, ri) => (
                        <tr key={ri} className="border-t border-slate-100 dark:border-slate-800">
                          {r.map((c, ci) => (
                            <td key={ci} className="max-w-[12rem] truncate px-2 py-1">
                              {c}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card title="Column mapping">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <Field label="Date column">
                  <ColumnSelect
                    testId="map-date"
                    value={draft.config.columns.date}
                    onChange={(v) => patchColumns({ date: v })}
                    options={columnOptions}
                  />
                </Field>
                <Field label="Description column">
                  <ColumnSelect
                    testId="map-description"
                    value={draft.config.columns.description}
                    onChange={(v) => patchColumns({ description: v })}
                    options={columnOptions}
                  />
                </Field>
                <Field label="Memo (optional)">
                  <ColumnSelect
                    testId="map-memo"
                    value={draft.config.columns.memo ?? ''}
                    onChange={(v) => patchColumns({ memo: v || undefined })}
                    options={columnOptions}
                    allowEmpty
                  />
                </Field>
                <Field label="Balance (optional)">
                  <ColumnSelect
                    value={draft.config.columns.balance ?? ''}
                    onChange={(v) => patchColumns({ balance: v || undefined })}
                    options={columnOptions}
                    allowEmpty
                  />
                </Field>
                <Field label="External id (optional)">
                  <ColumnSelect
                    value={draft.config.columns.externalId ?? ''}
                    onChange={(v) => patchColumns({ externalId: v || undefined })}
                    options={columnOptions}
                    allowEmpty
                  />
                </Field>
                <Field label="Category hint (optional)">
                  <ColumnSelect
                    value={draft.config.columns.categoryHint ?? ''}
                    onChange={(v) => patchColumns({ categoryHint: v || undefined })}
                    options={columnOptions}
                    allowEmpty
                  />
                </Field>
              </div>

              <AmountEditor amount={draft.config.amount} options={columnOptions} onChange={setAmount} />
            </Card>

            <Card title="Format">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Field label="Date format">
                  <input
                    className={inputClass}
                    data-testid="map-date-format"
                    list="date-formats"
                    value={draft.config.dateFormat}
                    onChange={(e) => patchConfig({ dateFormat: e.target.value })}
                  />
                  <datalist id="date-formats">
                    {DATE_FORMAT_SUGGESTIONS.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Decimal sep.">
                  <input
                    className={inputClass}
                    maxLength={1}
                    value={draft.config.decimalSeparator}
                    onChange={(e) => patchConfig({ decimalSeparator: e.target.value || '.' })}
                  />
                </Field>
                <Field label="Thousands sep.">
                  <input
                    className={inputClass}
                    value={draft.config.thousandsSeparator}
                    onChange={(e) => patchConfig({ thousandsSeparator: e.target.value })}
                  />
                </Field>
                <Field label="Minor units / major">
                  <input
                    className={inputClass}
                    type="number"
                    value={draft.config.minorUnitsPerMajor}
                    onChange={(e) => patchConfig({ minorUnitsPerMajor: Number(e.target.value) || 0 })}
                  />
                </Field>
                <Field label="Skip lines">
                  <input
                    className={inputClass}
                    type="number"
                    value={draft.config.skipLines}
                    onChange={(e) => patchConfig({ skipLines: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
                <Field label="Header marker (optional)">
                  <input
                    className={inputClass}
                    value={draft.config.headerContains ?? ''}
                    onChange={(e) => patchConfig({ headerContains: e.target.value || undefined })}
                  />
                </Field>
                <Field label="Delimiter (blank = auto)">
                  <input
                    className={inputClass}
                    value={draft.config.delimiter}
                    onChange={(e) => patchConfig({ delimiter: e.target.value })}
                  />
                </Field>
                <label className="flex items-end gap-2 pb-2 text-sm text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    data-testid="map-has-header"
                    checked={draft.config.hasHeader}
                    onChange={(e) => patchConfig({ hasHeader: e.target.checked })}
                  />
                  Has header row
                </label>
              </div>
            </Card>

            <Card title="Live preview">
              {!preview ? (
                <Empty title="Load a sample CSV" hint="The preview parses it with this exact configuration." />
              ) : (
                <PreviewTable preview={preview} />
              )}
            </Card>

            <div className="flex items-center gap-3">
              <Button onClick={doSave} disabled={!canSave || save.isPending} testId="adapter-save">
                {draft.isNew ? 'Save new adapter' : 'Save changes'}
              </Button>
              <Button variant="ghost" onClick={() => setDraft(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AdapterList({
  adapters,
  activeId,
  onNew,
  onEdit,
  onClone,
  onDelete,
}: {
  adapters: AdapterDTO[];
  activeId: string | null;
  onNew: () => void;
  onEdit: (a: AdapterDTO) => void;
  onClone: (a: AdapterDTO) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <Card className="h-max">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Adapters</h2>
        <Button onClick={onNew} testId="adapter-new">
          New
        </Button>
      </div>
      <ul className="space-y-1" data-testid="adapter-list">
        {adapters.map((a) => (
          <li
            key={a.id}
            className={`rounded-lg border px-3 py-2 text-sm ${
              activeId === a.id
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium" title={a.name}>
                {a.name}
              </span>
              {a.builtin && <span className="rounded bg-slate-200 px-1.5 text-xs text-slate-500 dark:bg-slate-700">built-in</span>}
            </div>
            <div className="mt-1 flex gap-3 text-xs">
              {a.builtin ? (
                <button className="text-emerald-700 hover:underline" onClick={() => onClone(a)}>
                  Clone
                </button>
              ) : (
                <>
                  <button className="text-emerald-700 hover:underline" data-testid={`adapter-edit-${a.id}`} onClick={() => onEdit(a)}>
                    Edit
                  </button>
                  <button className="text-slate-500 hover:underline" onClick={() => onClone(a)}>
                    Clone
                  </button>
                  <button className="text-rose-600 hover:underline" onClick={() => onDelete(a.id)}>
                    Delete
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AmountEditor({
  amount,
  options,
  onChange,
}: {
  amount: AdapterConfig['amount'];
  options: { value: string; label: string }[];
  onChange: (a: AdapterConfig['amount']) => void;
}) {
  return (
    <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
      <div className="mb-2 flex items-center gap-3 text-sm">
        <span className="font-medium text-slate-600 dark:text-slate-300">Amount</span>
        <select
          className={`${inputClass} w-48`}
          data-testid="map-amount-kind"
          value={amount.kind}
          onChange={(e) =>
            onChange(
              e.target.value === 'debitCredit'
                ? { kind: 'debitCredit', debitColumn: '', creditColumn: '', debitIsNegative: true }
                : { kind: 'signed', column: '', negativeIsDebit: true, invert: false },
            )
          }
        >
          <option value="signed">Single signed column</option>
          <option value="debitCredit">Separate debit / credit</option>
        </select>
      </div>
      {amount.kind === 'signed' ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Field label="Amount column">
            <ColumnSelect
              testId="map-amount-column"
              value={amount.column}
              onChange={(v) => onChange({ ...amount, column: v })}
              options={options}
            />
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={amount.invert} onChange={(e) => onChange({ ...amount, invert: e.target.checked })} />
            Invert sign (spending is positive)
          </label>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Field label="Debit column">
            <ColumnSelect value={amount.debitColumn} onChange={(v) => onChange({ ...amount, debitColumn: v })} options={options} />
          </Field>
          <Field label="Credit column">
            <ColumnSelect value={amount.creditColumn} onChange={(v) => onChange({ ...amount, creditColumn: v })} options={options} />
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={amount.debitIsNegative}
              onChange={(e) => onChange({ ...amount, debitIsNegative: e.target.checked })}
            />
            Debits are negative
          </label>
        </div>
      )}
    </div>
  );
}

function ColumnSelect({
  value,
  onChange,
  options,
  allowEmpty,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  allowEmpty?: boolean;
  testId?: string;
}) {
  if (options.length === 0) {
    return (
      <input
        className={inputClass}
        data-testid={testId}
        value={value}
        placeholder="column name or index"
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  // If the current value isn't among the sample's columns, keep it selectable so
  // an inherited/manual mapping isn't silently dropped.
  const known = options.some((o) => o.value === value);
  return (
    <select className={inputClass} data-testid={testId} value={value} onChange={(e) => onChange(e.target.value)}>
      {allowEmpty && <option value="">— none —</option>}
      {!allowEmpty && !known && <option value="">— select —</option>}
      {!known && value && <option value={value}>{value} (not in sample)</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function PreviewTable({ preview }: { preview: ReturnType<typeof parseCsv> }) {
  const { transactions, errors } = preview;
  return (
    <div className="space-y-3" data-testid="adapter-preview">
      <div className="flex gap-4 text-sm">
        <span className="text-emerald-600">{transactions.length} parsed</span>
        {errors.length > 0 && <span className="text-rose-600">{errors.length} error(s)</span>}
      </div>
      {transactions.length > 0 && (
        <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-400 dark:bg-slate-800">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th>Description</th>
                <th className="px-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {transactions.slice(0, 50).map((t, i) => (
                <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="px-3 py-1.5 whitespace-nowrap">{t.postedDate}</td>
                  <td className="max-w-xs truncate" title={t.description}>
                    {t.description}
                  </td>
                  <td className={`px-3 text-right ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {formatCurrency(t.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {errors.length > 0 && (
        <div className="max-h-40 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50/50 p-2 text-xs dark:border-rose-900 dark:bg-rose-950/20">
          {errors.slice(0, 20).map((e, i) => (
            <div key={i} className="text-rose-700 dark:text-rose-300">
              line {e.sourceLine}: {e.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
