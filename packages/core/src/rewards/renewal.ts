import { z } from 'zod';
import { evaluateRewardProduct } from './evaluate.js';
import type {
  RewardEvaluationContext,
  RewardEvaluationStatus,
  RewardProductVersion,
  RewardSpendItem,
  RewardWarning,
} from './types.js';

export type RewardRenewalScenarioKind = 'keep' | 'downgrade' | 'close';
export type RewardRenewalEvidenceStatus = 'known' | 'none' | 'unknown';
export type RewardRenewalWarningCode =
  | 'RENEWAL_FEE_UNKNOWN'
  | 'RENEWAL_CREDIT_UNKNOWN'
  | 'RENEWAL_FORFEITURE_UNKNOWN'
  | 'RENEWAL_SWITCH_DATE_ASSUMED'
  | 'RENEWAL_PRODUCT_UNAVAILABLE'
  | 'RENEWAL_SCENARIO_INCOMPLETE'
  | 'RENEWAL_HORIZON_INVALID';

export interface RewardRenewalWarning {
  code: RewardRenewalWarningCode;
  message: string;
  scenarioId?: string;
}

export interface RewardRenewalFeeEvent {
  id: string;
  date: string;
  amountMinor: number;
  label: string;
}

/** One immutable keep, downgrade, or close alternative. */
export interface RewardRenewalScenario {
  id: string;
  kind: RewardRenewalScenarioKind;
  label: string;
  product?: RewardProductVersion;
  switchDate?: string;
  feeStatus: RewardRenewalEvidenceStatus;
  feeEvents?: readonly RewardRenewalFeeEvent[];
  creditStatus: RewardRenewalEvidenceStatus;
  creditMinor?: number;
  creditDate?: string;
  forfeitureStatus: RewardRenewalEvidenceStatus;
  forfeitureMinor?: number;
  forfeitureDate?: string;
  provenance: 'issuer_document' | 'user_supplied';
  notes?: string;
}

export interface RewardRenewalEvaluation {
  id: string;
  kind: RewardRenewalScenarioKind;
  label: string;
  status: RewardEvaluationStatus;
  effectiveFrom: string;
  grossRewardMinor: number;
  feeMinor: number;
  relationshipFeeBenefitMinor: number;
  creditMinor: number;
  forfeitureMinor: number;
  netValueMinor: number;
  netDeltaMinor: number;
  eligibleSpendMinor: number;
  breakEvenSpendMinor: number | null;
  warnings: readonly (RewardWarning | RewardRenewalWarning)[];
  assumptions: readonly string[];
}

export interface RewardRenewalAnalysis {
  status: RewardEvaluationStatus;
  horizon: { from: string; to: string };
  baselineScenarioId: string;
  scenarios: readonly RewardRenewalEvaluation[];
  warnings: readonly RewardRenewalWarning[];
}

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => Number.isFinite(Date.parse(`${value}T00:00:00Z`)), 'Invalid ISO date');
const evidenceStatusSchema = z.enum(['known', 'none', 'unknown']);
const feeEventSchema: z.ZodType<RewardRenewalFeeEvent> = z.object({
  id: z.string().min(1),
  date: isoDateSchema,
  amountMinor: z.number().int().nonnegative().safe(),
  label: z.string().min(1),
});

export const rewardRenewalScenarioSchema: z.ZodType<RewardRenewalScenario> = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['keep', 'downgrade', 'close']),
    label: z.string().min(1),
    product: z.unknown().optional() as z.ZodType<RewardProductVersion | undefined>,
    switchDate: isoDateSchema.optional(),
    feeStatus: evidenceStatusSchema,
    feeEvents: z.array(feeEventSchema).optional(),
    creditStatus: evidenceStatusSchema,
    creditMinor: z.number().int().nonnegative().safe().optional(),
    creditDate: isoDateSchema.optional(),
    forfeitureStatus: evidenceStatusSchema,
    forfeitureMinor: z.number().int().nonnegative().safe().optional(),
    forfeitureDate: isoDateSchema.optional(),
    provenance: z.enum(['issuer_document', 'user_supplied']),
    notes: z.string().optional(),
  })
  .superRefine((value, context) => {
    if (value.kind !== 'close' && !value.product)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['product'],
        message: 'non-close scenarios require a product',
      });
    if (value.feeStatus === 'known' && !value.feeEvents)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['feeEvents'],
        message: 'known fees require fee events',
      });
    if (value.creditStatus === 'known' && value.creditMinor === undefined)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['creditMinor'],
        message: 'known credits require creditMinor',
      });
    if (value.forfeitureStatus === 'known' && value.forfeitureMinor === undefined)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['forfeitureMinor'],
        message: 'known forfeiture requires forfeitureMinor',
      });
    if (
      value.feeEvents &&
      new Set(value.feeEvents.map((event) => event.id)).size !== value.feeEvents.length
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['feeEvents'],
        message: 'fee event IDs must be unique',
      });
  });

