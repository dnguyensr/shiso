import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor } from '@shiso/core';
import { api, formatCurrency } from '../api';
import { Button, Card, Empty, Field, PageHeader, inputClass, queryState } from '../components/ui';
import type { AccountDTO, RewardProductDTO } from '../../../shared/api';

const isoToday = () => new Date().toISOString().slice(0, 10);
const isoYearAgo = () =>
  new Date(Date.parse(`${isoToday()}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);

function AccountProductRow({
  account,
  products,
}: {
  account: AccountDTO;
  products: RewardProductDTO[];
}) {
  const qc = useQueryClient();
  const link = useQuery({
    queryKey: ['accountProductLink', account.id],
    queryFn: () => api.getAccountProductLink(account.id),
  });
  const [productId, setProductId] = useState('');
  useEffect(() => setProductId(link.data?.productId ?? ''), [link.data?.productId]);
  const save = useMutation({
    mutationFn: () => api.setAccountProductLink(account.id, { productId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accountProductLink', account.id] }),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteAccountProductLink(account.id),
    onSuccess: () => {
      setProductId('');
      qc.invalidateQueries({ queryKey: ['accountProductLink', account.id] });
    },
  });
  return (
    <tr className="border-t border-slate-100 dark:border-slate-800">
      <td className="py-3 font-medium">{account.name}</td>
      <td className="text-slate-500">{account.institution || '—'}</td>
      <td>
        <select
          className={inputClass}
          value={productId}
          onChange={(event) => setProductId(event.target.value)}
          aria-label={`Reward product for ${account.name}`}
        >
          <option value="">Not mapped</option>
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.issuer} · {product.versions[0]?.displayName ?? product.slug}
            </option>
          ))}
        </select>
      </td>
      <td className="whitespace-nowrap text-right">
        <Button disabled={!productId || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        {link.data && (
          <button
            className="ml-3 text-xs text-rose-600 hover:underline dark:text-rose-400"
            onClick={() => remove.mutate()}
          >
            clear
          </button>
        )}
      </td>
    </tr>
  );
}

export default function Rewards() {
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const products = useQuery({
    queryKey: ['rewardProducts'],
    queryFn: () => api.listRewardProducts(),
  });
  const runs = useQuery({
    queryKey: ['rewardOptimizerRuns'],
    queryFn: () => api.listRewardOptimizerRuns(),
  });
  const cardAccounts = useMemo(
    () => (accounts.data ?? []).filter((account) => account.type === 'credit_card'),
    [accounts.data],
  );
  const [observationFrom, setObservationFrom] = useState(isoYearAgo);
  const [observationTo, setObservationTo] = useState(isoToday);
  const [projectionFrom, setProjectionFrom] = useState(isoToday);
  const [projectionTo, setProjectionTo] = useState(() =>
    new Date(Date.parse(`${isoToday()}T00:00:00Z`) + 365 * 86_400_000).toISOString().slice(0, 10),
  );
  const [goal, setGoal] = useState<'current_cards' | 'one_other_card'>('current_cards');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [candidateIds, setCandidateIds] = useState<string[]>([]);
  const [accountsInitialized, setAccountsInitialized] = useState(false);
  const [candidatesInitialized, setCandidatesInitialized] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.previewRewardSpend>> | null>(
    null,
  );
  const [runResult, setRunResult] = useState<Awaited<
    ReturnType<typeof api.runRewardOptimizer>
  > | null>(null);
  const [customForm, setCustomForm] = useState({
    issuer: '',
    displayName: '',
    baselineRate: '2',
    annualFee: '0',
    capAmount: '',
    capPeriod: 'calendar_month' as
      'calendar_month' | 'calendar_quarter' | 'calendar_year' | 'cardmember_year',
    capAnchorDate: '',
  });

  useEffect(() => {
    if (!accountsInitialized && cardAccounts.length > 0) {
      setSelectedIds(cardAccounts.map((account) => account.id));
      setAccountsInitialized(true);
    }
  }, [accountsInitialized, cardAccounts]);
  useEffect(() => {
    if (!candidatesInitialized && products.data?.length) {
      setCandidateIds(products.data.map((product) => product.id));
      setCandidatesInitialized(true);
    }
  }, [candidatesInitialized, products.data]);

  const previewMutation = useMutation({
    mutationFn: () =>
      api.previewRewardSpend({ from: observationFrom, to: observationTo, accountIds: selectedIds }),
    onSuccess: setPreview,
  });
  const runMutation = useMutation({
    mutationFn: () =>
      api.runRewardOptimizer({
        goal,
        observationFrom,
        observationTo,
        projectionFrom,
        projectionTo,
        termsAsOf: isoToday(),
        accountIds: selectedIds,
        candidateProductIds: goal === 'one_other_card' ? candidateIds : undefined,
        includeCosts: true,
        costTreatment: 'prorated',
      }),
    onSuccess: (result) => {
      setRunResult(result);
      setPreview(result.result.preview);
      runs.refetch();
    },
  });
  const customMutation = useMutation({
    mutationFn: () => {
      const baselineRateBps = Math.round(Number(customForm.baselineRate) * 100);
      const capAmountMinor = customForm.capAmount ? parseAmountToMinor(customForm.capAmount) : null;
      return api.createCustomRewardProduct({
        issuer: customForm.issuer.trim(),
        displayName: customForm.displayName.trim(),
        effectiveFrom: isoToday(),
        baselineRateBps,
        annualFeeMinor: parseAmountToMinor(customForm.annualFee) ?? 0,
        capAmountMinor: capAmountMinor ?? undefined,
        capPeriod: capAmountMinor != null ? customForm.capPeriod : undefined,
        capAnchorDate: customForm.capAnchorDate || undefined,
      });
    },
    onSuccess: () => {
      setCustomForm((current) => ({ ...current, issuer: '', displayName: '' }));
      products.refetch();
    },
  });

  const toggle = (id: number) =>
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  const toggleCandidate = (id: string) =>
    setCandidateIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );

  return (
    <div className="p-6">
      <PageHeader
        title="Card optimizer"
        subtitle="Map your existing cards, preview eligible purchases, and run an on-demand baseline-cashback comparison."
      />

      <div className="space-y-6">
        <Card title="Map credit-card accounts">
          {queryState(accounts) ??
            queryState(products) ??
            (cardAccounts.length === 0 ? (
              <Empty
                title="No credit-card accounts"
                hint="Add a credit-card account under Accounts first."
              />
            ) : (
              <>
                <div className="mb-5 rounded-lg border border-dashed border-slate-300 p-4 dark:border-slate-700">
                  <p className="text-sm font-semibold">Add a custom or legacy card</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Enter the catch-all rate and any cap you remember. User-entered terms are marked
                    provisional and can be versioned later.
                  </p>
                  <div className="mt-3 grid gap-3 md:grid-cols-6">
                    <Field label="Issuer">
                      <input
                        className={inputClass}
                        value={customForm.issuer}
                        onChange={(event) =>
                          setCustomForm((current) => ({ ...current, issuer: event.target.value }))
                        }
                        placeholder="Legacy Bank"
                      />
                    </Field>
                    <Field label="Card name">
                      <input
                        className={inputClass}
                        value={customForm.displayName}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            displayName: event.target.value,
                          }))
                        }
                        placeholder="Legacy Cash Card"
                      />
                    </Field>
                    <Field label="Catch-all rate (%)">
                      <input
                        className={inputClass}
                        type="number"
                        min="0"
                        step="0.01"
                        value={customForm.baselineRate}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            baselineRate: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <Field label="Annual fee ($)">
                      <input
                        className={inputClass}
                        inputMode="decimal"
                        value={customForm.annualFee}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            annualFee: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <Field label="Cap spend ($, optional)">
                      <input
                        className={inputClass}
                        inputMode="decimal"
                        value={customForm.capAmount}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            capAmount: event.target.value,
                          }))
                        }
                        placeholder="e.g. 1500"
                      />
                    </Field>
                    <Field label="Cap period">
                      <select
                        className={inputClass}
                        value={customForm.capPeriod}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            capPeriod: event.target.value as typeof current.capPeriod,
                          }))
                        }
                      >
                        <option value="calendar_month">Monthly</option>
                        <option value="calendar_quarter">Quarterly</option>
                        <option value="calendar_year">Calendar year</option>
                        <option value="cardmember_year">Cardmember year</option>
                      </select>
                    </Field>
                  </div>
                  {customForm.capPeriod === 'cardmember_year' && (
                    <div className="mt-3 max-w-xs">
                      <Field label="Cardmember-year anchor">
                        <input
                          className={inputClass}
                          type="date"
                          value={customForm.capAnchorDate}
                          onChange={(event) =>
                            setCustomForm((current) => ({
                              ...current,
                              capAnchorDate: event.target.value,
                            }))
                          }
                        />
                      </Field>
                    </div>
                  )}
                  <div className="mt-3">
                    <Button
                      disabled={
                        customMutation.isPending ||
                        !customForm.issuer.trim() ||
                        !customForm.displayName.trim()
                      }
                      onClick={() => customMutation.mutate()}
                    >
                      {customMutation.isPending ? 'Adding…' : 'Add custom card'}
                    </Button>
                  </div>
                  {customMutation.isError && (
                    <p className="mt-2 text-xs text-rose-600">{String(customMutation.error)}</p>
                  )}
                </div>
                <p className="mb-4 text-xs text-slate-500">
                  Starter catalog terms are intentionally limited to catch-all rates. Category,
                  rotating, and relationship rewards remain future catalog phases.
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-slate-400">
                        <th className="py-2">Account</th>
                        <th>Institution</th>
                        <th>Product</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {cardAccounts.map((account) => (
                        <AccountProductRow
                          key={account.id}
                          account={account}
                          products={products.data ?? []}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ))}
        </Card>

        <Card title="Run a baseline optimizer">
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Observed from">
              <input
                type="date"
                className={inputClass}
                value={observationFrom}
                onChange={(event) => setObservationFrom(event.target.value)}
              />
            </Field>
            <Field label="Observed to">
              <input
                type="date"
                className={inputClass}
                value={observationTo}
                onChange={(event) => setObservationTo(event.target.value)}
              />
            </Field>
            <Field label="Project from">
              <input
                type="date"
                className={inputClass}
                value={projectionFrom}
                onChange={(event) => setProjectionFrom(event.target.value)}
              />
            </Field>
            <Field label="Project to">
              <input
                type="date"
                className={inputClass}
                value={projectionTo}
                onChange={(event) => setProjectionTo(event.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={goal === 'current_cards'}
                onChange={() => setGoal('current_cards')}
              />{' '}
              Optimize current mapped cards
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={goal === 'one_other_card'}
                onChange={() => setGoal('one_other_card')}
              />{' '}
              Compare another catalog card
            </label>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-medium text-slate-500">Accounts included</p>
              <div className="space-y-2">
                {cardAccounts.map((account) => (
                  <label key={account.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(account.id)}
                      onChange={() => toggle(account.id)}
                    />
                    {account.name}
                  </label>
                ))}
              </div>
            </div>
            {goal === 'one_other_card' && (
              <div>
                <p className="mb-2 text-xs font-medium text-slate-500">Candidate cards</p>
                <div className="space-y-2">
                  {(products.data ?? []).map((product) => (
                    <label key={product.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={candidateIds.includes(product.id)}
                        onChange={() => toggleCandidate(product.id)}
                      />
                      {product.issuer} · {product.versions[0]?.displayName}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              variant="ghost"
              disabled={previewMutation.isPending || selectedIds.length === 0}
              onClick={() => previewMutation.mutate()}
            >
              Preview spending
            </Button>
            <Button
              disabled={
                runMutation.isPending ||
                selectedIds.length === 0 ||
                (goal === 'one_other_card' && candidateIds.length === 0)
              }
              onClick={() => runMutation.mutate()}
            >
              {runMutation.isPending ? 'Running…' : 'Run optimizer'}
            </Button>
          </div>
          {(previewMutation.isError || runMutation.isError) && (
            <p className="mt-3 text-sm text-rose-600">
              {String((previewMutation.error || runMutation.error) ?? 'Could not run optimizer')}
            </p>
          )}
          {preview && (
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <Metric label="Eligible spend" value={formatCurrency(preview.totalEligibleMinor)} />
              <Metric label="Excluded" value={formatCurrency(preview.excludedMinor)} />
              <Metric label="Needs review" value={formatCurrency(preview.ambiguousMinor)} />
            </div>
          )}
          {runResult && (
            <div className="mt-5 rounded-lg bg-emerald-50 p-4 dark:bg-emerald-950/30">
              <p className="text-sm font-semibold">
                {runResult.result.incrementalNetRewardMinor != null
                  ? `Incremental net value: ${formatCurrency(runResult.result.incrementalNetRewardMinor)}`
                  : `Projected net rewards: ${formatCurrency(runResult.result.portfolio.netRewardMinor)}`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Gross rewards {formatCurrency(runResult.result.portfolio.grossRewardMinor)} less
                modeled costs {formatCurrency(runResult.result.portfolio.costsMinor)}.
              </p>
              {runResult.result.evaluatedVersionIds && (
                <p className="mt-1 text-xs text-slate-500">
                  Terms versions applied: {runResult.result.evaluatedVersionIds.length}
                </p>
              )}
              {runResult.result.baselinePortfolio && (
                <p className="mt-1 text-xs text-slate-500">
                  Candidate {formatCurrency(runResult.result.portfolio.netRewardMinor)} vs current
                  baseline {formatCurrency(runResult.result.baselinePortfolio.netRewardMinor)}.
                </p>
              )}
              {runResult.result.portfolio.warnings.length > 0 && (
                <p className="mt-2 text-xs text-amber-700">
                  Some results are provisional: {runResult.result.portfolio.warnings[0]?.message}
                </p>
              )}
            </div>
          )}
        </Card>

        <Card title="Saved runs">
          {queryState(runs) ??
            ((runs.data?.length ?? 0) === 0 ? (
              <Empty
                title="No saved runs"
                hint="Optimizer results are stored locally so future catalog changes do not rewrite them."
              />
            ) : (
              <div className="space-y-2">
                {runs.data!.slice(0, 10).map((run) => (
                  <div
                    key={run.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
                  >
                    <span className="font-medium">
                      {run.label ||
                        `${run.goal === 'current_cards' ? 'Current cards' : 'Other card'} · ${run.observationFrom}–${run.observationTo}`}
                    </span>
                    <span className="text-slate-500">
                      {formatCurrency(run.result.portfolio.netRewardMinor)}
                    </span>
                  </div>
                ))}
              </div>
            ))}
        </Card>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
    </div>
  );
}
