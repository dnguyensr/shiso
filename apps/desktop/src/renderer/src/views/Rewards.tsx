import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAmountToMinor, REWARD_CATEGORIES, type RewardCategoryId } from '@shiso/core';
import { api, formatCurrency } from '../api';
import {
  Button,
  Card,
  Empty,
  Field,
  InfoTooltip,
  PageHeader,
  inputClass,
  queryState,
} from '../components/ui';
import type {
  AccountDTO,
  RewardCategoryOverrideScope,
  RewardProductDTO,
  RewardAcquisitionProfileDTO,
  RewardAccountOfferDTO,
  RewardStatementImportDTO,
  RewardRenewalPlanDTO,
} from '../../../shared/api';
import type {
  RewardAcquisitionApplicationStatus,
  RewardAcquisitionBonusStatus,
  RewardAcquisitionGoal,
  RewardAcquisitionOwnershipStatus,
  RewardFactValue,
  RewardRatio,
  RewardSelectionStatus,
  RewardSpendEligibility,
  RewardRelationshipProfile,
  RewardRelationshipProgramVersion,
  RewardAccountOffer,
  RewardAccountTermsRecord,
  RewardForeignTransactionProvenance,
  RewardForeignTransactionStatus,
  RewardRoundingMode,
  RewardRenewalEvidenceStatus,
} from '@shiso/core';
import type { RewardProjectionDTO, RewardProjectionItemDTO } from '../../../shared/api';

/**
 * Distinct requirement labels across a product's versions. A headline rate that
 * depends on a membership, a linked account, or a specific redemption method is
 * not comparable to an unconditional rate, so the UI has to say so wherever the
 * product is named.
 */
function productRequirementLabels(product: RewardProductDTO): string[] {
  const labels = new Map<string, string>();
  for (const version of product.versions) {
    for (const rule of version.rules) {
      for (const requirement of rule.requirements ?? []) {
        if (!labels.has(requirement.key)) labels.set(requirement.key, requirement.label);
      }
    }
  }
  return [...labels.values()];
}

/**
 * Footnote marker for a conditional headline rate. Renders nothing for products
 * whose rate applies unconditionally, so the asterisk stays meaningful.
 */
function ProductRequirementNote({ product }: { product: RewardProductDTO }) {
  const requirements = productRequirementLabels(product);
  if (requirements.length === 0) return null;
  const name = product.versions.at(-1)?.displayName ?? product.slug;
  return (
    <InfoTooltip
      marker="*"
      label={`${name}: this rate has additional requirements`}
      testId={`product-requirements-${product.id}`}
    >
      <span className="block font-semibold text-slate-700 dark:text-slate-200">
        This rate has conditions
      </span>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {requirements.map((requirement) => (
          <li key={requirement}>{requirement}</li>
        ))}
      </ul>
      <span className="mt-2 block">
        Answer these under Prerequisites. Until then the card stays provisional rather than earning
        the headline rate.
      </span>
    </InfoTooltip>
  );
}

const isoToday = () => new Date().toISOString().slice(0, 10);
const isoYearAgo = () =>
  new Date(Date.parse(`${isoToday()}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);

function monthKeys(from: string, to: string): string[] {
  const start = Date.parse(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = Date.parse(`${to.slice(0, 7)}-01T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];
  const keys: string[] = [];
  const cursor = new Date(start);
  while (cursor.getTime() <= end && keys.length < 120) {
    keys.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
}

function sourceAgeDays(reviewedAt: string, asOf: string): number | null {
  const reviewed = Date.parse(reviewedAt);
  const termsDate = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(reviewed) || Number.isNaN(termsDate)) return null;
  return Math.floor((termsDate - reviewed) / 86_400_000);
}

const REWARD_CATEGORY_OVERRIDE_SCOPES: readonly {
  value: RewardCategoryOverrideScope;
  label: string;
}[] = [
  { value: 'merchant', label: 'Merchant' },
  { value: 'description', label: 'Description' },
  { value: 'budget_category', label: 'Budget category' },
  { value: 'mcc', label: 'MCC' },
];

function rewardCategoryLabel(categoryId: RewardCategoryId): string {
  return REWARD_CATEGORIES.find((category) => category.id === categoryId)?.label ?? categoryId;
}

function formatRewardRatio(value: RewardRatio): string {
  return value.denominator === 1
    ? `${value.numerator} minor units / reward unit`
    : `${value.numerator}/${value.denominator} minor units / reward unit`;
}

function formatUnitRatio(value: RewardRatio): string {
  return value.denominator === 1 ? `${value.numerator}` : `${value.numerator}/${value.denominator}`;
}