export function parseRewardRenewalScenario(value: unknown): RewardRenewalScenario {
  return rewardRenewalScenarioSchema.parse(value);
}

function inPeriod(date: string, period: { from: string; to: string }): boolean {
  return date >= period.from && date <= period.to;
}

function warning(
  code: RewardRenewalWarningCode,
  message: string,
  scenarioId?: string,
): RewardRenewalWarning {
  return { code, message, ...(scenarioId ? { scenarioId } : {}) };
}

function ceilRatio(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= 0n) return null;
  const value = (numerator + denominator - 1n) / denominator;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function uniqueWarnings(
  warnings: readonly (RewardWarning | RewardRenewalWarning)[],
): (RewardWarning | RewardRenewalWarning)[] {
  const seen = new Set<string>();
  return warnings.filter((item) => {
    const key = `${item.code}:${item.message}:${'scenarioId' in item ? (item.scenarioId ?? '') : ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function statusWithWarnings(
  evaluation: RewardEvaluationStatus,
  warnings: readonly (RewardWarning | RewardRenewalWarning)[],
): RewardEvaluationStatus {
  if (evaluation === 'ineligible') return evaluation;
  return warnings.length > 0 || evaluation === 'provisional' ? 'provisional' : 'eligible';
}

/**
 * Evaluate renewal choices against one fixed prospective horizon. All fee,
 * credit, forfeiture, and switch dates are explicit; missing facts are
 * provisional rather than silently treated as issuer guarantees.
 */
export function evaluateRewardRenewal(
  horizon: { from: string; to: string },
  spend: readonly RewardSpendItem[],
  scenarios: readonly RewardRenewalScenario[],
  context: Omit<RewardEvaluationContext, 'period'>,
): RewardRenewalAnalysis {
  const horizonIssues: RewardRenewalWarning[] = [];
  if (
    !isoDateSchema.safeParse(horizon.from).success ||
    !isoDateSchema.safeParse(horizon.to).success ||
    horizon.from > horizon.to
  )
    horizonIssues.push(
      warning('RENEWAL_HORIZON_INVALID', 'Renewal horizon must be an ordered ISO date range'),
    );
  if (scenarios.length === 0)
    horizonIssues.push(
      warning('RENEWAL_SCENARIO_INCOMPLETE', 'At least one renewal scenario is required'),
    );

  const parsed = scenarios.map(parseRewardRenewalScenario);
  const ids = new Set<string>();
  const collectionWarnings = [...horizonIssues];
  for (const scenario of parsed) {
    if (ids.has(scenario.id))
      collectionWarnings.push(
        warning(
          'RENEWAL_SCENARIO_INCOMPLETE',
          `Duplicate renewal scenario ID ${scenario.id}`,
          scenario.id,
        ),
      );
    ids.add(scenario.id);
  }
  const baseline = parsed.find((scenario) => scenario.kind === 'keep') ?? parsed[0];
  if (!baseline)
    return {
      status: 'provisional',
      horizon,
      baselineScenarioId: '',
      scenarios: [],
      warnings: collectionWarnings,
    };

  const evaluated = parsed.map((scenario): RewardRenewalEvaluation => {
    const warnings: (RewardWarning | RewardRenewalWarning)[] = [];
    const assumptions: string[] = [`${scenario.provenance.replace('_', ' ')} renewal inputs`];
    const effectiveFrom = scenario.switchDate ?? horizon.from;
    if (!scenario.switchDate && scenario.kind !== 'keep') {
      warnings.push(
        warning(
          'RENEWAL_SWITCH_DATE_ASSUMED',
          `Switch date assumed to be ${horizon.from}`,
          scenario.id,
        ),
      );
      assumptions.push(`switch date assumed ${horizon.from}`);
    }
    const scenarioPeriod = {
      from: effectiveFrom < horizon.from ? horizon.from : effectiveFrom,
      to: horizon.to,
    };
    let evaluation: ReturnType<typeof evaluateRewardProduct> | undefined;
    let withCosts: ReturnType<typeof evaluateRewardProduct> | undefined;
    if (scenario.product && scenarioPeriod.from <= scenarioPeriod.to) {
      const scenarioSpend = spend.filter((item) => inPeriod(item.date, scenarioPeriod));
      evaluation = evaluateRewardProduct(scenario.product, scenarioSpend, {
        ...context,
        period: scenarioPeriod,
        includeCosts: false,
      });
      withCosts = evaluateRewardProduct(scenario.product, scenarioSpend, {
        ...context,
        period: scenarioPeriod,
        includeCosts: true,
      });
      warnings.push(...evaluation.warnings);
    } else if (scenario.kind !== 'close') {
      warnings.push(
        warning(
          'RENEWAL_PRODUCT_UNAVAILABLE',
          `No product terms are available for ${scenario.label}`,
          scenario.id,
        ),
      );
    }

    const relationshipFeeBenefitMinor =
      withCosts?.costs.reduce((sum, line) => sum + (line.relationshipBenefitMinor ?? 0), 0) ?? 0;
    let feeMinor = 0;
    if (scenario.feeStatus === 'unknown') {
      feeMinor = withCosts?.costsMinor ?? 0;
      warnings.push(
        warning(
          'RENEWAL_FEE_UNKNOWN',
          `Fee facts are unknown for ${scenario.label}; catalog costs are shown where available`,
          scenario.id,
        ),
      );
    } else if (scenario.feeStatus === 'known') {
      const events = scenario.feeEvents ?? [];
      feeMinor = events
        .filter((event) => inPeriod(event.date, horizon))
        .reduce((sum, event) => sum + event.amountMinor, 0);
      if (events.length === 0)
        warnings.push(
          warning(
            'RENEWAL_SCENARIO_INCOMPLETE',
            `Known fee status has no dated fee events for ${scenario.label}`,
            scenario.id,
          ),
        );
      feeMinor = Math.max(0, feeMinor - relationshipFeeBenefitMinor);
    }

    let creditMinor = 0;
    if (scenario.creditStatus === 'unknown')
      warnings.push(
        warning(
          'RENEWAL_CREDIT_UNKNOWN',
          `Retention credit is unknown for ${scenario.label}`,
          scenario.id,
        ),
      );
    else if (scenario.creditStatus === 'known') {
      const date = scenario.creditDate ?? horizon.from;
      if (!scenario.creditDate) assumptions.push(`credit date assumed ${horizon.from}`);
      if (inPeriod(date, horizon)) creditMinor = scenario.creditMinor ?? 0;
    }

    let forfeitureMinor = 0;
    if (scenario.forfeitureStatus === 'unknown')
      warnings.push(
        warning(
          'RENEWAL_FORFEITURE_UNKNOWN',
          `Reward forfeiture is unknown for ${scenario.label}`,
          scenario.id,
        ),
      );
    else if (scenario.forfeitureStatus === 'known') {
      const date = scenario.forfeitureDate ?? scenario.switchDate ?? horizon.from;
      if (inPeriod(date, horizon)) forfeitureMinor = scenario.forfeitureMinor ?? 0;
    }

    const grossRewardMinor = evaluation?.grossRewardMinor ?? 0;
    const eligibleSpendMinor = evaluation?.eligibleSpendMinor ?? 0;
    const fixedCostMinor = feeMinor + forfeitureMinor - creditMinor;
    const breakEvenSpendMinor =
      fixedCostMinor <= 0
        ? 0
        : grossRewardMinor > 0 && eligibleSpendMinor > 0
          ? ceilRatio(BigInt(fixedCostMinor) * BigInt(eligibleSpendMinor), BigInt(grossRewardMinor))
          : null;
    const status = statusWithWarnings(
      evaluation?.status ?? (scenario.kind === 'close' ? 'eligible' : 'ineligible'),
      warnings,
    );
    return {
      id: scenario.id,
      kind: scenario.kind,
      label: scenario.label,
      status,
      effectiveFrom: scenarioPeriod.from,
      grossRewardMinor,
      feeMinor,
      relationshipFeeBenefitMinor,
      creditMinor,
      forfeitureMinor,
      netValueMinor: grossRewardMinor - feeMinor + creditMinor - forfeitureMinor,
      netDeltaMinor: 0,
      eligibleSpendMinor,
      breakEvenSpendMinor,
      warnings: uniqueWarnings(warnings),
      assumptions,
    };
  });
  const baselineResult = evaluated.find((item) => item.id === baseline!.id);
  const baseValue = baselineResult?.netValueMinor ?? 0;
  const resultScenarios = evaluated.map((item) => ({
    ...item,
    netDeltaMinor: item.netValueMinor - baseValue,
  }));
  const resultWarnings = [
    ...collectionWarnings,
    ...resultScenarios.flatMap((item) =>
      item.warnings.filter((warning): warning is RewardRenewalWarning => 'scenarioId' in warning),
    ),
  ];
  const status = resultScenarios.some((item) => item.status === 'ineligible')
    ? 'ineligible'
    : resultScenarios.some((item) => item.status === 'provisional') || resultWarnings.length > 0
      ? 'provisional'
      : 'eligible';
  return {
    status,
    horizon,
    baselineScenarioId: baseline.id,
    scenarios: resultScenarios,
    warnings: uniqueWarnings(resultWarnings).filter(
      (item): item is RewardRenewalWarning =>
        'scenarioId' in item || item.code.startsWith('RENEWAL_'),
    ),
  };
}