const REWARD_SELECTION_STATUS: Record<RewardSelectionStatus, string> = {
  active: 'Selection saved',
  missing: 'Selection needed',
  upcoming: 'Upcoming period',
  expired: 'Selection expired',
};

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
  const compatibleProducts = products.filter(
    (product) =>
      product.productKind === (account.type === 'debit_card' ? 'debit_card' : 'credit_card'),
  );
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
          {compatibleProducts.map((product) => (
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
  const categoryOverrides = useQuery({
    queryKey: ['rewardCategoryOverrides'],
    queryFn: () => api.listRewardCategoryOverrides(),
  });
  const categoryElections = useQuery({
    queryKey: ['rewardCategoryElections'],
    queryFn: () => api.listRewardCategoryElections(),
  });
  const valuationProfiles = useQuery({
    queryKey: ['rewardValuationProfiles'],
    queryFn: () => api.listRewardValuationProfiles(),
  });
  const acquisitionProfiles = useQuery({
    queryKey: ['rewardAcquisitionProfiles'],
    queryFn: () => api.listRewardAcquisitionProfiles(),
  });
  const relationshipPrograms = useQuery({
    queryKey: ['rewardRelationshipPrograms'],
    queryFn: () => api.listRewardRelationshipPrograms(),
  });
  const relationshipProfiles = useQuery({
    queryKey: ['rewardRelationshipProfiles'],
    queryFn: () => api.listRewardRelationshipProfiles(),
  });
  const accountTerms = useQuery({
    queryKey: ['rewardAccountTerms'],
    queryFn: () => api.listRewardAccountTerms(),
  });
  const accountOffers = useQuery({
    queryKey: ['rewardAccountOffers'],
    queryFn: () => api.listRewardAccountOffers(),
  });
  const foreignEvidence = useQuery({
    queryKey: ['rewardForeignSpendEvidence'],
    queryFn: () => api.listRewardForeignSpendEvidence(),
  });
  const fxRateAssumptions = useQuery({
    queryKey: ['rewardFxRateAssumptions'],
    queryFn: () => api.listRewardFxRateAssumptions(),
  });
  const statementImports = useQuery({
    queryKey: ['rewardStatementImports'],
    queryFn: () => api.listRewardStatementImports(),
  });
  const statementPeriods = useQuery({
    queryKey: ['rewardStatementPeriods'],
    queryFn: () => api.listRewardStatementPeriods(),
  });
  const statementReconciliations = useQuery({
    queryKey: ['rewardStatementReconciliations'],
    queryFn: () => api.listRewardStatementReconciliations(),
  });
  const renewalPlans = useQuery({
    queryKey: ['rewardRenewalPlans'],
    queryFn: () => api.listRewardRenewalPlans(),
  });
  const rewardAlerts = useQuery({
    queryKey: ['alerts'],
    queryFn: () => api.listAlerts(),
  });
  const recurring = useQuery({
    queryKey: ['recurring'],
    queryFn: () => api.listRecurring(),
  });
  const cardAccounts = useMemo(
    () =>
      (accounts.data ?? []).filter(
        (account) => account.type === 'credit_card' || account.type === 'debit_card',
      ),
    [accounts.data],
  );
  const [observationFrom, setObservationFrom] = useState(isoYearAgo);
  const [observationTo, setObservationTo] = useState(isoToday);
  const [projectionFrom, setProjectionFrom] = useState(isoToday);
  const [projectionTo, setProjectionTo] = useState(() =>
    new Date(Date.parse(`${isoToday()}T00:00:00Z`) + 365 * 86_400_000).toISOString().slice(0, 10),
  );
  const [spendMode, setSpendMode] = useState<'historical' | 'prospective'>('historical');
  const [projectionInflation, setProjectionInflation] = useState('0');
  const [selectedProjectionBudgetIds, setSelectedProjectionBudgetIds] = useState<string[]>([]);
  const [selectedProjectionRecurringIds, setSelectedProjectionRecurringIds] = useState<string[]>(
    [],
  );
  const [projectionBudgetSelectionInitialized, setProjectionBudgetSelectionInitialized] =
    useState(false);
  const [projectionRecurringSelectionInitialized, setProjectionRecurringSelectionInitialized] =
    useState(false);
  const [projectionResult, setProjectionResult] = useState<RewardProjectionDTO | null>(null);
  const projectionMonths = useMemo(
    () => monthKeys(projectionFrom, projectionTo),
    [projectionFrom, projectionTo],
  );
  const projectionBudgetQueries = useQueries({
    queries: projectionMonths.map((month) => ({
      queryKey: ['budgets', month],
      queryFn: () => api.listBudgets(month),
    })),
  });
  const projectionBudgets = useMemo(
    () =>
      projectionBudgetQueries.flatMap((query, index) =>
        (query.data ?? []).map((budget) => ({
          ...budget,
          sourceId: `${budget.categoryId}:${projectionMonths[index]}`,
        })),
      ),
    [projectionBudgetQueries, projectionMonths],
  );
  const projectionRecurring = recurring.data ?? [];
  const projectionBudgetKeys = useMemo(
    () => projectionBudgets.map((budget) => budget.sourceId),
    [projectionBudgets],
  );
  const projectionRecurringKeys = useMemo(
    () => projectionRecurring.map((row) => row.merchant),
    [projectionRecurring],
  );
  const projectionRecurringDefaultKeys = useMemo(
    () => projectionRecurring.filter((row) => row.typicalAmount < 0).map((row) => row.merchant),
    [projectionRecurring],
  );
  useEffect(() => {
    setSelectedProjectionBudgetIds((current) => {
      const next =
        !projectionBudgetSelectionInitialized && projectionBudgetKeys.length > 0
          ? projectionBudgetKeys
          : current.filter((id) => projectionBudgetKeys.includes(id));
      return next.length === current.length && next.every((id, index) => id === current[index])
        ? current
        : next;
    });
    if (!projectionBudgetSelectionInitialized && projectionBudgetKeys.length > 0)
      setProjectionBudgetSelectionInitialized(true);
  }, [projectionBudgetKeys, projectionBudgetSelectionInitialized]);
  useEffect(() => {
    setSelectedProjectionRecurringIds((current) => {
      const next =
        !projectionRecurringSelectionInitialized && projectionRecurringKeys.length > 0
          ? projectionRecurringDefaultKeys
          : current.filter((id) => projectionRecurringKeys.includes(id));
      return next.length === current.length && next.every((id, index) => id === current[index])
        ? current
        : next;
    });
    if (!projectionRecurringSelectionInitialized && projectionRecurringKeys.length > 0)
      setProjectionRecurringSelectionInitialized(true);
  }, [
    projectionRecurringDefaultKeys,
    projectionRecurringKeys,
    projectionRecurringSelectionInitialized,
  ]);
  useEffect(() => {
    setProjectionResult(null);
  }, [
    projectionFrom,
    projectionTo,
    projectionInflation,
    selectedProjectionBudgetIds,
    selectedProjectionRecurringIds,
  ]);
  const [goal, setGoal] = useState<'current_cards' | 'one_other_card' | 'acquisition'>(
    'current_cards',
  );
  const [acquisitionGoal, setAcquisitionGoal] = useState<RewardAcquisitionGoal>(
    'maximize_first_year_value',
  );
  const [acquisitionApplicationDate, setAcquisitionApplicationDate] = useState(isoToday);
  const [acquisitionMaxNewCards, setAcquisitionMaxNewCards] = useState('1');
  const [acquisitionMinimumGain, setAcquisitionMinimumGain] = useState('');
  const [acquisitionOfferIds, setAcquisitionOfferIds] = useState<Record<string, string>>({});
  const [selectedAcquisitionProfileIds, setSelectedAcquisitionProfileIds] = useState<number[]>([]);
  const [selectedRelationshipProfileId, setSelectedRelationshipProfileId] = useState('');
  const [maintainRelationship, setMaintainRelationship] = useState(false);
  const [selectedAccountOfferIds, setSelectedAccountOfferIds] = useState<string[]>([]);
  const [relationshipProgramJson, setRelationshipProgramJson] = useState('');
  const [relationshipForm, setRelationshipForm] = useState({
    programId: '',
    evidenceMode: 'issuer_reported_tier' as RewardRelationshipProfile['evidenceMode'],
    ownershipScope: 'individual' as 'individual' | 'household',
    effectiveFrom: isoToday(),
    tierId: '',
    measurementDate: isoToday(),
    manualBalance: '',
    currency: 'USD',
    linkedAccountIds: [] as number[],
    linkedBalancesJson: '{}',
  });
  const [accountTermsJson, setAccountTermsJson] = useState('');
  const [accountOfferJson, setAccountOfferJson] = useState('');
  const [foreignEvidenceForm, setForeignEvidenceForm] = useState({
    transactionId: '',
    status: 'foreign' as RewardForeignTransactionStatus,
    provenance: 'user_supplied' as RewardForeignTransactionProvenance,
    originalAmount: '',
    originalCurrency: '',
    notes: '',
  });
  const [fxRateForm, setFxRateForm] = useState({
    id: '',
    sourceCurrency: '',
    targetCurrency: 'USD',
    numerator: '1',
    denominator: '1',
    rounding: 'nearest' as RewardRoundingMode,
    effectiveFrom: isoToday(),
    effectiveTo: '',
    observedAt: isoToday(),
    provenance: 'user_supplied' as 'issuer_settlement' | 'user_supplied',
  });
  const [selectedFxRateRecordId, setSelectedFxRateRecordId] = useState('');
  const [statementImportJson, setStatementImportJson] = useState('');
  const [selectedStatementPeriodId, setSelectedStatementPeriodId] = useState('');
  const [selectedStatementRunId, setSelectedStatementRunId] = useState('');
  const [statementEstimatedUnitsJson, setStatementEstimatedUnitsJson] = useState('');
  const [statementValueKnown, setStatementValueKnown] = useState(true);
  const [renewalForm, setRenewalForm] = useState({
    accountId: 0,
    horizonFrom: isoToday(),
    horizonTo: new Date(Date.parse(`${isoToday()}T00:00:00Z`) + 365 * 86_400_000)
      .toISOString()
      .slice(0, 10),
    anniversaryDate: isoToday(),
    nextFeeDate: '',
    nextFeeAmount: '',
    feeStatus: 'known' as RewardRenewalEvidenceStatus,
    retentionCreditStatus: 'unknown' as RewardRenewalEvidenceStatus,
    retentionCreditAmount: '',
    retentionCreditDate: '',
    forfeitureStatus: 'unknown' as RewardRenewalEvidenceStatus,
    forfeitureAmount: '',
    forfeitureDate: '',
    downgradeProductId: '',
    downgradeSwitchDate: '',
    closeSwitchDate: '',
    label: '',
  });
  const renewalCurrency =
    cardAccounts.find((account) => account.id === renewalForm.accountId)?.currency ?? 'USD';
  const [acquisitionProfileForm, setAcquisitionProfileForm] = useState({
    productId: '',
    offerId: '',
    applicationStatus: 'planned' as RewardAcquisitionApplicationStatus,
    ownershipStatus: 'not_owned' as RewardAcquisitionOwnershipStatus,
    applicationDate: isoToday(),
    bonusStatus: 'unknown' as RewardAcquisitionBonusStatus,
    hardInquiryAccepted: 'unknown',
    issuerFactsJson: '{}',
  });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [candidateIds, setCandidateIds] = useState<string[]>([]);
  const [eligibilityOverrides, setEligibilityOverrides] = useState<
    Record<string, RewardSpendEligibility>
  >({});
  const [factsByProduct, setFactsByProduct] = useState<
    Record<string, Record<string, RewardFactValue | undefined>>
  >({});
  const [accountsInitialized, setAccountsInitialized] = useState(false);
  const [candidatesInitialized, setCandidatesInitialized] = useState(false);
  const [selectedValuationProfileId, setSelectedValuationProfileId] = useState('');
  const [valuationProfileForm, setValuationProfileForm] = useState({
    accountId: 0,
    validFrom: isoToday(),
    validTo: '',
    valuationsJson: '{}',
    allowedOptionIds: '',
  });
  const [categoryOverrideForm, setCategoryOverrideForm] = useState<{
    scope: RewardCategoryOverrideScope;
    matchValue: string;
    rewardCategoryId: RewardCategoryId;
  }>({
    scope: 'merchant',
    matchValue: '',
    rewardCategoryId: 'other',
  });
  const [categoryElectionForm, setCategoryElectionForm] = useState<{
    key: string;
    effectiveFrom: string;
    effectiveTo: string;
    categoryIds: RewardCategoryId[];
    maxSelections: string;
  }>({
    key: 'quarterly-bonus',
    effectiveFrom: isoToday(),
    effectiveTo: '',
    categoryIds: ['groceries'],
    maxSelections: '1',
  });
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.previewRewardSpend>> | null>(
    null,
  );
  const [runResult, setRunResult] = useState<Awaited<
    ReturnType<typeof api.runRewardOptimizer>
  > | null>(null);
  const [renewalResult, setRenewalResult] = useState<RewardRenewalPlanDTO | null>(null);
  const [customForm, setCustomForm] = useState({
    issuer: '',
    displayName: '',
    productKind: 'credit_card' as 'credit_card' | 'debit_card',
    effectiveFrom: isoToday(),
    effectiveTo: '',
    baselineRate: '2',
    annualFee: '0',
    capAmount: '',
    capPeriod: 'calendar_month' as
      'calendar_month' | 'calendar_quarter' | 'calendar_year' | 'cardmember_year',
    capAnchorDate: '',
  });
  const customProducts = useMemo(
    () => (products.data ?? []).filter((product) => product.origin === 'user_custom'),
    [products.data],
  );
  const acquisitionProducts = useMemo(
    () =>
      (products.data ?? []).filter((product) =>
        product.versions.some((version) => (version.acquisitionOffers ?? []).length > 0),
      ),
    [products.data],
  );
  const acquisitionOfferOptions = useMemo(
    () =>
      acquisitionProducts.flatMap((product) =>
        product.versions.flatMap((version) =>
          (version.acquisitionOffers ?? []).map((offer) => ({ product, version, offer })),
        ),
      ),
    [acquisitionProducts],
  );
  const prerequisiteProducts = useMemo(
    () =>
      (products.data ?? [])
        .filter((product) => goal === 'current_cards' || candidateIds.includes(product.id))
        .map((product) => {
          const requirements = new Map<
            string,
            { key: string; label: string; expected?: RewardFactValue }
          >();
          for (const version of product.versions) {
            for (const rule of version.rules) {
              for (const requirement of rule.requirements ?? []) {
                if (!requirements.has(requirement.key))
                  requirements.set(requirement.key, requirement);
              }
            }
          }
          return { product, requirements: [...requirements.values()] };
        })
        .filter(({ requirements }) => requirements.length > 0),
    [candidateIds, goal, products.data],
  );
  const [versionForm, setVersionForm] = useState({
    productId: '',
    displayName: '',
    effectiveFrom: isoToday(),
    effectiveTo: '',
    baselineRate: '2',
    annualFee: '0',
  });
  useEffect(() => {
    if (!versionForm.productId && customProducts[0]) {
      setVersionForm((current) => ({
        ...current,
        productId: customProducts[0]!.id,
        displayName: `${customProducts[0]!.versions.at(-1)?.displayName ?? 'Custom card'} terms`,
      }));
    }
  }, [customProducts, versionForm.productId]);

  useEffect(() => {
    if (!accountsInitialized && cardAccounts.length > 0) {
      setSelectedIds(cardAccounts.map((account) => account.id));
      setAccountsInitialized(true);
    }
  }, [accountsInitialized, cardAccounts]);
  useEffect(() => {
    if (renewalForm.accountId === 0 && cardAccounts[0])
      setRenewalForm((current) => ({ ...current, accountId: cardAccounts[0]!.id }));
  }, [cardAccounts, renewalForm.accountId]);
  useEffect(() => {
    if (valuationProfileForm.accountId === 0 && cardAccounts[0])
      setValuationProfileForm((current) => ({ ...current, accountId: cardAccounts[0]!.id }));
  }, [cardAccounts, valuationProfileForm.accountId]);
  useEffect(() => {
    if (!candidatesInitialized && products.data?.length) {
      setCandidateIds(products.data.map((product) => product.id));
      setCandidatesInitialized(true);
    }
  }, [candidatesInitialized, products.data]);
  useEffect(() => {
    const program = relationshipPrograms.data?.[0];
    if (!relationshipForm.programId && program)
      setRelationshipForm((current) => ({
        ...current,
        programId: program.programId,
        tierId: program.tiers[0]?.id ?? '',
      }));
  }, [relationshipForm.programId, relationshipPrograms.data]);
  useEffect(() => {
    if (goal !== 'acquisition' || acquisitionProducts.length === 0) return;
    setCandidateIds((current) => {
      const valid = new Set(acquisitionProducts.map((product) => product.id));
      const filtered = current.filter((id) => valid.has(id));
      return filtered.length > 0 ? filtered : [...valid];
    });
    setAcquisitionOfferIds((current) => {
      const next = { ...current };
      for (const product of acquisitionProducts) {
        if (next[product.id]) continue;
        const offer = product.versions
          .flatMap((version) => version.acquisitionOffers ?? [])
          .find((candidate) => candidate.status !== 'expired');
        if (offer) next[product.id] = offer.id;
      }
      return next;
    });
    if (!acquisitionProfileForm.productId && acquisitionProducts[0]) {
      const product = acquisitionProducts[0];
      const offer = product.versions.flatMap((version) => version.acquisitionOffers ?? [])[0];
      setAcquisitionProfileForm((current) => ({
        ...current,
        productId: product.id,
        offerId: offer?.id ?? '',
      }));
    }
  }, [acquisitionProducts, acquisitionProfileForm.productId, goal]);

  const previewMutation = useMutation({
    mutationFn: () =>
      api.previewRewardSpend({
        from: observationFrom,
        to: observationTo,
        accountIds: selectedIds,
        eligibilityOverrides,
      }),
    onSuccess: setPreview,
  });
  const projectionInput = useMemo(
    () => ({
      from: projectionFrom,
      to: projectionTo,
      inflationBps: Number(projectionInflation || 0) * 100,
      budgets: projectionBudgets
        .filter((budget) => selectedProjectionBudgetIds.includes(budget.sourceId))
        .map((budget) => ({
          id: `budget:${budget.sourceId}`,
          month: budget.month,
          amountMinor: budget.amount,
          categoryId: budget.categoryId,
          categoryName: budget.categoryName,
          currency: 'USD',
        })),
      recurring: projectionRecurring
        .filter((row) => selectedProjectionRecurringIds.includes(row.merchant))
        .map((row) => ({
          id: `recurring:${row.merchant}`,
          label: row.merchant,
          cadence: row.cadence,
          intervalDays: row.intervalDays,
          amountMinor: -row.typicalAmount,
          nextDate: row.nextDate,
          currency: 'USD',
          rewardCategoryConfidenceBps: 0,
        })),
    }),
    [
      projectionFrom,
      projectionTo,
      projectionInflation,
      projectionBudgets,
      selectedProjectionBudgetIds,
      projectionRecurring,
      selectedProjectionRecurringIds,
    ],
  );
  const projectionMutation = useMutation({
    mutationFn: () => api.previewRewardProjection(projectionInput),
    onSuccess: setProjectionResult,
  });
  const runMutation = useMutation({
    mutationFn: () => {
      if (spendMode === 'prospective' && !projectionResult)
        throw new Error('Build the prospective spend projection before running the optimizer');
      return api.runRewardOptimizer({
        goal,
        observationFrom,
        observationTo,
        projectionFrom,
        projectionTo,
        termsAsOf: isoToday(),
        accountIds: selectedIds,
        spendMode,
        ...(spendMode === 'prospective' && projectionResult
          ? {
              projectionSnapshot: [...projectionResult.items] as RewardProjectionItemDTO[],
              projectionWarningsSnapshot: [...projectionResult.warnings],
            }
          : {}),
        candidateProductIds: goal === 'one_other_card' ? candidateIds : undefined,
        ...(goal === 'acquisition'
          ? {
              candidateProductIds: candidateIds,
              acquisitionGoal,
              acquisitionOfferIds,
              acquisitionProfileIds: selectedAcquisitionProfileIds,
              acquisitionApplicationDate,
              ...(acquisitionGoal === 'maximum_new_cards'
                ? { acquisitionMaxNewCards: Number(acquisitionMaxNewCards) }
                : {}),
              ...(acquisitionGoal === 'minimum_meaningful_gain' && acquisitionMinimumGain
                ? {
                    acquisitionMinimumMeaningfulGainMinor:
                      parseAmountToMinor(acquisitionMinimumGain) ?? 0,
                  }
                : {}),
            }
          : {}),
        maintainRelationship,
        relationshipProfileIds: selectedRelationshipProfileId
          ? [Number(selectedRelationshipProfileId)]
          : undefined,
        accountOfferIds: selectedAccountOfferIds.length > 0 ? selectedAccountOfferIds : undefined,
        valuationProfileIds: selectedValuationProfileId
          ? [Number(selectedValuationProfileId)]
          : undefined,
        factsByProduct,
        eligibilityOverrides,
        fxRateAssumptionsSnapshot: (() => {
          const selected = (fxRateAssumptions.data ?? []).find(
            (row) => String(row.recordId) === selectedFxRateRecordId,
          );
          return selected ? [selected.assumption] : undefined;
        })(),
        includeCosts: true,
        costTreatment: 'prorated',
      });
    },
    onSuccess: (result) => {
      setRunResult(result);
      setPreview(result.result.preview);
      runs.refetch();
    },
  });
  const runRenewalMutation = useMutation({
    mutationFn: () => {
      if (!renewalForm.accountId) throw new Error('Choose a card account');
      if (!renewalForm.downgradeProductId)
        throw new Error(
          'Choose a downgrade product, or use the close-only scenarios from the saved result',
        );
      const feeMinor = renewalForm.nextFeeAmount
        ? parseAmountToMinor(renewalForm.nextFeeAmount)
        : null;
      const creditMinor = renewalForm.retentionCreditAmount
        ? parseAmountToMinor(renewalForm.retentionCreditAmount)
        : null;
      const forfeitureMinor = renewalForm.forfeitureAmount
        ? parseAmountToMinor(renewalForm.forfeitureAmount)
        : null;
      if (renewalForm.feeStatus === 'known' && (feeMinor === null || !renewalForm.nextFeeDate))
        throw new Error('Known renewal fees require a date and amount');
      if (
        renewalForm.retentionCreditStatus === 'known' &&
        (creditMinor === null || !renewalForm.retentionCreditDate)
      )
        throw new Error('Known retention credits require a date and amount');
      if (
        renewalForm.forfeitureStatus === 'known' &&
        (forfeitureMinor === null || !renewalForm.forfeitureDate)
      )
        throw new Error('Known forfeiture requires a date and amount');
      const categoryElectionSnapshot = (categoryElections.data ?? []).map(
        ({ id: _id, createdAt: _createdAt, ...election }) => election,
      );
      return api.runRewardRenewal({
        accountId: renewalForm.accountId,
        horizonFrom: renewalForm.horizonFrom,
        horizonTo: renewalForm.horizonTo,
        termsAsOf: isoToday(),
        facts: {
          anniversaryDate: renewalForm.anniversaryDate,
          ...(renewalForm.nextFeeDate ? { nextFeeDate: renewalForm.nextFeeDate } : {}),
          ...(feeMinor === null ? {} : { nextFeeMinor: feeMinor }),
          retentionCreditStatus: renewalForm.retentionCreditStatus,
          ...(creditMinor === null ? {} : { retentionCreditMinor: creditMinor }),
          ...(renewalForm.retentionCreditDate
            ? { retentionCreditDate: renewalForm.retentionCreditDate }
            : {}),
          forfeitureStatus: renewalForm.forfeitureStatus,
          ...(forfeitureMinor === null ? {} : { forfeitureMinor: forfeitureMinor }),
          ...(renewalForm.forfeitureDate ? { forfeitureDate: renewalForm.forfeitureDate } : {}),
        },
        categoryElections: categoryElectionSnapshot,
        valuationProfileIds: selectedValuationProfileId
          ? [Number(selectedValuationProfileId)]
          : undefined,
        scenarios: [
          {
            id: 'keep',
            kind: 'keep',
            label: 'Keep current card',
            feeStatus: renewalForm.feeStatus,
            ...(renewalForm.feeStatus === 'known' && feeMinor !== null
              ? {
                  feeEvents: [
                    {
                      id: 'next-renewal-fee',
                      date: renewalForm.nextFeeDate,
                      amountMinor: feeMinor,
                      label: 'Next annual fee',
                    },
                  ],
                }
              : {}),
            creditStatus: renewalForm.retentionCreditStatus,
            ...(creditMinor === null ? {} : { creditMinor }),
            ...(renewalForm.retentionCreditDate
              ? { creditDate: renewalForm.retentionCreditDate }
              : {}),
            forfeitureStatus: renewalForm.forfeitureStatus,
            ...(forfeitureMinor === null ? {} : { forfeitureMinor }),
            ...(renewalForm.forfeitureDate ? { forfeitureDate: renewalForm.forfeitureDate } : {}),
            provenance: 'user_supplied' as const,
          },
          {
            id: 'downgrade',
            kind: 'downgrade',
            label: 'Downgrade to selected product',
            productId: renewalForm.downgradeProductId,
            ...(renewalForm.downgradeSwitchDate
              ? { switchDate: renewalForm.downgradeSwitchDate }
              : {}),
            feeStatus: 'unknown' as const,
            creditStatus: 'unknown' as const,
            forfeitureStatus: 'unknown' as const,
            provenance: 'user_supplied' as const,
          },
          {
            id: 'close',
            kind: 'close',
            label: 'Close account',
            ...(renewalForm.closeSwitchDate ? { switchDate: renewalForm.closeSwitchDate } : {}),
            feeStatus: 'unknown' as const,
            creditStatus: 'unknown' as const,
            forfeitureStatus: renewalForm.forfeitureStatus,
            ...(forfeitureMinor === null ? {} : { forfeitureMinor }),
            ...(renewalForm.forfeitureDate ? { forfeitureDate: renewalForm.forfeitureDate } : {}),
            provenance: 'user_supplied' as const,
          },
        ],
        label: renewalForm.label || undefined,
      });
    },
    onSuccess: (result) => {
      setRenewalResult(result);
      renewalPlans.refetch();
    },
  });
  const rerunRenewalMutation = useMutation({
    mutationFn: (planId: number) => api.rerunRewardRenewalPlan(planId),
    onSuccess: (result) => {
      setRenewalResult(result);
      renewalPlans.refetch();
    },
  });
  const rerunMutation = useMutation({
    mutationFn: (runId: number) => api.rerunRewardOptimizerRun(runId),
    onSuccess: (result) => {
      setRunResult(result);
      setPreview(result.result.preview);
      runs.refetch();
    },
  });
  const archiveMutation = useMutation({
    mutationFn: (runId: number) => api.updateRewardOptimizerRun(runId, { archived: true }),
    onSuccess: () => runs.refetch(),
  });
  const saveCategoryOverrideMutation = useMutation({
    mutationFn: () => api.saveRewardCategoryOverride(categoryOverrideForm),
    onSuccess: () => {
      setCategoryOverrideForm((current) => ({ ...current, matchValue: '' }));
      categoryOverrides.refetch();
    },
  });
  const deleteCategoryOverrideMutation = useMutation({
    mutationFn: (id: number) => api.deleteRewardCategoryOverride(id),
    onSuccess: () => categoryOverrides.refetch(),
  });
  const saveCategoryElectionMutation = useMutation({
    mutationFn: () =>
      api.saveRewardCategoryElection({
        key: categoryElectionForm.key.trim(),
        effectiveFrom: categoryElectionForm.effectiveFrom,
        effectiveTo: categoryElectionForm.effectiveTo || undefined,
        categoryIds: categoryElectionForm.categoryIds,
        maxSelections: categoryElectionForm.maxSelections
          ? Number(categoryElectionForm.maxSelections)
          : undefined,
      }),
    onSuccess: () => {
      setCategoryElectionForm((current) => ({ ...current, effectiveTo: '' }));
      categoryElections.refetch();
    },
  });
  const deleteCategoryElectionMutation = useMutation({
    mutationFn: (id: number) => api.deleteRewardCategoryElection(id),
    onSuccess: () => categoryElections.refetch(),
  });
  const saveValuationProfileMutation = useMutation({
    mutationFn: () => {
      let valuations: Record<string, RewardRatio>;
      try {
        const parsed: unknown = JSON.parse(valuationProfileForm.valuationsJson);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
          throw new Error('Valuations must be a JSON object');
        valuations = parsed as Record<string, RewardRatio>;
      } catch (error) {
        throw new Error(
          `Valuations JSON is invalid: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      const allowedRedemptionOptionIds = valuationProfileForm.allowedOptionIds
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      return api.saveRewardValuationProfile({
        accountId: valuationProfileForm.accountId,
        validFrom: valuationProfileForm.validFrom,
        validTo: valuationProfileForm.validTo || undefined,
        valuations,
        ...(allowedRedemptionOptionIds.length > 0 ? { allowedRedemptionOptionIds } : {}),
      });
    },
    onSuccess: (profile) => {
      setSelectedValuationProfileId(String(profile.id));
      setValuationProfileForm((current) => ({
        ...current,
        valuationsJson: '{}',
        allowedOptionIds: '',
      }));
      valuationProfiles.refetch();
    },
  });
  const deleteValuationProfileMutation = useMutation({
    mutationFn: (id: number) => api.deleteRewardValuationProfile(id),
    onSuccess: () => {
      setSelectedValuationProfileId('');
      valuationProfiles.refetch();
    },
  });
  const saveAcquisitionProfileMutation = useMutation({
    mutationFn: () => {
      let issuerFacts: Record<string, RewardFactValue | undefined>;
      try {
        const parsed: unknown = JSON.parse(acquisitionProfileForm.issuerFactsJson);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
          throw new Error('Issuer facts must be a JSON object');
        issuerFacts = parsed as Record<string, RewardFactValue | undefined>;
      } catch (error) {
        throw new Error(
          `Issuer facts JSON is invalid: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      return api.saveRewardAcquisitionProfile({
        productId: acquisitionProfileForm.productId,
        offerId: acquisitionProfileForm.offerId || undefined,
        applicationStatus: acquisitionProfileForm.applicationStatus,
        ownershipStatus: acquisitionProfileForm.ownershipStatus,
        applicationDate: acquisitionProfileForm.applicationDate || undefined,
        bonusStatus: acquisitionProfileForm.bonusStatus,
        hardInquiryAccepted:
          acquisitionProfileForm.hardInquiryAccepted === 'unknown'
            ? null
            : acquisitionProfileForm.hardInquiryAccepted === 'yes',
        issuerFacts,
      });
    },
    onSuccess: (profile: RewardAcquisitionProfileDTO) => {
      setSelectedAcquisitionProfileIds((current) =>
        current.includes(profile.id) ? current : [...current, profile.id],
      );
      acquisitionProfiles.refetch();
    },
  });
  const createRelationshipProgramMutation = useMutation({
    mutationFn: () => {
      const parsed: unknown = JSON.parse(relationshipProgramJson);
      return api.createRewardRelationshipProgramVersion(parsed as RewardRelationshipProgramVersion);
    },
    onSuccess: (program) => {
      setRelationshipForm((current) => ({ ...current, programId: program.programId }));
      setRelationshipProgramJson('');
      relationshipPrograms.refetch();
    },
  });
  const saveRelationshipProfileMutation = useMutation({
    mutationFn: () => {
      const program = (relationshipPrograms.data ?? [])
        .filter((candidate) => candidate.programId === relationshipForm.programId)
        .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
      if (!program) throw new Error('Choose a relationship program');
      const common = {
        id: `relationship-${Date.now()}`,
        programId: program.programId,
        programVersionId: program.id,
        effectiveFrom: relationshipForm.effectiveFrom,
        ownershipScope: relationshipForm.ownershipScope,
      } as const;
      let profile: RewardRelationshipProfile;
      if (relationshipForm.evidenceMode === 'issuer_reported_tier') {
        profile = {
          ...common,
          evidenceMode: 'issuer_reported_tier',
          tierId: relationshipForm.tierId,
          measurementDate: relationshipForm.measurementDate,
        };
      } else if (relationshipForm.evidenceMode === 'manual_balance') {
        const balanceMinor = parseAmountToMinor(relationshipForm.manualBalance);
        if (balanceMinor === null) throw new Error('Enter a valid relationship balance');
        profile = {
          ...common,
          evidenceMode: 'manual_balance',
          balanceMinor,
          currency: relationshipForm.currency,
          measurementDate: relationshipForm.measurementDate,
        };
      } else {
        const raw: unknown = JSON.parse(relationshipForm.linkedBalancesJson);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
          throw new Error('Linked balances must be a JSON object keyed by account ID');
        const balances = raw as Record<string, string | number>;
        profile = {
          ...common,
          evidenceMode: 'linked_accounts',
          accountIds: relationshipForm.linkedAccountIds,
          balanceSamples: relationshipForm.linkedAccountIds.map((accountId) => {
            const account = (accounts.data ?? []).find((candidate) => candidate.id === accountId);
            const balanceMinor = parseAmountToMinor(String(balances[String(accountId)] ?? ''));
            if (balanceMinor === null)
              throw new Error(`Enter a linked balance for account ${accountId}`);
            const supportedKinds = new Set([
              'checking',
              'savings',
              'investment',
              'retirement',
              'cash_management',
            ]);
            return {
              accountId,
              accountKind: supportedKinds.has(account?.type ?? '')
                ? (account!.type as
                    'checking' | 'savings' | 'investment' | 'retirement' | 'cash_management')
                : ('other' as const),
              currency: account?.currency ?? relationshipForm.currency,
              date: relationshipForm.measurementDate,
              balanceMinor,
            };
          }),
        };
      }
      return api.saveRewardRelationshipProfile({ profile });
    },
    onSuccess: (profile) => {
      setSelectedRelationshipProfileId(String(profile.id));
      relationshipProfiles.refetch();
    },
  });
  const createAccountTermsMutation = useMutation({
    mutationFn: () =>
      api.createRewardAccountTerms(JSON.parse(accountTermsJson) as RewardAccountTermsRecord),
    onSuccess: () => {
      setAccountTermsJson('');
      accountTerms.refetch();
    },
  });
  const createAccountOfferMutation = useMutation({
    mutationFn: () =>
      api.createRewardAccountOffer(JSON.parse(accountOfferJson) as RewardAccountOffer),
    onSuccess: (row: RewardAccountOfferDTO) => {
      setAccountOfferJson('');
      setSelectedAccountOfferIds((current) => [...new Set([...current, row.offer.id])]);
      accountOffers.refetch();
    },
  });
  const saveAccountOfferStateMutation = useMutation({
    mutationFn: (row: RewardAccountOfferDTO) =>
      api.saveRewardAccountOfferState({
        offerId: row.offer.id,
        accountId: row.offer.accountId,
        received: 'yes',
        accepted: row.offer.acceptanceRequired ? 'yes' : 'unknown',
        ...(row.offer.acceptanceRequired ? { acceptedAt: isoToday() } : {}),
        activated: row.offer.activationRequired ? 'yes' : 'unknown',
        ...(row.offer.activationRequired ? { activatedAt: isoToday() } : {}),
        payoutStatus: row.state?.payoutStatus ?? 'not_received',
        ...(row.state?.payoutReceivedDate
          ? { payoutReceivedDate: row.state.payoutReceivedDate }
          : {}),
      }),
    onSuccess: () => accountOffers.refetch(),
  });
  const saveForeignEvidenceMutation = useMutation({
    mutationFn: () => {
      const transactionId = Number(foreignEvidenceForm.transactionId);
      if (!Number.isInteger(transactionId) || transactionId <= 0)
        throw new Error('Choose a transaction for the foreign-spend evidence');
      const originalAmountMinor = foreignEvidenceForm.originalAmount.trim()
        ? parseAmountToMinor(foreignEvidenceForm.originalAmount)
        : null;
      if (foreignEvidenceForm.originalAmount.trim() && originalAmountMinor === null)
        throw new Error('Enter a valid original foreign amount');
      const originalCurrency = foreignEvidenceForm.originalCurrency.trim().toUpperCase();
      if (originalAmountMinor !== null && !/^[A-Z]{3}$/.test(originalCurrency))
        throw new Error('Original currency must be a three-letter code');
      return api.saveRewardForeignSpendEvidence({
        transactionId,
        details: {
          status: foreignEvidenceForm.status,
          provenance: foreignEvidenceForm.provenance,
          ...(originalAmountMinor === null ? {} : { originalAmountMinor }),
          ...(originalAmountMinor === null ? {} : { originalCurrency }),
        },
        notes: foreignEvidenceForm.notes.trim() || undefined,
      });
    },
    onSuccess: () => {
      foreignEvidence.refetch();
      previewMutation.mutate();
    },
  });
  const deleteForeignEvidenceMutation = useMutation({
    mutationFn: (transactionId: number) => api.deleteRewardForeignSpendEvidence(transactionId),
    onSuccess: () => {
      foreignEvidence.refetch();
      previewMutation.mutate();
    },
  });
  const saveFxRateMutation = useMutation({
    mutationFn: () => {
      const sourceCurrency = fxRateForm.sourceCurrency.trim().toUpperCase();
      const targetCurrency = fxRateForm.targetCurrency.trim().toUpperCase();
      const numerator = Number(fxRateForm.numerator);
      const denominator = Number(fxRateForm.denominator);
      if (!/^[A-Z]{3}$/.test(sourceCurrency) || !/^[A-Z]{3}$/.test(targetCurrency))
        throw new Error('FX currencies must be three-letter codes');
      if (sourceCurrency === targetCurrency) throw new Error('FX currencies must differ');
      if (!Number.isSafeInteger(numerator) || numerator <= 0)
        throw new Error('FX numerator must be a positive integer');
      if (!Number.isSafeInteger(denominator) || denominator <= 0)
        throw new Error('FX denominator must be a positive integer');
      const id =
        fxRateForm.id.trim() ||
        `fx-${sourceCurrency}-${targetCurrency}-${fxRateForm.effectiveFrom}`.toLowerCase();
      return api.saveRewardFxRateAssumption({
        assumption: {
          id,
          sourceCurrency,
          targetCurrency,
          rate: { numerator, denominator },
          rounding: fxRateForm.rounding,
          effectiveFrom: fxRateForm.effectiveFrom,
          ...(fxRateForm.effectiveTo ? { effectiveTo: fxRateForm.effectiveTo } : {}),
          observedAt: fxRateForm.observedAt,
          provenance: fxRateForm.provenance,
        },
      });
    },
    onSuccess: (row) => {
      setSelectedFxRateRecordId(String(row.recordId));
      fxRateAssumptions.refetch();
    },
  });
  const deleteFxRateMutation = useMutation({
    mutationFn: (recordId: number) => api.deleteRewardFxRateAssumption(recordId),
    onSuccess: () => fxRateAssumptions.refetch(),
  });
  const importStatementMutation = useMutation({
    mutationFn: () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(statementImportJson);
      } catch (error) {
        throw new Error(
          `Statement JSON is invalid: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error('Statement import must be a JSON object');
      return api.importRewardStatement(parsed as Parameters<typeof api.importRewardStatement>[0]);
    },
    onSuccess: (result: RewardStatementImportDTO) => {
      setStatementImportJson('');
      setSelectedStatementPeriodId(String(result.periods[0]?.id ?? ''));
      statementImports.refetch();
      statementPeriods.refetch();
      statementReconciliations.refetch();
    },
  });
  const deleteStatementImportMutation = useMutation({
    mutationFn: (id: number) => api.deleteRewardStatementImport(id),
    onSuccess: () => {
      setSelectedStatementPeriodId('');
      statementImports.refetch();
      statementPeriods.refetch();
      statementReconciliations.refetch();
    },
  });
  const reconcileStatementMutation = useMutation({
    mutationFn: () => {
      if (!selectedStatementPeriodId) throw new Error('Choose a statement period');
      let estimatedUnits: { numerator: number; denominator: number } | undefined;
      if (statementEstimatedUnitsJson.trim()) {
        try {
          const parsed: unknown = JSON.parse(statementEstimatedUnitsJson);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
            throw new Error('Estimated units must be an object');
          estimatedUnits = parsed as { numerator: number; denominator: number };
        } catch (error) {
          throw new Error(
            `Estimated units JSON is invalid: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          );
        }
      }
      return api.reconcileRewardStatement({
        periodId: Number(selectedStatementPeriodId),
        ...(selectedStatementRunId ? { optimizerRunId: Number(selectedStatementRunId) } : {}),
        ...(estimatedUnits ? { estimatedUnits } : {}),
        valueKnown: statementValueKnown,
      });
    },
    onSuccess: () => statementReconciliations.refetch(),
  });
  const customMutation = useMutation({
    mutationFn: () => {
      const baselineRateBps = Math.round(Number(customForm.baselineRate) * 100);
      const capAmountMinor = customForm.capAmount ? parseAmountToMinor(customForm.capAmount) : null;
      return api.createCustomRewardProduct({
        issuer: customForm.issuer.trim(),
        displayName: customForm.displayName.trim(),
        productKind: customForm.productKind,
        effectiveFrom: customForm.effectiveFrom,
        effectiveTo: customForm.effectiveTo || undefined,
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
  const versionMutation = useMutation({
    mutationFn: () =>
      api.createCustomRewardProductVersion(versionForm.productId, {
        displayName: versionForm.displayName.trim(),
        effectiveFrom: versionForm.effectiveFrom,
        effectiveTo: versionForm.effectiveTo || undefined,
        baselineRateBps: Math.round(Number(versionForm.baselineRate) * 100),
        annualFeeMinor: parseAmountToMinor(versionForm.annualFee) ?? 0,
      }),
    onSuccess: () => {
      setVersionForm((current) => ({
        ...current,
        displayName: '',
        effectiveFrom: isoToday(),
        effectiveTo: '',
      }));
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
  const setFact = (productId: string, key: string, value: RewardFactValue | undefined) =>
    setFactsByProduct((current) => {
      const productFacts = { ...(current[productId] ?? {}) };
      if (value === undefined || value === '') delete productFacts[key];
      else productFacts[key] = value;
      return { ...current, [productId]: productFacts };
    });
  const catalogEvidence = useMemo(() => {
    if (!runResult) return [];
    const selectedVersionIds = new Set([
      ...runResult.result.portfolio.perProduct.map((evaluation) => evaluation.productVersionId),
      ...(runResult.result.baselinePortfolio?.perProduct ?? []).map(
        (evaluation) => evaluation.productVersionId,
      ),
    ]);
    return runResult.result.products.flatMap((product) =>
      product.versions
        .filter((version) => selectedVersionIds.has(version.id))
        .map((version) => ({ product, version })),
    );
  }, [runResult]);
  const previewById = useMemo(
    () => new Map((preview?.items ?? []).map((item) => [item.id, item])),
    [preview],
  );
  const redemptionOptions = useMemo(() => {
    const options = new Map<
      string,
      { id: string; label: string; kind: string; value: RewardRatio; cashFloor?: boolean }
    >();
    for (const product of products.data ?? [])
      for (const version of product.versions)
        for (const option of version.redemptionOptions ?? [])
          if (!options.has(option.id)) options.set(option.id, option);
    return [...options.values()].sort((left, right) => left.id.localeCompare(right.id));
  }, [products.data]);
  const transferDestinationCurrencies = useMemo(
    () =>
      [
        ...new Set(
          (products.data ?? []).flatMap((product) =>
            product.versions.flatMap((version) =>
              (version.redemptionOptions ?? [])
                .map((option) => option.transfer?.destinationCurrencyId)
                .filter((id): id is string => Boolean(id)),
            ),
          ),
        ),
      ].sort(),
    [products.data],
  );
  const selectableValuationProfiles = (valuationProfiles.data ?? []).filter(
    (profile) =>
      selectedIds.includes(profile.accountId) &&
      profile.validFrom <= projectionFrom &&
      (!profile.validTo || profile.validTo >= projectionTo),
  );
  useEffect(() => {
    if (
      selectedValuationProfileId &&
      !selectableValuationProfiles.some(
        (profile) => String(profile.id) === selectedValuationProfileId,
      )
    )
      setSelectedValuationProfileId('');
  }, [selectableValuationProfiles, selectedValuationProfileId]);

  return (
    <div className="p-6">
      <PageHeader
        title="Card optimizer"
        subtitle="Map your existing cards, preview eligible purchases, and run an on-demand baseline-cashback comparison."
      />

      <div className="space-y-6">
        <Card title="Map card accounts">
          {queryState(accounts) ??
            queryState(products) ??
            (cardAccounts.length === 0 ? (
              <Empty
                title="No card accounts"
                hint="Add a credit-card or debit-card account under Accounts first."
              />
            ) : (
              <>
                <div className="mb-5 rounded-lg border border-dashed border-slate-300 p-4 dark:border-slate-700">
                  <p className="text-sm font-semibold">Add a custom or legacy card</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Enter the catch-all rate and any cap you remember. User-entered terms are marked
                    provisional and can be versioned later.
                  </p>
                  <div className="mt-3 grid gap-3 md:grid-cols-8">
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
                    <Field label="Card type">
                      <select
                        className={inputClass}
                        value={customForm.productKind}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            productKind: event.target.value as typeof current.productKind,
                          }))
                        }
                      >
                        <option value="credit_card">Credit card</option>
                        <option value="debit_card">Debit card</option>
                      </select>
                    </Field>
                    <Field label="Effective from">
                      <input
                        className={inputClass}
                        type="date"
                        value={customForm.effectiveFrom}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            effectiveFrom: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <Field label="Effective to (optional)">
                      <input
                        className={inputClass}
                        type="date"
                        value={customForm.effectiveTo}
                        onChange={(event) =>
                          setCustomForm((current) => ({
                            ...current,
                            effectiveTo: event.target.value,
                          }))
                        }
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
                {customProducts.length > 0 && (
                  <div className="mb-5 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                    <p className="text-sm font-semibold">Add a future terms version</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Versions cannot overlap. Leave the end date blank for open-ended terms.
                    </p>
                    <div className="mt-3 grid gap-3 md:grid-cols-6">
                      <Field label="Custom card">
                        <select
                          className={inputClass}
                          value={versionForm.productId}
                          onChange={(event) =>
                            setVersionForm((current) => ({
                              ...current,
                              productId: event.target.value,
                            }))
                          }
                        >
                          {customProducts.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.issuer} ·{' '}
                              {product.versions.at(-1)?.displayName ?? product.slug}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Version name">
                        <input
                          className={inputClass}
                          value={versionForm.displayName}
                          onChange={(event) =>
                            setVersionForm((current) => ({
                              ...current,
                              displayName: event.target.value,
                            }))
                          }
                          placeholder="2027 terms"
                        />
                      </Field>
                      <Field label="Effective from">
                        <input
                          className={inputClass}
                          type="date"
                          value={versionForm.effectiveFrom}
                          onChange={(event) =>
                            setVersionForm((current) => ({
                              ...current,
                              effectiveFrom: event.target.value,
                            }))
                          }
                        />
                      </Field>
                      <Field label="Effective to (optional)">
                        <input
                          className={inputClass}
                          type="date"
                          value={versionForm.effectiveTo}
                          onChange={(event) =>
                            setVersionForm((current) => ({
                              ...current,
                              effectiveTo: event.target.value,
                            }))
                          }
                        />
                      </Field>
                      <Field label="Catch-all rate (%)">
                        <input
                          className={inputClass}
                          type="number"
                          min="0"
                          step="0.01"
                          value={versionForm.baselineRate}
                          onChange={(event) =>
                            setVersionForm((current) => ({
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
                          value={versionForm.annualFee}
                          onChange={(event) =>
                            setVersionForm((current) => ({
                              ...current,
                              annualFee: event.target.value,
                            }))
                          }
                        />
                      </Field>
                    </div>
                    <div className="mt-3">
                      <Button
                        disabled={
                          versionMutation.isPending ||
                          !versionForm.productId ||
                          !versionForm.displayName.trim()
                        }
                        onClick={() => versionMutation.mutate()}
                      >
                        {versionMutation.isPending ? 'Adding…' : 'Add terms version'}
                      </Button>
                    </div>
                    {versionMutation.isError && (
                      <p className="mt-2 text-xs text-rose-600">{String(versionMutation.error)}</p>
                    )}
                  </div>
                )}
                <p className="mb-4 text-xs text-slate-500">
                  The starter catalog includes catch-all cards plus partial PayPal Debit and U.S.
                  Bank Cash+ selectable-category templates. Always review issuer terms and your
                  category mapping before relying on a projected result.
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

        <Card title="Reward-category mapping overrides">
          <p className="mb-4 max-w-3xl text-xs text-slate-500">
            Reward categories are separate from editable budget categories. Add a merchant,
            description, MCC, or budget-category exception when issuer treatment differs from the
            automatic mapping. Overrides are saved locally and take precedence when category rules
            are evaluated.
          </p>
          {queryState(categoryOverrides) ?? (
            <>
              <div className="grid gap-3 md:grid-cols-4">
                <Field label="Match scope">
                  <select
                    className={inputClass}
                    value={categoryOverrideForm.scope}
                    onChange={(event) =>
                      setCategoryOverrideForm((current) => ({
                        ...current,
                        scope: event.target.value as RewardCategoryOverrideScope,
                      }))
                    }
                    aria-label="Reward category override scope"
                  >
                    {REWARD_CATEGORY_OVERRIDE_SCOPES.map((scope) => (
                      <option key={scope.value} value={scope.value}>
                        {scope.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Match value">
                  <input
                    className={inputClass}
                    value={categoryOverrideForm.matchValue}
                    onChange={(event) =>
                      setCategoryOverrideForm((current) => ({
                        ...current,
                        matchValue: event.target.value,
                      }))
                    }
                    placeholder={categoryOverrideForm.scope === 'mcc' ? '5411' : 'Whole Foods'}
                    aria-label="Reward category override match value"
                  />
                </Field>
                <Field label="Reward category">
                  <select
                    className={inputClass}
                    value={categoryOverrideForm.rewardCategoryId}
                    onChange={(event) =>
                      setCategoryOverrideForm((current) => ({
                        ...current,
                        rewardCategoryId: event.target.value as RewardCategoryId,
                      }))
                    }
                    aria-label="Reward category override category"
                  >
                    {REWARD_CATEGORIES.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="flex items-end">
                  <Button
                    disabled={
                      saveCategoryOverrideMutation.isPending ||
                      !categoryOverrideForm.matchValue.trim()
                    }
                    onClick={() => saveCategoryOverrideMutation.mutate()}
                  >
                    {saveCategoryOverrideMutation.isPending ? 'Saving…' : 'Save override'}
                  </Button>
                </div>
              </div>
              {saveCategoryOverrideMutation.isError && (
                <p className="mt-2 text-xs text-rose-600">
                  {String(saveCategoryOverrideMutation.error)}
                </p>
              )}
              {categoryOverrides.data?.length ? (
                <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-slate-400">
                        <th className="px-3 py-2">Scope</th>
                        <th>Match</th>
                        <th>Category</th>
                        <th>Confidence</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {categoryOverrides.data.map((override) => (
                        <tr
                          key={override.id}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td className="px-3 py-2 text-slate-500">
                            {REWARD_CATEGORY_OVERRIDE_SCOPES.find(
                              (scope) => scope.value === override.scope,
                            )?.label ?? override.scope}
                          </td>
                          <td className="py-2 font-medium">{override.matchValue}</td>
                          <td className="py-2">{rewardCategoryLabel(override.rewardCategoryId)}</td>
                          <td className="py-2 text-slate-500">
                            {(override.confidenceBps / 100).toFixed(2)}%
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Button
                              variant="danger"
                              disabled={deleteCategoryOverrideMutation.isPending}
                              onClick={() => deleteCategoryOverrideMutation.mutate(override.id)}
                            >
                              Delete
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-500">
                  No overrides yet. Automatic mappings will remain explainable and ambiguous
                  transactions will be held for review.
                </p>
              )}
            </>
          )}
        </Card>

        <Card id="reward-election-setup" title="Effective-dated category elections">
          <p className="mb-4 max-w-3xl text-xs text-slate-500">
            Record the categories selected for a rotating or selectable reward rule. Dates are
            inclusive, and overlapping elections for the same rule key are rejected.
          </p>
          {queryState(categoryElections) ?? (
            <>
              <div className="grid gap-3 md:grid-cols-5">
                <Field label="Election key">
                  <input
                    className={inputClass}
                    value={categoryElectionForm.key}
                    onChange={(event) =>
                      setCategoryElectionForm((current) => ({
                        ...current,
                        key: event.target.value,
                      }))
                    }
                    placeholder="quarterly-bonus"
                    aria-label="Category election key"
                  />
                </Field>
                <Field label="Effective from">
                  <input
                    className={inputClass}
                    type="date"
                    value={categoryElectionForm.effectiveFrom}
                    onChange={(event) =>
                      setCategoryElectionForm((current) => ({
                        ...current,
                        effectiveFrom: event.target.value,
                      }))
                    }
                    aria-label="Category election effective from"
                  />
                </Field>
                <Field label="Effective to (optional)">
                  <input
                    className={inputClass}
                    type="date"
                    value={categoryElectionForm.effectiveTo}
                    onChange={(event) =>
                      setCategoryElectionForm((current) => ({
                        ...current,
                        effectiveTo: event.target.value,
                      }))
                    }
                    aria-label="Category election effective to"
                  />
                </Field>
                <Field label="Max selections">
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    value={categoryElectionForm.maxSelections}
                    onChange={(event) =>
                      setCategoryElectionForm((current) => ({
                        ...current,
                        maxSelections: event.target.value,
                      }))
                    }
                    aria-label="Category election max selections"
                  />
                </Field>
                <div className="flex items-end">
                  <Button
                    disabled={
                      saveCategoryElectionMutation.isPending ||
                      !categoryElectionForm.key.trim() ||
                      categoryElectionForm.categoryIds.length === 0
                    }
                    onClick={() => saveCategoryElectionMutation.mutate()}
                  >
                    {saveCategoryElectionMutation.isPending ? 'Saving…' : 'Save election'}
                  </Button>
                </div>
              </div>
              <div className="mt-3">
                <Field label="Selected categories">
                  <select
                    className={`${inputClass} min-h-28`}
                    multiple
                    value={categoryElectionForm.categoryIds}
                    onChange={(event) =>
                      setCategoryElectionForm((current) => ({
                        ...current,
                        categoryIds: [...event.target.selectedOptions].map(
                          (option) => option.value as RewardCategoryId,
                        ),
                      }))
                    }
                    aria-label="Category election selected categories"
                  >
                    {REWARD_CATEGORIES.filter((category) => category.id !== 'other').map(
                      (category) => (
                        <option key={category.id} value={category.id}>
                          {category.label}
                        </option>
                      ),
                    )}
                  </select>
                </Field>
              </div>
              {saveCategoryElectionMutation.isError && (
                <p className="mt-2 text-xs text-rose-600">
                  {String(saveCategoryElectionMutation.error)}
                </p>
              )}
              {categoryElections.data?.length ? (
                <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-slate-400">
                        <th className="px-3 py-2">Key</th>
                        <th>Dates</th>
                        <th>Categories</th>
                        <th>Max</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {categoryElections.data.map((election) => (
                        <tr
                          key={election.id}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td className="px-3 py-2 font-medium">{election.key}</td>
                          <td className="py-2 text-slate-500">
                            {election.effectiveFrom} → {election.effectiveTo ?? 'open'}
                          </td>
                          <td className="py-2">
                            {election.categoryIds.map(rewardCategoryLabel).join(', ')}
                          </td>
                          <td className="py-2 text-slate-500">{election.maxSelections ?? '—'}</td>
                          <td className="px-3 py-2 text-right">
                            <Button
                              variant="danger"
                              disabled={deleteCategoryElectionMutation.isPending}
                              onClick={() => deleteCategoryElectionMutation.mutate(election.id)}
                            >
                              Delete
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-500">
                  No elections saved. Category-scoped rules will use their fallback until a matching
                  election is provided.
                </p>
              )}
            </>
          )}
        </Card>

        <Card title="Reward valuation profiles">
          <p className="mb-4 max-w-3xl text-xs text-slate-500">
            Save effective-dated assumptions for points or miles. Values are local minor currency
            units per reward unit; for example, one cent per point is
            <code className="mx-1 rounded bg-slate-100 px-1 dark:bg-slate-800">
              {'{"option-id":{"numerator":1,"denominator":1}}'}
            </code>
            . A selected profile is copied into each saved run.
          </p>
          {queryState(valuationProfiles) ?? (
            <>
              <div className="grid gap-3 md:grid-cols-4">
                <Field label="Account">
                  <select
                    className={inputClass}
                    value={valuationProfileForm.accountId || ''}
                    onChange={(event) =>
                      setValuationProfileForm((current) => ({
                        ...current,
                        accountId: Number(event.target.value),
                      }))
                    }
                    aria-label="Valuation profile account"
                  >
                    <option value="">Choose an account</option>
                    {cardAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Effective from">
                  <input
                    className={inputClass}
                    type="date"
                    value={valuationProfileForm.validFrom}
                    onChange={(event) =>
                      setValuationProfileForm((current) => ({
                        ...current,
                        validFrom: event.target.value,
                      }))
                    }
                    aria-label="Valuation profile effective from"
                  />
                </Field>
                <Field label="Effective to (optional)">
                  <input
                    className={inputClass}
                    type="date"
                    value={valuationProfileForm.validTo}
                    onChange={(event) =>
                      setValuationProfileForm((current) => ({
                        ...current,
                        validTo: event.target.value,
                      }))
                    }
                    aria-label="Valuation profile effective to"
                  />
                </Field>
                <div className="flex items-end">
                  <Button
                    disabled={
                      saveValuationProfileMutation.isPending ||
                      valuationProfileForm.accountId === 0 ||
                      !valuationProfileForm.validFrom
                    }
                    onClick={() => saveValuationProfileMutation.mutate()}
                  >
                    {saveValuationProfileMutation.isPending ? 'Savingâ€¦' : 'Save profile'}
                  </Button>
                </div>
              </div>
              <Field label="Valuations JSON">
                <textarea
                  className={`${inputClass} mt-1 min-h-24 font-mono text-xs`}
                  value={valuationProfileForm.valuationsJson}
                  onChange={(event) =>
                    setValuationProfileForm((current) => ({
                      ...current,
                      valuationsJson: event.target.value,
                    }))
                  }
                  aria-label="Reward valuation profile values"
                  spellCheck={false}
                />
              </Field>
              <Field label="Allowed redemption option IDs (optional)">
                <input
                  className={`${inputClass} mt-1 font-mono text-xs`}
                  value={valuationProfileForm.allowedOptionIds}
                  onChange={(event) =>
                    setValuationProfileForm((current) => ({
                      ...current,
                      allowedOptionIds: event.target.value,
                    }))
                  }
                  placeholder="option-a, option-b"
                  aria-label="Allowed redemption options"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Set this to constrain a run to preferred redemptions; leave blank to allow all.
                </p>
              </Field>
              {redemptionOptions.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <p className="font-medium">Known redemption option IDs</p>
                  <ul className="mt-2 space-y-1 text-slate-500">
                    {redemptionOptions.map((option) => (
                      <li key={option.id}>
                        <code>{option.id}</code> â€” {option.label} ({option.kind}), default{' '}
                        {formatRewardRatio(option.value)}
                        {option.cashFloor ? '; cash floor' : ''}
                      </li>
                    ))}
                  </ul>
                  {transferDestinationCurrencies.length > 0 && (
                    <p className="mt-2 text-slate-500">
                      Transfer destination currency IDs:{' '}
                      {transferDestinationCurrencies.map((id) => (
                        <code key={id} className="ml-1">
                          {id}
                        </code>
                      ))}
                    </p>
                  )}
                </div>
              )}
              {saveValuationProfileMutation.isError && (
                <p className="mt-2 text-xs text-rose-600">
                  {String(saveValuationProfileMutation.error)}
                </p>
              )}
              {valuationProfiles.data?.length ? (
                <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-slate-400">
                        <th className="px-3 py-2">Account</th>
                        <th>Dates</th>
                        <th>Values</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {valuationProfiles.data.map((profile) => (
                        <tr
                          key={profile.id}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td className="px-3 py-2 font-medium">
                            {cardAccounts.find((account) => account.id === profile.accountId)
                              ?.name ?? `Account ${profile.accountId}`}
                          </td>
                          <td className="py-2 text-slate-500">
                            {profile.validFrom} â†’ {profile.validTo ?? 'open'}
                          </td>
                          <td className="max-w-sm truncate py-2 text-xs text-slate-500">
                            {Object.entries(profile.valuations)
                              .map(([key, value]) => `${key}: ${formatRewardRatio(value)}`)
                              .join('; ') || 'Catalog defaults'}
                            {profile.allowedRedemptionOptionIds?.length
                              ? `; allowed: ${profile.allowedRedemptionOptionIds.join(', ')}`
                              : ''}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Button
                              variant="danger"
                              disabled={deleteValuationProfileMutation.isPending}
                              onClick={() => deleteValuationProfileMutation.mutate(profile.id)}
                            >
                              Delete
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-500">
                  No valuation profiles saved. Runs will use catalog redemption values.
                </p>
              )}
            </>
          )}
        </Card>

        <Card title="Relationship and account-specific rewards">
          <p className="text-sm text-slate-500">
            Relationship balances and offer details stay on this device. Including a relationship is
            a scenario assumption, not a recommendation to move money or increase assets.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-4">
            <Field label="Relationship program">
              <select
                className={inputClass}
                value={relationshipForm.programId}
                onChange={(event) => {
                  const program = (relationshipPrograms.data ?? []).find(
                    (candidate) => candidate.programId === event.target.value,
                  );
                  setRelationshipForm((current) => ({
                    ...current,
                    programId: event.target.value,
                    tierId: program?.tiers[0]?.id ?? '',
                  }));
                }}
              >
                <option value="">Choose a program</option>
                {(relationshipPrograms.data ?? []).map((program) => (
                  <option key={program.id} value={program.programId}>
                    {program.displayName} · {program.effectiveFrom}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Evidence method">
              <select
                className={inputClass}
                value={relationshipForm.evidenceMode}
                onChange={(event) =>
                  setRelationshipForm((current) => ({
                    ...current,
                    evidenceMode: event.target.value as RewardRelationshipProfile['evidenceMode'],
                  }))
                }
              >
                <option value="issuer_reported_tier">Issuer-reported tier</option>
                <option value="manual_balance">Manual balance</option>
                <option value="linked_accounts">Linked accounts</option>
              </select>
            </Field>
            {relationshipForm.evidenceMode === 'issuer_reported_tier' && (
              <Field label="Reported tier">
                <select
                  className={inputClass}
                  value={relationshipForm.tierId}
                  onChange={(event) =>
                    setRelationshipForm((current) => ({ ...current, tierId: event.target.value }))
                  }
                >
                  {(relationshipPrograms.data ?? [])
                    .filter((program) => program.programId === relationshipForm.programId)
                    .flatMap((program) => program.tiers)
                    .map((tier) => (
                      <option key={tier.id} value={tier.id}>
                        {tier.label}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            {relationshipForm.evidenceMode === 'manual_balance' && (
              <Field label="Qualifying balance ($)">
                <input
                  className={inputClass}
                  value={relationshipForm.manualBalance}
                  onChange={(event) =>
                    setRelationshipForm((current) => ({
                      ...current,
                      manualBalance: event.target.value,
                    }))
                  }
                />
              </Field>
            )}
            <Field label="Measurement date">
              <input
                className={inputClass}
                type="date"
                value={relationshipForm.measurementDate}
                onChange={(event) =>
                  setRelationshipForm((current) => ({
                    ...current,
                    measurementDate: event.target.value,
                  }))
                }
              />
            </Field>
          </div>
          {relationshipForm.evidenceMode === 'linked_accounts' && (
            <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <p className="text-xs font-medium">Choose only accounts included by issuer terms</p>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {(accounts.data ?? [])
                  .filter((account) => !cardAccounts.some((card) => card.id === account.id))
                  .map((account) => (
                    <label key={account.id} className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={relationshipForm.linkedAccountIds.includes(account.id)}
                        onChange={() =>
                          setRelationshipForm((current) => ({
                            ...current,
                            linkedAccountIds: current.linkedAccountIds.includes(account.id)
                              ? current.linkedAccountIds.filter((id) => id !== account.id)
                              : [...current.linkedAccountIds, account.id],
                          }))
                        }
                      />
                      {account.name}
                    </label>
                  ))}
              </div>
              <Field label='Balances JSON, for example {"12":"25000.00"}'>
                <textarea
                  className={inputClass}
                  value={relationshipForm.linkedBalancesJson}
                  onChange={(event) =>
                    setRelationshipForm((current) => ({
                      ...current,
                      linkedBalancesJson: event.target.value,
                    }))
                  }
                />
              </Field>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              disabled={saveRelationshipProfileMutation.isPending || !relationshipForm.programId}
              onClick={() => saveRelationshipProfileMutation.mutate()}
            >
              Save relationship evidence
            </Button>
            <select
              className={inputClass}
              value={selectedRelationshipProfileId}
              onChange={(event) => setSelectedRelationshipProfileId(event.target.value)}
              aria-label="Relationship profile for optimizer run"
            >
              <option value="">No relationship profile</option>
              {(relationshipProfiles.data ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.profile.programId} · {row.profile.evidenceMode} · {row.profile.effectiveFrom}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={maintainRelationship}
                onChange={(event) => setMaintainRelationship(event.target.checked)}
              />
              Maintain this relationship in the comparison scenario
            </label>
          </div>
          {saveRelationshipProfileMutation.isError && (
            <p className="mt-2 text-xs text-rose-600">
              {String(saveRelationshipProfileMutation.error)}
            </p>
          )}
          <details className="mt-4 rounded-lg border border-dashed border-slate-300 p-3 dark:border-slate-700">
            <summary className="cursor-pointer text-sm font-medium">
              Advanced local terms entry
            </summary>
            <p className="mt-2 text-xs text-slate-500">
              Add a validated relationship-program version, immutable account terms record, or
              targeted/retention offer as JSON. User-supplied provenance remains visible in results.
            </p>
            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              <Field label="Relationship program JSON">
                <textarea
                  className={inputClass}
                  value={relationshipProgramJson}
                  onChange={(event) => setRelationshipProgramJson(event.target.value)}
                />
                <Button
                  disabled={!relationshipProgramJson || createRelationshipProgramMutation.isPending}
                  onClick={() => createRelationshipProgramMutation.mutate()}
                >
                  Add program terms
                </Button>
              </Field>
              <Field label="Account terms JSON">
                <textarea
                  className={inputClass}
                  value={accountTermsJson}
                  onChange={(event) => setAccountTermsJson(event.target.value)}
                />
                <Button
                  disabled={!accountTermsJson || createAccountTermsMutation.isPending}
                  onClick={() => createAccountTermsMutation.mutate()}
                >
                  Add immutable terms
                </Button>
              </Field>
              <Field label="Targeted or retention offer JSON">
                <textarea
                  className={inputClass}
                  value={accountOfferJson}
                  onChange={(event) => setAccountOfferJson(event.target.value)}
                />
                <Button
                  disabled={!accountOfferJson || createAccountOfferMutation.isPending}
                  onClick={() => createAccountOfferMutation.mutate()}
                >
                  Add offer
                </Button>
              </Field>
            </div>
          </details>
          {(accountTerms.data ?? []).length > 0 && (
            <p className="mt-3 text-xs text-slate-500">
              Account terms:{' '}
              {accountTerms.data!.map((record) => `${record.id} (${record.provenance})`).join(', ')}
            </p>
          )}
          {(accountOffers.data ?? []).length > 0 && (
            <div className="mt-3 space-y-2">
              {accountOffers.data!.map((row) => (
                <label
                  key={row.offer.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={selectedAccountOfferIds.includes(row.offer.id)}
                    onChange={() =>
                      setSelectedAccountOfferIds((current) =>
                        current.includes(row.offer.id)
                          ? current.filter((id) => id !== row.offer.id)
                          : [...current, row.offer.id],
                      )
                    }
                  />
                  <span className="font-medium">{row.offer.label}</span>
                  <span>{row.offer.kind.replaceAll('_', ' ')}</span>
                  <span>
                    State: {row.state?.received === 'yes' ? 'confirmed received' : 'unconfirmed'}
                  </span>
                  <span>Provenance: {row.offer.provenance.replaceAll('_', ' ')}</span>
                  <button
                    type="button"
                    className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                    onClick={() => saveAccountOfferStateMutation.mutate(row)}
                  >
                    confirm receipt / activation
                  </button>
                </label>
              ))}
            </div>
          )}
        </Card>

        <Card title="Foreign spend and exchange rates">
          <div data-testid="reward-foreign-workflow">
            <p className="text-sm text-slate-500">
              Keep the posted ledger amount as the source of truth. Add optional issuer/import
              evidence for the original foreign amount, then save a dated local FX assumption. No
              exchange-rate service is contacted, and these assumptions are captured in saved runs.
            </p>
            <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <p className="text-sm font-semibold">Transaction evidence</p>
              <div className="mt-3 grid gap-3 md:grid-cols-6">
                <Field label="Transaction">
                  <select
                    className={inputClass}
                    value={foreignEvidenceForm.transactionId}
                    onChange={(event) =>
                      setForeignEvidenceForm((current) => ({
                        ...current,
                        transactionId: event.target.value,
                      }))
                    }
                    aria-label="Foreign transaction evidence"
                  >
                    <option value="">Choose a preview row</option>
                    {(preview?.items ?? []).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id} · {item.date} · {item.description || 'Untitled'}
                      </option>
                    ))}
                    {(foreignEvidence.data ?? [])
                      .filter(
                        (row) =>
                          !(preview?.items ?? []).some(
                            (item) => item.id === String(row.transactionId),
                          ),
                      )
                      .map((row) => (
                        <option key={row.transactionId} value={row.transactionId}>
                          {row.transactionId} · saved evidence
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Settlement status">
                  <select
                    className={inputClass}
                    value={foreignEvidenceForm.status}
                    onChange={(event) =>
                      setForeignEvidenceForm((current) => ({
                        ...current,
                        status: event.target.value as RewardForeignTransactionStatus,
                      }))
                    }
                  >
                    <option value="foreign">Foreign</option>
                    <option value="domestic">Domestic</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </Field>
                <Field label="Evidence source">
                  <select
                    className={inputClass}
                    value={foreignEvidenceForm.provenance}
                    onChange={(event) =>
                      setForeignEvidenceForm((current) => ({
                        ...current,
                        provenance: event.target.value as RewardForeignTransactionProvenance,
                      }))
                    }
                  >
                    <option value="user_supplied">User supplied</option>
                    <option value="imported">Imported</option>
                    <option value="issuer_settlement">Issuer settlement</option>
                  </select>
                </Field>
                <Field label="Original amount">
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    value={foreignEvidenceForm.originalAmount}
                    onChange={(event) =>
                      setForeignEvidenceForm((current) => ({
                        ...current,
                        originalAmount: event.target.value,
                      }))
                    }
                    placeholder="e.g. 42.00"
                  />
                </Field>
                <Field label="Original currency">
                  <input
                    className={inputClass}
                    value={foreignEvidenceForm.originalCurrency}
                    onChange={(event) =>
                      setForeignEvidenceForm((current) => ({
                        ...current,
                        originalCurrency: event.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="EUR"
                    maxLength={3}
                  />
                </Field>
                <Field label="Notes">
                  <input
                    className={inputClass}
                    value={foreignEvidenceForm.notes}
                    onChange={(event) =>
                      setForeignEvidenceForm((current) => ({
                        ...current,
                        notes: event.target.value,
                      }))
                    }
                    placeholder="Statement evidence"
                  />
                </Field>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  testId="save-foreign-evidence"
                  disabled={
                    saveForeignEvidenceMutation.isPending || !foreignEvidenceForm.transactionId
                  }
                  onClick={() => saveForeignEvidenceMutation.mutate()}
                >
                  {saveForeignEvidenceMutation.isPending ? 'Saving…' : 'Save transaction evidence'}
                </Button>
                <span className="text-xs text-slate-500">
                  Amounts use the transaction sign; refunds should remain negative.
                </span>
              </div>
              {saveForeignEvidenceMutation.isError && (
                <p className="mt-2 text-xs text-rose-600">
                  {String(saveForeignEvidenceMutation.error)}
                </p>
              )}
              {(foreignEvidence.data ?? []).length > 0 && (
                <div className="mt-3 space-y-2 text-xs">
                  {foreignEvidence.data!.map((row) => (
                    <div
                      key={row.transactionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2 dark:border-slate-700"
                    >
                      <span>
                        Transaction {row.transactionId}: {row.details.status};{' '}
                        {row.details.originalAmountMinor !== undefined
                          ? `${row.details.originalAmountMinor} ${row.details.originalCurrency}`
                          : 'no original amount'}{' '}
                        ({row.details.provenance.replaceAll('_', ' ')})
                        {row.notes ? ` · ${row.notes}` : ''}
                      </span>
                      <button
                        type="button"
                        className="text-rose-600 hover:underline dark:text-rose-400"
                        disabled={deleteForeignEvidenceMutation.isPending}
                        onClick={() => deleteForeignEvidenceMutation.mutate(row.transactionId)}
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <p className="text-sm font-semibold">Local FX rate assumption</p>
              <div className="mt-3 grid gap-3 md:grid-cols-5">
                <Field label="Source currency">
                  <input
                    className={inputClass}
                    value={fxRateForm.sourceCurrency}
                    onChange={(event) =>
                      setFxRateForm((current) => ({
                        ...current,
                        sourceCurrency: event.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="EUR"
                    maxLength={3}
                  />
                </Field>
                <Field label="Target currency">
                  <input
                    className={inputClass}
                    value={fxRateForm.targetCurrency}
                    onChange={(event) =>
                      setFxRateForm((current) => ({
                        ...current,
                        targetCurrency: event.target.value.toUpperCase(),
                      }))
                    }
                    maxLength={3}
                  />
                </Field>
                <Field label="Rate numerator">
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    step="1"
                    value={fxRateForm.numerator}
                    onChange={(event) =>
                      setFxRateForm((current) => ({ ...current, numerator: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Rate denominator">
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    step="1"
                    value={fxRateForm.denominator}
                    onChange={(event) =>
                      setFxRateForm((current) => ({ ...current, denominator: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Rounding">
                  <select
                    className={inputClass}
                    value={fxRateForm.rounding}
                    onChange={(event) =>
                      setFxRateForm((current) => ({
                        ...current,
                        rounding: event.target.value as RewardRoundingMode,
                      }))
                    }
                  >
                    <option value="nearest">Nearest</option>
                    <option value="floor">Floor</option>
                    <option value="ceil">Ceil</option>
                  </select>
                </Field>
                <Field label="Effective from">
                  <input
                    className={inputClass}
                    type="date"
                    value={fxRateForm.effectiveFrom}
                    onChange={(event) =>
                      setFxRateForm((current) => ({
                        ...current,
                        effectiveFrom: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Effective to (optional)">
                  <input
                    className={inputClass}
                    type="date"
                    value={fxRateForm.effectiveTo}
                    onChange={(event) =>
                      setFxRateForm((current) => ({ ...current, effectiveTo: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Observed date">
                  <input
                    className={inputClass}
                    type="date"
                    value={fxRateForm.observedAt}
                    onChange={(event) =>
                      setFxRateForm((current) => ({ ...current, observedAt: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Assumption ID (optional)">
                  <input
                    className={inputClass}
                    value={fxRateForm.id}
                    onChange={(event) =>
                      setFxRateForm((current) => ({ ...current, id: event.target.value }))
                    }
                    placeholder="Auto-generated"
                  />
                </Field>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  testId="save-fx-assumption"
                  disabled={saveFxRateMutation.isPending || !fxRateForm.sourceCurrency}
                  onClick={() => saveFxRateMutation.mutate()}
                >
                  {saveFxRateMutation.isPending ? 'Saving…' : 'Save FX assumption'}
                </Button>
                <span className="text-xs text-slate-500">
                  Rate means target minor units per source minor unit, stored as an exact ratio.
                </span>
              </div>
              <div className="mt-3 max-w-md">
                <Field label="FX assumption for the next run (optional)">
                  <select
                    className={inputClass}
                    value={selectedFxRateRecordId}
                    onChange={(event) => setSelectedFxRateRecordId(event.target.value)}
                    aria-label="FX assumption for optimizer run"
                  >
                    <option value="">Use all dated assumptions</option>
                    {(fxRateAssumptions.data ?? []).map((row) => (
                      <option key={row.recordId} value={row.recordId}>
                        {row.assumption.sourceCurrency} → {row.assumption.targetCurrency} ·{' '}
                        {formatUnitRatio(row.assumption.rate)} · {row.assumption.effectiveFrom}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {saveFxRateMutation.isError && (
                <p className="mt-2 text-xs text-rose-600">{String(saveFxRateMutation.error)}</p>
              )}
              {(fxRateAssumptions.data ?? []).length > 0 && (
                <div className="mt-3 space-y-2 text-xs">
                  {fxRateAssumptions.data!.map((row) => (
                    <div
                      key={row.recordId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2 dark:border-slate-700"
                    >
                      <span>
                        {row.assumption.sourceCurrency} → {row.assumption.targetCurrency}:{' '}
                        {formatUnitRatio(row.assumption.rate)}; effective{' '}
                        {row.assumption.effectiveFrom}
                        {row.assumption.effectiveTo ? ` through ${row.assumption.effectiveTo}` : ''}
                        ; {row.assumption.rounding} rounding
                      </span>
                      <button
                        type="button"
                        className="text-rose-600 hover:underline dark:text-rose-400"
                        disabled={deleteFxRateMutation.isPending}
                        onClick={() => deleteFxRateMutation.mutate(row.recordId)}
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>

        <Card title="Renewal decision analysis">
          <div data-testid="reward-renewal-workflow">
            <p className="text-sm text-slate-500">
              Compare keeping the current card, downgrading, or closing it over one fixed horizon.
              Private account facts are saved with the result; unknown alternative terms remain
              provisional. This is scenario analysis only and does not predict approval,
              eligibility, credit-score impact, tax treatment, or whether you should close an
              account.
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-4">
              <Field label="Card account">
                <select
                  className={inputClass}
                  value={renewalForm.accountId || ''}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      accountId: Number(event.target.value),
                    }))
                  }
                  aria-label="Renewal card account"
                >
                  <option value="">Choose a card</option>
                  {cardAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({account.currency})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Horizon from">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.horizonFrom}
                  onChange={(event) =>
                    setRenewalForm((current) => ({ ...current, horizonFrom: event.target.value }))
                  }
                />
              </Field>
              <Field label="Horizon to">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.horizonTo}
                  onChange={(event) =>
                    setRenewalForm((current) => ({ ...current, horizonTo: event.target.value }))
                  }
                />
              </Field>
              <Field label="Card anniversary">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.anniversaryDate}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      anniversaryDate: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field label="Next fee evidence">
                <select
                  className={inputClass}
                  value={renewalForm.feeStatus}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      feeStatus: event.target.value as RewardRenewalEvidenceStatus,
                    }))
                  }
                >
                  <option value="known">Known</option>
                  <option value="unknown">Unknown</option>
                  <option value="none">None</option>
                </select>
              </Field>
              <Field label="Next fee date">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.nextFeeDate}
                  onChange={(event) =>
                    setRenewalForm((current) => ({ ...current, nextFeeDate: event.target.value }))
                  }
                />
              </Field>
              <Field label={`Next fee (${renewalCurrency})`}>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={renewalForm.nextFeeAmount}
                  onChange={(event) =>
                    setRenewalForm((current) => ({ ...current, nextFeeAmount: event.target.value }))
                  }
                  placeholder="95.00"
                />
              </Field>
              <Field label="Retention credit evidence">
                <select
                  className={inputClass}
                  value={renewalForm.retentionCreditStatus}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      retentionCreditStatus: event.target.value as RewardRenewalEvidenceStatus,
                    }))
                  }
                >
                  <option value="known">Known</option>
                  <option value="unknown">Unknown</option>
                  <option value="none">None</option>
                </select>
              </Field>
              <Field label={`Retention credit (${renewalCurrency})`}>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={renewalForm.retentionCreditAmount}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      retentionCreditAmount: event.target.value,
                    }))
                  }
                  placeholder="0.00"
                />
              </Field>
              <Field label="Credit date">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.retentionCreditDate}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      retentionCreditDate: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field label="Forfeiture evidence">
                <select
                  className={inputClass}
                  value={renewalForm.forfeitureStatus}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      forfeitureStatus: event.target.value as RewardRenewalEvidenceStatus,
                    }))
                  }
                >
                  <option value="known">Known</option>
                  <option value="unknown">Unknown</option>
                  <option value="none">None</option>
                </select>
              </Field>
              <Field label={`Forfeiture (${renewalCurrency})`}>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={renewalForm.forfeitureAmount}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      forfeitureAmount: event.target.value,
                    }))
                  }
                  placeholder="0.00"
                />
              </Field>
              <Field label="Forfeiture date">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.forfeitureDate}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      forfeitureDate: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field label="Downgrade product">
                <select
                  className={inputClass}
                  value={renewalForm.downgradeProductId}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      downgradeProductId: event.target.value,
                    }))
                  }
                  aria-label="Renewal downgrade product"
                >
                  <option value="">Choose a product</option>
                  {(products.data ?? [])
                    .filter(
                      (product) =>
                        product.productKind ===
                        (cardAccounts.find((account) => account.id === renewalForm.accountId)
                          ?.type === 'debit_card'
                          ? 'debit_card'
                          : 'credit_card'),
                    )
                    .map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.issuer} · {product.versions[0]?.displayName ?? product.slug}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Downgrade switch date">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.downgradeSwitchDate}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      downgradeSwitchDate: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field label="Close date">
                <input
                  className={inputClass}
                  type="date"
                  value={renewalForm.closeSwitchDate}
                  onChange={(event) =>
                    setRenewalForm((current) => ({
                      ...current,
                      closeSwitchDate: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field label="Saved label">
                <input
                  className={inputClass}
                  value={renewalForm.label}
                  onChange={(event) =>
                    setRenewalForm((current) => ({ ...current, label: event.target.value }))
                  }
                  placeholder="August renewal review"
                />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button
                testId="run-renewal-analysis"
                disabled={
                  runRenewalMutation.isPending ||
                  !renewalForm.accountId ||
                  !renewalForm.downgradeProductId
                }
                onClick={() => runRenewalMutation.mutate()}
              >
                {runRenewalMutation.isPending ? 'Analyzing…' : 'Run renewal analysis'}
              </Button>
              <span className="text-xs text-slate-500">
                Alternatives without exact fee, credit, forfeiture, or switch-date evidence are
                marked provisional.
              </span>
            </div>
            {runRenewalMutation.isError && (
              <p className="mt-2 text-xs text-rose-600">{String(runRenewalMutation.error)}</p>
            )}
            {renewalResult && (
              <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table
                  className="min-w-full text-left text-sm"
                  aria-label="Renewal scenario comparison"
                >
                  <caption className="p-3 text-left text-xs text-slate-500">
                    {renewalResult.result.status} · horizon {renewalResult.result.horizon.from}{' '}
                    through {renewalResult.result.horizon.to}
                  </caption>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60">
                    <tr>
                      <th scope="col" className="px-3 py-2">
                        Scenario
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Gross rewards
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Fees
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Credits
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Forfeiture
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Net delta
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Status / assumptions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {renewalResult.result.scenarios.map((scenario) => (
                      <tr
                        key={scenario.id}
                        className="border-t border-slate-100 dark:border-slate-800"
                      >
                        <th scope="row" className="px-3 py-2 font-medium">
                          {scenario.label}
                          {scenario.id === renewalResult.result.baselineScenarioId
                            ? ' (baseline)'
                            : ''}
                        </th>
                        <td className="px-3 py-2">
                          {formatCurrency(scenario.grossRewardMinor, renewalCurrency)}
                        </td>
                        <td className="px-3 py-2">
                          {formatCurrency(scenario.feeMinor, renewalCurrency)}
                        </td>
                        <td className="px-3 py-2">
                          {formatCurrency(scenario.creditMinor, renewalCurrency)}
                        </td>
                        <td className="px-3 py-2">
                          {formatCurrency(scenario.forfeitureMinor, renewalCurrency)}
                        </td>
                        <td className="px-3 py-2 font-medium">
                          {formatCurrency(scenario.netDeltaMinor, renewalCurrency)}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <span>{scenario.status}</span>
                          {scenario.assumptions.length > 0 && (
                            <ul className="mt-1 list-disc pl-4 text-slate-500">
                              {scenario.assumptions.map((assumption) => (
                                <li key={assumption}>{assumption}</li>
                              ))}
                            </ul>
                          )}
                          {scenario.warnings.length > 0 && (
                            <ul className="mt-1 list-disc pl-4 text-amber-600">
                              {scenario.warnings.map((warning) => (
                                <li key={`${warning.code}-${warning.message}`}>
                                  {warning.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(renewalPlans.data ?? []).length > 0 && (
              <div className="mt-5">
                <p className="text-sm font-semibold">Saved renewal analyses</p>
                <div className="mt-2 space-y-2">
                  {(renewalPlans.data ?? []).slice(0, 5).map((plan) => (
                    <div
                      key={plan.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2 text-xs dark:border-slate-700"
                    >
                      <span>
                        #{plan.id} {plan.label || 'Untitled'} · {plan.result.status} ·{' '}
                        {plan.createdAt}
                      </span>
                      <Button
                        variant="ghost"
                        disabled={rerunRenewalMutation.isPending}
                        onClick={() => rerunRenewalMutation.mutate(plan.id)}
                      >
                        Re-run snapshot
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card id="reward-readiness-setup" title="Reward-readiness inputs">
          <p className="text-sm text-slate-500">
            Cap notices use the same local evaluator state as reward runs. They surface the cap
            period, the evidence date, and the remaining input to review; they do not recommend
            changing spending or opening, closing, or moving a card.
          </p>
          {(rewardAlerts.data ?? []).filter(
            (alert) => alert.kind === 'reward-cap-near' || alert.kind === 'reward-cap-reached',
          ).length > 0 ? (
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="min-w-full text-left text-sm" aria-label="Reward cap readiness">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Card / cap
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Evidence
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Input to review
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(rewardAlerts.data ?? [])
                    .filter(
                      (alert) =>
                        alert.kind === 'reward-cap-near' || alert.kind === 'reward-cap-reached',
                    )
                    .map((alert) => (
                      <tr
                        key={alert.id}
                        className="border-t border-slate-100 dark:border-slate-800"
                      >
                        <th scope="row" className="px-3 py-2 font-medium">
                          {alert.title}
                        </th>
                        <td className="px-3 py-2">
                          {alert.kind === 'reward-cap-reached' ? 'Reached' : 'Near'}
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {alert.evidenceDate ?? 'Unknown'}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-500">{alert.reason}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500">
              No complete evaluator-backed cap state currently crosses your saved threshold.
            </p>
          )}
        </Card>

        <Card title="Issuer reward statements">
          <div data-testid="reward-statement-workflow">
            <p className="text-sm text-slate-500">
              Import a normalized, adapter-neutral statement without changing catalog terms or saved
              optimizer runs. Raw rows stay on this device for audit. Unknown currencies and line
              kinds must be marked <code>unmapped</code> or <code>ambiguous</code>.
            </p>
            <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <Field label="Normalized statement JSON">
                <textarea
                  className={`${inputClass} min-h-52 font-mono text-xs`}
                  value={statementImportJson}
                  onChange={(event) => setStatementImportJson(event.target.value)}
                  placeholder={
                    '{\n  "importKey": "issuer:file:period",\n  "issuer": "Example issuer",\n  "accountId": 1,\n  "rawRows": [],\n  "periods": [],\n  "lines": []\n}'
                  }
                  aria-label="Normalized reward statement JSON"
                />
              </Field>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  testId="import-reward-statement"
                  disabled={importStatementMutation.isPending || !statementImportJson.trim()}
                  onClick={() => importStatementMutation.mutate()}
                >
                  {importStatementMutation.isPending ? 'Importingâ€¦' : 'Import statement'}
                </Button>
                <span className="text-xs text-slate-500">
                  Reusing the same import key is a no-op and does not overwrite the original rows.
                </span>
              </div>
              {importStatementMutation.isError && (
                <p className="mt-2 text-xs text-rose-600">
                  {String(importStatementMutation.error)}
                </p>
              )}
            </div>

            {(statementPeriods.data ?? []).length > 0 && (
              <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-sm font-semibold">Reconcile against an immutable estimate</p>
                <div className="mt-3 grid gap-3 md:grid-cols-4">
                  <Field label="Statement period">
                    <select
                      className={inputClass}
                      value={selectedStatementPeriodId}
                      onChange={(event) => setSelectedStatementPeriodId(event.target.value)}
                      aria-label="Statement period for reconciliation"
                    >
                      <option value="">Choose a period</option>
                      {(statementPeriods.data ?? []).map((period) => (
                        <option key={period.id} value={period.id}>
                          {period.issuer} Â· {period.periodKey} Â· {period.status}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Saved optimizer estimate (optional)">
                    <select
                      className={inputClass}
                      value={selectedStatementRunId}
                      onChange={(event) => setSelectedStatementRunId(event.target.value)}
                      aria-label="Saved optimizer estimate for reconciliation"
                    >
                      <option value="">No saved estimate</option>
                      {(runs.data ?? []).map((run) => (
                        <option key={run.id} value={run.id}>
                          #{run.id} Â· {run.observationFrom}â€“{run.observationTo}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Estimated units JSON (optional)">
                    <input
                      className={`${inputClass} font-mono text-xs`}
                      value={statementEstimatedUnitsJson}
                      onChange={(event) => setStatementEstimatedUnitsJson(event.target.value)}
                      placeholder='{"numerator": 100, "denominator": 1}'
                      aria-label="Estimated reward units JSON"
                    />
                  </Field>
                  <label className="flex items-center gap-2 pt-6 text-sm">
                    <input
                      type="checkbox"
                      checked={statementValueKnown}
                      onChange={(event) => setStatementValueKnown(event.target.checked)}
                    />
                    Redemption value is known
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button
                    testId="reconcile-reward-statement"
                    disabled={reconcileStatementMutation.isPending || !selectedStatementPeriodId}
                    onClick={() => reconcileStatementMutation.mutate()}
                  >
                    {reconcileStatementMutation.isPending
                      ? 'Reconcilingâ€¦'
                      : 'Reconcile statement'}
                  </Button>
                  <span className="text-xs text-slate-500">
                    Units and value variance are reported separately; unknown value never becomes a
                    synthetic cash difference.
                  </span>
                </div>
                {reconcileStatementMutation.isError && (
                  <p className="mt-2 text-xs text-rose-600">
                    {String(reconcileStatementMutation.error)}
                  </p>
                )}
              </div>
            )}

            {(statementImports.data ?? []).length > 0 && (
              <div className="mt-4 space-y-2 text-xs">
                {statementImports.data!.map((statement) => (
                  <div
                    key={statement.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2 dark:border-slate-700"
                  >
                    <span>
                      {statement.issuer} Â· {statement.importKey} Â· {statement.rowCount} raw row
                      {statement.rowCount === 1 ? '' : 's'} Â· {statement.periods.length} period
                      {statement.periods.length === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      className="text-rose-600 hover:underline dark:text-rose-400"
                      disabled={deleteStatementImportMutation.isPending}
                      onClick={() => deleteStatementImportMutation.mutate(statement.id)}
                    >
                      Delete import
                    </button>
                  </div>
                ))}
              </div>
            )}

            {(statementReconciliations.data ?? []).length > 0 && (
              <div className="mt-4 space-y-2 text-xs">
                <p className="font-semibold">Reconciliation history</p>
                {statementReconciliations.data!.slice(0, 10).map((reconciliation) => (
                  <div
                    key={reconciliation.id}
                    className="rounded border border-slate-200 p-2 dark:border-slate-700"
                  >
                    <span className="font-medium">{reconciliation.status}</span>
                    <span className="ml-2 text-slate-500">
                      {reconciliation.result.reasons.length > 0
                        ? reconciliation.result.reasons.join(', ')
                        : 'No variance reasons'}
                    </span>
                    {reconciliation.result.unitVariance && (
                      <span className="ml-2">
                        Unit variance {formatUnitRatio(reconciliation.result.unitVariance)}
                      </span>
                    )}
                    {reconciliation.result.valueVarianceMinor !== undefined && (
                      <span className="ml-2">
                        Value variance {formatCurrency(reconciliation.result.valueVarianceMinor)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card title="Run a baseline optimizer">
          <div className="mb-5 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <span className="font-medium">Spend source</span>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={spendMode === 'historical'}
                  onChange={() => setSpendMode('historical')}
                />{' '}
                Historical ledger
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={spendMode === 'prospective'}
                  onChange={() => setSpendMode('prospective')}
                />{' '}
                Prospective scenario
              </label>
            </div>
            {spendMode === 'prospective' && (
              <div className="mt-4" data-testid="prospective-planning">
                <p className="text-xs text-slate-500">
                  Future items are generated only from the selected budgets and recurring sources;
                  historical ledger rows are not mixed into this scenario. Uncertain categories
                  remain provisional and receive a sensitivity range in the result.
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-4">
                  <Field label="Scenario inflation (%)">
                    <input
                      className={inputClass}
                      type="number"
                      min="-100"
                      max="10000"
                      step="0.1"
                      value={projectionInflation}
                      onChange={(event) => setProjectionInflation(event.target.value)}
                      aria-label="Scenario inflation percent"
                    />
                  </Field>
                  <div className="md:col-span-3 flex items-end">
                    <button
                      type="button"
                      className="rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      onClick={() => projectionMutation.mutate()}
                      disabled={projectionMutation.isPending || selectedIds.length === 0}
                      data-testid="build-prospective-projection"
                    >
                      {projectionMutation.isPending ? 'Building…' : 'Build prospective projection'}
                    </button>
                  </div>
                </div>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">
                      Budget sources
                    </p>
                    <div className="max-h-36 space-y-1 overflow-auto">
                      {projectionBudgets.length === 0 && (
                        <p className="text-xs text-slate-500">
                          No budgets in the projection range.
                        </p>
                      )}
                      {projectionBudgets.map((budget) => (
                        <label key={budget.sourceId} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={selectedProjectionBudgetIds.includes(budget.sourceId)}
                            onChange={() =>
                              setSelectedProjectionBudgetIds((current) =>
                                current.includes(budget.sourceId)
                                  ? current.filter((id) => id !== budget.sourceId)
                                  : [...current, budget.sourceId],
                              )
                            }
                          />
                          <span>
                            {budget.categoryName} · {budget.month} · {formatCurrency(budget.amount)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">
                      Recurring sources
                    </p>
                    <p className="mb-2 text-[11px] text-slate-500">
                      Expense series start selected; income/credit series remain available as
                      explicit signed credits.
                    </p>
                    <div className="max-h-36 space-y-1 overflow-auto">
                      {projectionRecurring.length === 0 && (
                        <p className="text-xs text-slate-500">No recurring sources detected.</p>
                      )}
                      {projectionRecurring.map((row) => (
                        <label key={row.merchant} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={selectedProjectionRecurringIds.includes(row.merchant)}
                            onChange={() =>
                              setSelectedProjectionRecurringIds((current) =>
                                current.includes(row.merchant)
                                  ? current.filter((id) => id !== row.merchant)
                                  : [...current, row.merchant],
                              )
                            }
                          />
                          <span>
                            {row.merchant} · {row.cadence} · {formatCurrency(-row.typicalAmount)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                {projectionResult && (
                  <div className="mt-4 rounded border border-emerald-200 bg-emerald-50/60 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/20">
                    Projection: {projectionResult.items.length} dated items ·{' '}
                    {formatCurrency(projectionResult.expenseMinor)} expenses ·{' '}
                    {formatCurrency(projectionResult.creditMinor)} credits
                    {projectionResult.warnings.length > 0 && (
                      <span className="ml-2 text-amber-700 dark:text-amber-300">
                        {projectionResult.warnings.length} input warning(s)
                      </span>
                    )}
                  </div>
                )}
                {projectionMutation.isError && (
                  <p className="mt-2 text-xs text-rose-600">{String(projectionMutation.error)}</p>
                )}
              </div>
            )}
          </div>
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
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Valuation profile (optional)">
              <select
                className={inputClass}
                value={selectedValuationProfileId}
                onChange={(event) => setSelectedValuationProfileId(event.target.value)}
                aria-label="Optimizer valuation profile"
              >
                <option value="">Use catalog defaults</option>
                {selectableValuationProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {cardAccounts.find((account) => account.id === profile.accountId)?.name ??
                      `Account ${profile.accountId}`}{' '}
                    · {profile.validFrom}–{profile.validTo ?? 'open'}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                The profile must cover the full projection period.
              </p>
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
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={goal === 'acquisition'}
                onChange={() => setGoal('acquisition')}
              />{' '}
              Optimize an acquisition offer
            </label>
          </div>
          {goal === 'acquisition' && (
            <div className="mt-5 rounded-lg border border-sky-200 bg-sky-50/50 p-4 dark:border-sky-900 dark:bg-sky-950/20">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <p className="text-sm font-semibold">Acquisition goal and offer terms</p>
                <p className="text-xs text-slate-500">
                  This is an economic estimate, not approval or credit advice.
                </p>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-4">
                <Field label="Goal">
                  <select
                    className={inputClass}
                    value={acquisitionGoal}
                    onChange={(event) =>
                      setAcquisitionGoal(event.target.value as RewardAcquisitionGoal)
                    }
                    aria-label="Acquisition optimizer goal"
                  >
                    <option value="maximize_first_year_value">Maximize first-year value</option>
                    <option value="maximize_ongoing_value">Maximize ongoing value</option>
                    <option value="no_annual_fee">No annual fee</option>
                    <option value="maximum_new_cards">At most N new cards</option>
                    <option value="minimum_meaningful_gain">Minimum meaningful gain</option>
                  </select>
                </Field>
                <Field label="Application date">
                  <input
                    className={inputClass}
                    type="date"
                    value={acquisitionApplicationDate}
                    onChange={(event) => setAcquisitionApplicationDate(event.target.value)}
                  />
                </Field>
                {acquisitionGoal === 'maximum_new_cards' && (
                  <Field label="Maximum new cards">
                    <input
                      className={inputClass}
                      type="number"
                      min="1"
                      value={acquisitionMaxNewCards}
                      onChange={(event) => setAcquisitionMaxNewCards(event.target.value)}
                    />
                  </Field>
                )}
                {acquisitionGoal === 'minimum_meaningful_gain' && (
                  <Field label="Minimum gain ($)">
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      value={acquisitionMinimumGain}
                      onChange={(event) => setAcquisitionMinimumGain(event.target.value)}
                      placeholder="e.g. 100"
                    />
                  </Field>
                )}
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-500">Candidate offers</p>
                  <div className="space-y-2">
                    {acquisitionProducts.map((product) => {
                      const offers = product.versions.flatMap((version) =>
                        (version.acquisitionOffers ?? []).map((offer) => ({ version, offer })),
                      );
                      return (
                        <label key={product.id} className="block text-sm">
                          <span className="mb-1 block text-xs text-slate-500">
                            {product.issuer} ·{' '}
                            {product.versions.at(-1)?.displayName ?? product.slug}
                          </span>
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={candidateIds.includes(product.id)}
                              onChange={() => toggleCandidate(product.id)}
                            />
                            <select
                              className={inputClass}
                              value={acquisitionOfferIds[product.id] ?? ''}
                              onChange={(event) =>
                                setAcquisitionOfferIds((current) => ({
                                  ...current,
                                  [product.id]: event.target.value,
                                }))
                              }
                              aria-label={`Acquisition offer for ${product.issuer}`}
                            >
                              {offers.map(({ version, offer }) => (
                                <option key={`${version.id}:${offer.id}`} value={offer.id}>
                                  {offer.label} ({offer.status})
                                </option>
                              ))}
                            </select>
                          </span>
                        </label>
                      );
                    })}
                    {acquisitionProducts.length === 0 && (
                      <p className="text-xs text-amber-700">
                        No reviewed acquisition offers are currently in the catalog. Add a custom
                        offer in the product editor or wait for catalog coverage.
                      </p>
                    )}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-500">
                    Saved eligibility profiles
                  </p>
                  <div className="max-h-36 space-y-2 overflow-auto">
                    {(acquisitionProfiles.data ?? []).map((profile) => (
                      <label key={profile.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selectedAcquisitionProfileIds.includes(profile.id)}
                          onChange={() =>
                            setSelectedAcquisitionProfileIds((current) =>
                              current.includes(profile.id)
                                ? current.filter((id) => id !== profile.id)
                                : [...current, profile.id],
                            )
                          }
                        />
                        <span>
                          {profile.productId} · {profile.offerId ?? 'all offers'} ·{' '}
                          {profile.applicationStatus}/{profile.bonusStatus}
                        </span>
                      </label>
                    ))}
                    {(acquisitionProfiles.data?.length ?? 0) === 0 && (
                      <p className="text-xs text-slate-500">No saved profiles yet.</p>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-4 border-t border-sky-200 pt-4 dark:border-sky-900">
                <p className="text-xs font-medium text-slate-500">Save an eligibility profile</p>
                <div className="mt-2 grid gap-3 md:grid-cols-4">
                  <Field label="Product">
                    <select
                      className={inputClass}
                      value={acquisitionProfileForm.productId}
                      onChange={(event) => {
                        const product = acquisitionProducts.find(
                          (item) => item.id === event.target.value,
                        );
                        const offer = product?.versions.flatMap(
                          (version) => version.acquisitionOffers ?? [],
                        )[0];
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          productId: event.target.value,
                          offerId: offer?.id ?? '',
                        }));
                      }}
                    >
                      <option value="">Choose product</option>
                      {acquisitionProducts.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.issuer} · {product.slug}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Offer">
                    <select
                      className={inputClass}
                      value={acquisitionProfileForm.offerId}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          offerId: event.target.value,
                        }))
                      }
                    >
                      <option value="">All offers</option>
                      {acquisitionOfferOptions
                        .filter(({ product }) => product.id === acquisitionProfileForm.productId)
                        .map(({ version, offer }) => (
                          <option key={`${version.id}:${offer.id}`} value={offer.id}>
                            {offer.label}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Field label="Application status">
                    <select
                      className={inputClass}
                      value={acquisitionProfileForm.applicationStatus}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          applicationStatus: event.target
                            .value as RewardAcquisitionApplicationStatus,
                        }))
                      }
                    >
                      {(
                        [
                          'unknown',
                          'not_applied',
                          'planned',
                          'applied',
                          'approved',
                          'declined',
                        ] as const
                      ).map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Ownership status">
                    <select
                      className={inputClass}
                      value={acquisitionProfileForm.ownershipStatus}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          ownershipStatus: event.target.value as RewardAcquisitionOwnershipStatus,
                        }))
                      }
                    >
                      {(['unknown', 'not_owned', 'owned', 'closed'] as const).map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Application date">
                    <input
                      className={inputClass}
                      type="date"
                      value={acquisitionProfileForm.applicationDate}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          applicationDate: event.target.value,
                        }))
                      }
                    />
                  </Field>
                  <Field label="Bonus status">
                    <select
                      className={inputClass}
                      value={acquisitionProfileForm.bonusStatus}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          bonusStatus: event.target.value as RewardAcquisitionBonusStatus,
                        }))
                      }
                    >
                      {(['unknown', 'not_received', 'received'] as const).map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Hard inquiry accepted">
                    <select
                      className={inputClass}
                      value={acquisitionProfileForm.hardInquiryAccepted}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          hardInquiryAccepted: event.target.value,
                        }))
                      }
                    >
                      <option value="unknown">Unknown</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </Field>
                  <Field label="Issuer facts JSON">
                    <input
                      className={`${inputClass} font-mono text-xs`}
                      value={acquisitionProfileForm.issuerFactsJson}
                      onChange={(event) =>
                        setAcquisitionProfileForm((current) => ({
                          ...current,
                          issuerFactsJson: event.target.value,
                        }))
                      }
                      placeholder='{"chaseFreedomUnlimitedBonusWithin24Months":false}'
                    />
                  </Field>
                </div>
                <div className="mt-3">
                  <Button
                    disabled={
                      saveAcquisitionProfileMutation.isPending || !acquisitionProfileForm.productId
                    }
                    onClick={() => saveAcquisitionProfileMutation.mutate()}
                  >
                    {saveAcquisitionProfileMutation.isPending
                      ? 'Saving…'
                      : 'Save eligibility profile'}
                  </Button>
                </div>
                {saveAcquisitionProfileMutation.isError && (
                  <p className="mt-2 text-xs text-rose-600">
                    {String(saveAcquisitionProfileMutation.error)}
                  </p>
                )}
              </div>
            </div>
          )}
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
                    <div key={product.id} className="flex items-center gap-2 text-sm">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={candidateIds.includes(product.id)}
                          onChange={() => toggleCandidate(product.id)}
                        />
                        {product.issuer} · {product.versions[0]?.displayName}
                      </label>
                      <ProductRequirementNote product={product} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {prerequisiteProducts.length > 0 && (
            <div className="mt-5 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-semibold">Prerequisites</p>
                <p className="text-xs text-slate-500">
                  Optional facts used for conditional rewards.
                </p>
              </div>
              <div className="mt-3 space-y-4">
                {prerequisiteProducts.map(({ product, requirements }) => (
                  <div key={product.id}>
                    <p className="text-xs font-medium text-slate-500">
                      {product.issuer} Â· {product.versions.at(-1)?.displayName ?? product.slug}
                    </p>
                    <div className="mt-2 grid gap-3 md:grid-cols-2">
                      {requirements.map((requirement) => {
                        const value = factsByProduct[product.id]?.[requirement.key];
                        const expected = requirement.expected;
                        return (
                          <label key={requirement.key} className="text-sm">
                            {typeof expected === 'boolean' || expected === undefined ? (
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={value === true}
                                  onChange={(event) =>
                                    setFact(product.id, requirement.key, event.target.checked)
                                  }
                                />
                                <span>{requirement.label}</span>
                              </span>
                            ) : (
                              <span className="block">
                                <span className="mb-1 block">{requirement.label}</span>
                                <input
                                  className={inputClass}
                                  type={typeof expected === 'number' ? 'number' : 'text'}
                                  value={value == null ? '' : String(value)}
                                  onChange={(event) =>
                                    setFact(
                                      product.id,
                                      requirement.key,
                                      event.target.value === ''
                                        ? undefined
                                        : typeof expected === 'number'
                                          ? Number(event.target.value)
                                          : event.target.value,
                                    )
                                  }
                                  placeholder={`Expected: ${String(expected)}`}
                                />
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Leave a fact blank when you do not know it; the optimizer will mark conditional
                rewards as provisional instead of assuming eligibility.
              </p>
            </div>
          )}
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
                (spendMode === 'prospective' && !projectionResult) ||
                ((goal === 'one_other_card' || goal === 'acquisition') && candidateIds.length === 0)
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
          {preview && preview.items.length > 0 && (
            <div className="mt-5">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <p className="text-sm font-semibold">Eligibility review</p>
                <p className="text-xs text-slate-500">
                  Adjust a row, then preview or run again to apply it.
                </p>
              </div>
              <div className="max-h-80 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-400 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Description</th>
                      <th className="px-3 py-2">Reward category</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Treatment</th>
                      <th className="px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.items.map((item) => {
                      const treatment = eligibilityOverrides[item.id] ?? item.eligibility;
                      return (
                        <tr
                          key={item.id}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                            {item.date}
                          </td>
                          <td className="max-w-xs truncate px-3 py-2" title={item.description}>
                            {item.description || '—'}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {item.rewardCategory ? (
                              <>
                                <span>{rewardCategoryLabel(item.rewardCategory.categoryId)}</span>
                                <span className="ml-1 text-slate-500">
                                  ({(item.rewardCategory.confidenceBps / 100).toFixed(0)}%)
                                </span>
                                {item.rewardCategory.ambiguous && (
                                  <span className="ml-1 text-amber-700">review</span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            {formatCurrency(item.amountMinor, item.currency)}
                          </td>
                          <td className="px-3 py-2">
                            <select
                              className={`${inputClass} min-w-32`}
                              value={treatment}
                              aria-label={`Eligibility treatment for ${item.description || item.id}`}
                              onChange={(event) =>
                                setEligibilityOverrides((current) => ({
                                  ...current,
                                  [item.id]: event.target.value as RewardSpendEligibility,
                                }))
                              }
                            >
                              <option value="eligible">Include</option>
                              <option value="excluded">Exclude</option>
                              <option value="ambiguous">Review</option>
                            </select>
                          </td>
                          <td className="max-w-xs px-3 py-2 text-xs text-slate-500">
                            {item.reason || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {runResult && (
            <div className="mt-5 rounded-lg bg-emerald-50 p-4 dark:bg-emerald-950/30">
              <p className="text-sm font-semibold">
                {runResult.result.incrementalNetRewardMinor != null
                  ? `Incremental net value: ${formatCurrency(runResult.result.incrementalNetRewardMinor)}`
                  : `${runResult.result.projection ? 'Scenario' : 'Projected'} net rewards: ${formatCurrency(runResult.result.portfolio.netRewardMinor)}`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Gross rewards {formatCurrency(runResult.result.portfolio.grossRewardMinor)} less
                modeled costs {formatCurrency(runResult.result.portfolio.costsMinor)}.
                {runResult.result.projection &&
                  ' This is a local scenario, not a guaranteed issuer outcome.'}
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
              {runResult.result.projection && (
                <div
                  className="mt-4 rounded-lg border border-amber-200 bg-white/70 p-3 dark:border-amber-900 dark:bg-slate-900/50"
                  data-testid="reward-projection-summary"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Prospective spend scenario
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {runResult.result.projection.items.length} dated items from{' '}
                    {runResult.result.projection.sourceTotals.length} local source(s);{' '}
                    {formatCurrency(runResult.result.projection.expenseMinor)} expenses and{' '}
                    {formatCurrency(runResult.result.projection.creditMinor)} credits. Historical
                    transactions were not mixed into this run.
                  </p>
                  {runResult.result.projectionSensitivity && (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                      Eligibility sensitivity:{' '}
                      {runResult.result.projectionSensitivity.uncertainItemCount} uncertain item(s),{' '}
                      {formatCurrency(runResult.result.projectionSensitivity.uncertainAmountMinor)}{' '}
                      of activity. Inclusive versus eligible-only net values:{' '}
                      {formatCurrency(
                        runResult.result.projectionSensitivity.inclusiveNetRewardMinor,
                      )}{' '}
                      versus{' '}
                      {formatCurrency(
                        runResult.result.projectionSensitivity.eligibleOnlyNetRewardMinor,
                      )}
                      . {runResult.result.projectionSensitivity.explanation}
                    </p>
                  )}
                  {runResult.result.projection.warnings.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-700 dark:text-amber-300">
                      {runResult.result.projection.warnings.map((warning) => (
                        <li key={`${warning.code}:${warning.sourceId ?? ''}`}>{warning.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {runResult.result.foreign && (
                <div
                  className="mt-4 rounded-lg border border-cyan-200 bg-white/70 p-3 dark:border-cyan-900 dark:bg-slate-900/50"
                  data-testid="reward-foreign-summary"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Foreign-spend evidence and conversion
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Captured {runResult.result.foreign.evidence.length} transaction evidence row
                    {runResult.result.foreign.evidence.length === 1 ? '' : 's'} and{' '}
                    {runResult.result.foreign.fxRates.length} local FX assumption
                    {runResult.result.foreign.fxRates.length === 1 ? '' : 's'}. Posted ledger
                    amounts remain unchanged.
                  </p>
                  {(runResult.result.portfolio.currencyConversions?.length ?? 0) > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-slate-500">
                      {runResult.result.portfolio.currencyConversions!.map((conversion) => (
                        <li key={`${conversion.spendItemId}:${conversion.fxRateId}`}>
                          {conversion.sourceAmountMinor} {conversion.sourceCurrency} →{' '}
                          {conversion.settledAmountMinor} {conversion.settlementCurrency}; rate{' '}
                          {formatUnitRatio(conversion.rate)} ({conversion.rounding} rounding,{' '}
                          {conversion.fxRateId})
                        </li>
                      ))}
                    </ul>
                  )}
                  {(runResult.result.portfolio.foreignTransactionFeesMinor ?? 0) > 0 && (
                    <p className="mt-2 text-xs text-slate-500">
                      Modeled foreign-transaction fees:{' '}
                      {formatCurrency(runResult.result.portfolio.foreignTransactionFeesMinor ?? 0)}.
                    </p>
                  )}
                  {runResult.result.portfolio.perProduct.flatMap(
                    (evaluation) => evaluation.foreignTransactionFees ?? [],
                  ).length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-slate-500">
                      {runResult.result.portfolio.perProduct.flatMap((evaluation) =>
                        (evaluation.foreignTransactionFees ?? []).map((fee) => (
                          <li key={`${evaluation.productVersionId}:${fee.spendItemId}`}>
                            {fee.label}: {formatUnitRatio(fee.rate)} on settled amount; refund
                            policy {fee.refundPolicy.replaceAll('_', ' ')}.
                          </li>
                        )),
                      )}
                    </ul>
                  )}
                  {runResult.result.portfolio.currencyConversions?.length === 0 &&
                    (runResult.result.portfolio.foreignTransactionFeesMinor ?? 0) === 0 && (
                      <p className="mt-2 text-xs text-slate-500">
                        No conversion or foreign fee was needed for the selected product terms.
                      </p>
                    )}
                </div>
              )}
              {runResult.result.relationship && (
                <div
                  className="mt-4 rounded-lg border border-violet-200 bg-white/70 p-3 dark:border-violet-900 dark:bg-slate-900/50"
                  data-testid="reward-relationship-summary"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Relationship scenario:{' '}
                    {runResult.result.relationship.maintained ? 'included' : 'not maintained'}
                  </p>
                  {runResult.result.relationship.evaluations.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">
                      No relationship value was applied. This can be a valid zero-value or
                      not-maintained scenario.
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2 text-xs">
                      {runResult.result.relationship.evaluations.map((evaluation) => {
                        const latest = evaluation.tierTimeline.at(-1);
                        return (
                          <div key={`${evaluation.productId}:${evaluation.programId}`}>
                            <p>
                              <span className="font-medium">{evaluation.productId}</span> · tier{' '}
                              {latest?.tierLabel ?? latest?.tierId ?? 'unresolved'} · status{' '}
                              {evaluation.status}
                            </p>
                            <p className="text-slate-500">
                              Reward delta {formatCurrency(evaluation.rewardValueDeltaMinor)}; fee
                              benefit {formatCurrency(evaluation.feeBenefitMinor)}.
                              {latest?.shortfallMinor !== undefined &&
                                ` Next-tier shortfall ${formatCurrency(latest.shortfallMinor)}.`}
                            </p>
                            {latest?.balanceWindow && (
                              <p className="text-slate-500">
                                Measurement coverage {latest.balanceWindow.from} through{' '}
                                {latest.balanceWindow.to}; confidence {latest.confidence}.
                              </p>
                            )}
                            {latest?.warnings[0] && (
                              <p className="text-amber-700">{latest.warnings[0].message}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {runResult.result.accountPrograms &&
                (runResult.result.accountPrograms.terms.length > 0 ||
                  runResult.result.accountPrograms.offerEvaluations.length > 0) && (
                  <div
                    className="mt-4 rounded-lg border border-indigo-200 bg-white/70 p-3 dark:border-indigo-900 dark:bg-slate-900/50"
                    data-testid="reward-account-programs-summary"
                  >
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Account-specific terms and offers
                    </p>
                    {runResult.result.accountPrograms.terms.map((record) => (
                      <p key={record.id} className="mt-1 text-xs text-slate-500">
                        {record.id}: effective {record.effectiveFrom}
                        {record.effectiveTo ? ` through ${record.effectiveTo}` : ''}; provenance{' '}
                        {record.provenance.replaceAll('_', ' ')}; overrides{' '}
                        {record.overrides.length}.
                      </p>
                    ))}
                    {runResult.result.accountPrograms.offerEvaluations.map((offer) => (
                      <p key={offer.offerId} className="mt-1 text-xs text-slate-500">
                        {offer.kind.replaceAll('_', ' ')} {offer.offerId}: {offer.status};
                        qualifying spend {formatCurrency(offer.qualifyingSpendMinor)}; remaining
                        value {formatCurrency(offer.remainingValueMinor)}.
                        {offer.warnings[0] ? ` ${offer.warnings[0].message}` : ''}
                      </p>
                    ))}
                  </div>
                )}
              {runResult.result.acquisition && (
                <div
                  className="mt-4 rounded-lg border border-sky-200 bg-white/70 p-3 dark:border-sky-900 dark:bg-slate-900/50"
                  data-testid="reward-acquisition-summary"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Acquisition result: {runResult.result.acquisition.goal.replaceAll('_', ' ')}
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-4">
                    <Metric
                      label="First-year value"
                      value={formatCurrency(runResult.result.acquisition.firstYearValueMinor)}
                    />
                    <Metric
                      label="Ongoing value"
                      value={formatCurrency(runResult.result.acquisition.ongoingValueMinor)}
                    />
                    <Metric
                      label="First-year gain"
                      value={formatCurrency(runResult.result.acquisition.firstYearGainMinor)}
                    />
                    <Metric
                      label="Annual fees"
                      value={formatCurrency(runResult.result.acquisition.totalAnnualFeesMinor)}
                    />
                  </div>
                  {runResult.result.acquisition.selected.length > 0 ? (
                    <div className="mt-3 space-y-2 text-xs">
                      {runResult.result.acquisition.selected.map((selection) => (
                        <div
                          key={`${selection.productId}:${selection.offerId}`}
                          className="rounded border border-slate-200 p-2 dark:border-slate-700"
                        >
                          <p className="font-medium">
                            {selection.productId} · {selection.evaluation.offerId}
                          </p>
                          <p className="mt-1 text-slate-500">
                            Qualifying spend{' '}
                            {formatCurrency(selection.evaluation.qualifyingSpendMinor)}; remaining
                            minimum{' '}
                            {formatCurrency(selection.evaluation.minimumSpendRemainingMinor)}; bonus
                            value {formatCurrency(selection.evaluation.bonusValueMinor)}.
                          </p>
                          <p className="mt-1 text-slate-500">
                            First-year net{' '}
                            {formatCurrency(selection.evaluation.netFirstYearValueMinor)}; ongoing{' '}
                            {formatCurrency(selection.evaluation.ongoingValueMinor)}; break-even{' '}
                            {selection.evaluation.breakEvenSpendMinor == null
                              ? 'unknown'
                              : formatCurrency(selection.evaluation.breakEvenSpendMinor)}
                            .
                          </p>
                          {selection.evaluation.warnings.length > 0 && (
                            <p className="mt-1 text-amber-700">
                              {selection.evaluation.warnings[0]?.message}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-amber-700">
                      No offer satisfied the selected constraints; the current-card baseline is
                      retained.
                    </p>
                  )}
                  {runResult.result.acquisition.warnings.length > 0 && (
                    <p className="mt-2 text-xs text-amber-700">
                      {runResult.result.acquisition.warnings[0]?.message}
                    </p>
                  )}
                </div>
              )}
              {runResult.result.cashFloorPortfolio && (
                <div
                  className="mt-4 rounded-lg border border-slate-200 bg-white/70 p-3 dark:border-slate-700 dark:bg-slate-900/50"
                  data-testid="reward-valuation-summary"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Valuation basis
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Selected value {formatCurrency(runResult.result.portfolio.netRewardMinor)};
                    conservative cash floor{' '}
                    {formatCurrency(runResult.result.cashFloorPortfolio.netRewardMinor)}.
                    {runResult.result.portfolio.netRewardMinor !==
                      runResult.result.cashFloorPortfolio.netRewardMinor &&
                      ` Difference reflects your redemption assumptions, not extra earned rewards.`}
                  </p>
                  {runResult.result.cashFloorBaselinePortfolio &&
                    runResult.result.baselinePortfolio && (
                      <p className="mt-1 text-xs text-slate-500">
                        Candidate floor{' '}
                        {formatCurrency(runResult.result.cashFloorPortfolio.netRewardMinor)} vs
                        current floor{' '}
                        {formatCurrency(runResult.result.cashFloorBaselinePortfolio.netRewardMinor)}
                        .
                      </p>
                    )}
                  {runResult.result.valuationApplications &&
                    runResult.result.valuationApplications.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-slate-500">
                        {runResult.result.valuationApplications.map((application) => (
                          <li
                            key={`${application.rewardCurrencyId}-${application.redemptionOptionId ?? 'default'}`}
                          >
                            {application.label ?? application.rewardCurrencyId}:{' '}
                            {formatRewardRatio(application.value)} (
                            {application.source === 'profile'
                              ? 'profile override'
                              : application.source}
                            )
                            {application.transferPartnerId && (
                              <>
                                {' '}
                                → {application.transferPartnerId}; transfer ratio{' '}
                                {formatUnitRatio(
                                  application.transferRatio ?? { numerator: 1, denominator: 1 },
                                )}
                                {application.transferBonusRate &&
                                  ` plus ${formatUnitRatio(application.transferBonusRate)} bonus`}
                              </>
                            )}
                            {application.minimumRedemptionUnits && (
                              <>
                                ; minimum {formatUnitRatio(application.minimumRedemptionUnits)}{' '}
                                reward units
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  {(runResult.result.valuationProfiles?.length ?? 0) > 0 && (
                    <p className="mt-2 text-xs text-slate-500">
                      Saved valuation profiles captured:{' '}
                      {runResult.result.valuationProfiles!.length}.
                    </p>
                  )}
                </div>
              )}
              {(runResult.result.selectionRequirements?.length ?? 0) > 0 && (
                <div
                  className="mt-4 rounded-lg border border-amber-200 bg-white/70 p-3 dark:border-amber-900 dark:bg-slate-900/50"
                  data-testid="reward-selection-status"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Category activation status
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Missing selections use the product's catch-all fallback until you save the
                    issuer's categories.
                  </p>
                  <div className="mt-2 max-h-48 overflow-auto">
                    <ul className="space-y-2 text-xs">
                      {runResult.result.selectionRequirements!.map((selection) => (
                        <li
                          key={`${selection.productVersionId}-${selection.workflowId}-${selection.electionKey}-${selection.effectiveFrom}`}
                          className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 first:border-t-0 first:pt-0 dark:border-slate-700"
                        >
                          <span>
                            <span className="font-medium">{selection.productName}</span>{' '}
                            <span className="text-slate-500">{selection.workflowLabel}</span>
                            <span className="ml-1 text-slate-400">
                              ({selection.effectiveFrom} → {selection.effectiveTo})
                            </span>
                          </span>
                          <span
                            className={
                              selection.status === 'missing'
                                ? 'font-semibold text-amber-700'
                                : 'text-slate-500'
                            }
                          >
                            {REWARD_SELECTION_STATUS[selection.status]}
                            {selection.helpUrl && (
                              <a
                                className="ml-2 text-sky-700 hover:underline dark:text-sky-400"
                                href={selection.helpUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                issuer guide
                              </a>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              {runResult.result.portfolio.warnings.length > 0 && (
                <p className="mt-2 text-xs text-amber-700">
                  Some results are provisional: {runResult.result.portfolio.warnings[0]?.message}
                </p>
              )}
            </div>
          )}
          {runResult && runResult.result.portfolio.allocations.length > 0 && (
            <div className="mt-5 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-semibold">Recommended routing</p>
                <p className="text-xs text-slate-500">
                  Category-aware allocations include cap overflow splits.
                </p>
              </div>
              <div className="mt-3 max-h-72 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Spend</th>
                      <th className="pr-3">Category</th>
                      <th className="pr-3">Route to</th>
                      <th className="pr-3 text-right">Amount</th>
                      <th className="text-right">Reward</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runResult.result.portfolio.allocations.map((allocation, index) => {
                      const previewItem = previewById.get(allocation.spendItemId);
                      const product = runResult.result.products.find(
                        (candidate) => candidate.id === allocation.productId,
                      );
                      const categoryId =
                        allocation.rewardCategoryId ?? previewItem?.rewardCategory?.categoryId;
                      const selection = (runResult.result.selectionRequirements ?? [])
                        .filter((requirement) => requirement.productId === allocation.productId)
                        .sort((left, right) => {
                          const rank: Record<RewardSelectionStatus, number> = {
                            missing: 0,
                            upcoming: 1,
                            active: 2,
                            expired: 3,
                          };
                          return rank[left.status] - rank[right.status];
                        })[0];
                      return (
                        <tr
                          key={`${allocation.spendItemId}-${allocation.productId}-${index}`}
                          className="border-t border-slate-100 dark:border-slate-800"
                        >
                          <td
                            className="max-w-xs truncate py-2 pr-3"
                            title={previewItem?.description}
                          >
                            {previewItem?.description || allocation.spendItemId}
                          </td>
                          <td className="py-2 pr-3 text-xs">
                            {categoryId ? rewardCategoryLabel(categoryId) : 'Unclassified'}
                          </td>
                          <td className="py-2 pr-3 text-xs">
                            {product ? (
                              <span className="inline-flex items-center gap-1">
                                {product.issuer} ·{' '}
                                {product.versions[0]?.displayName ?? product.slug}
                                <ProductRequirementNote product={product} />
                              </span>
                            ) : (
                              allocation.productId
                            )}
                            {selection && (
                              <span
                                className={`mt-1 block text-[11px] ${selection.status === 'missing' ? 'font-semibold text-amber-700' : 'text-slate-400'}`}
                              >
                                {REWARD_SELECTION_STATUS[selection.status]}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3 text-right">
                            {formatCurrency(allocation.amountMinor, previewItem?.currency ?? 'USD')}
                          </td>
                          <td className="whitespace-nowrap py-2 text-right">
                            {formatCurrency(
                              allocation.rewardValueMinor,
                              previewItem?.currency ?? 'USD',
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {runResult && catalogEvidence.length > 0 && (
            <div className="mt-5 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-semibold">Catalog evidence</p>
                <p className="text-xs text-slate-500">Terms as of {runResult.termsAsOf}</p>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-400">
                      <th className="py-2 pr-3">Product and terms</th>
                      <th className="pr-3">Quality</th>
                      <th className="pr-3">Reviewed</th>
                      <th>Sources</th>
                    </tr>
                  </thead>
                  <tbody>
                    {catalogEvidence.map(({ product, version }) => {
                      const reviewedAt =
                        version.sources
                          ?.map((source) => source.reviewedAt)
                          .sort()
                          .at(-1) ?? null;
                      const ageDays = reviewedAt
                        ? sourceAgeDays(reviewedAt, runResult.termsAsOf)
                        : null;
                      const stale = ageDays != null && ageDays > 365;
                      return (
                        <tr
                          key={version.id}
                          className="border-t border-slate-100 align-top dark:border-slate-800"
                        >
                          <td className="py-2 pr-3">
                            <p className="flex items-center gap-1 font-medium">
                              {product.issuer} Â· {version.displayName}
                              <ProductRequirementNote product={product} />
                            </p>
                            <p className="text-xs text-slate-500">
                              Effective {version.effectiveFrom}
                              {version.effectiveTo ? ` through ${version.effectiveTo}` : ''}
                            </p>
                          </td>
                          <td className="py-2 pr-3 text-xs">
                            {version.dataQuality ?? 'unspecified'}
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3 text-xs">
                            {reviewedAt ? reviewedAt.slice(0, 10) : 'No review date'}
                            {stale && <span className="ml-1 text-amber-700">(stale)</span>}
                          </td>
                          <td className="py-2 text-xs">
                            {version.sources?.length ? (
                              <div className="space-y-1">
                                {version.sources.map((source) => (
                                  <a
                                    key={source.id}
                                    className="block text-sky-700 hover:underline dark:text-sky-400"
                                    href={source.url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {source.title}
                                  </a>
                                ))}
                              </div>
                            ) : (
                              'No source recorded'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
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
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
                  >
                    <span className="font-medium">
                      {run.label ||
                        `${run.goal === 'current_cards' ? 'Current cards' : 'Other card'} · ${run.observationFrom}–${run.observationTo}`}
                    </span>
                    <span className="text-slate-500">
                      {formatCurrency(run.result.portfolio.netRewardMinor)}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        disabled={rerunMutation.isPending}
                        onClick={() => rerunMutation.mutate(run.id)}
                        testId={`reward-rerun-${run.id}`}
                      >
                        Rerun with current terms
                      </Button>
                      {!run.archived && (
                        <button
                          className="text-xs text-slate-500 hover:underline"
                          disabled={archiveMutation.isPending}
                          onClick={() => archiveMutation.mutate(run.id)}
                        >
                          Archive
                        </button>
                      )}
                    </div>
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
