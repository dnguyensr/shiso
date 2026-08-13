import { z } from 'zod';
import type { RewardRatio } from './types.js';

/** Stable, adapter-neutral categories emitted by an issuer reward statement. */
export type RewardStatementLineKind =
  'earned' | 'redemption' | 'adjustment' | 'reversal' | 'fee' | 'unknown';

/** Mapping is deliberately explicit: an unknown row is never treated as an earn. */
export type RewardStatementMappingStatus = 'mapped' | 'unmapped' | 'ambiguous' | 'excluded';
export type RewardStatementPeriodStatus = 'complete' | 'partial' | 'unknown';

export interface RewardStatementIdentity {
  issuer: string;
  accountId: number;
  productId?: string;
  productVersionId?: string;
}

/** Totals declared by an issuer for one statement period. */
export interface RewardStatementTotals {
  earnedUnits?: RewardRatio;
  redeemedUnits?: RewardRatio;
  adjustedUnits?: RewardRatio;
  earnedValueMinor?: number;
  redeemedValueMinor?: number;
}

export interface RewardStatementPeriod extends RewardStatementIdentity {
  /** Stable key supplied by the adapter (for example, the issuer statement number). */
  periodKey: string;
  periodFrom: string;
  periodTo: string;
  statementDate: string;
  currency: string;
  status: RewardStatementPeriodStatus;
  totals?: RewardStatementTotals;
  notes?: string;
}

/** One normalized statement row with the original imported row retained verbatim. */
export interface RewardStatementLine {
  lineId: string;
  periodKey: string;
  postedDate: string;
  kind: RewardStatementLineKind;
  rewardCurrencyId?: string;
  units?: RewardRatio;
  valueMinor?: number;
  description?: string;
  sourceRowHash: string;
  mappingStatus: RewardStatementMappingStatus;
  raw?: unknown;
}

/** Narrow line contracts exposed to issuer adapters and import UIs. */
export type RewardStatementEarnedUnit = Omit<
  RewardStatementLine,
  'kind' | 'rewardCurrencyId' | 'units'
> & {
  kind: 'earned';
  rewardCurrencyId: string;
  units: RewardRatio;
};
export type RewardStatementRedemption = Omit<
  RewardStatementLine,
  'kind' | 'rewardCurrencyId' | 'units'
> & {
  kind: 'redemption';
  rewardCurrencyId: string;
  units: RewardRatio;
};
export type RewardStatementAdjustment = Omit<
  RewardStatementLine,
  'kind' | 'rewardCurrencyId' | 'units'
> & {
  kind: 'adjustment' | 'reversal';
  rewardCurrencyId: string;
  units: RewardRatio;
};

export interface RewardStatementImport extends RewardStatementIdentity {
  importKey: string;
  sourceName?: string;
  importedAt?: string;
  rawRows: readonly unknown[];
  periods: readonly RewardStatementPeriod[];
  lines: readonly RewardStatementLine[];
}

/** Friendly alias used by adapters that treat the whole import as a statement. */
export type RewardStatement = RewardStatementImport;

export type RewardReconciliationStatus = 'matched' | 'unmatched' | 'excluded' | 'ambiguous';

export type RewardReconciliationReason =
  | 'NO_OPTIMIZER_ESTIMATE'
  | 'PERIOD_MISMATCH'
  | 'NO_MAPPED_LINES'
  | 'UNMAPPED_LINE'
  | 'AMBIGUOUS_LINE'
  | 'EXCLUDED_LINE'
  | 'PARTIAL_PERIOD'
  | 'UNKNOWN_PERIOD'
  | 'UNMAPPED_REWARD_CURRENCY'
  | 'UNRECOGNIZED_LINE_KIND'
  | 'UNAVAILABLE_UNIT_ESTIMATE'
  | 'UNAVAILABLE_REWARD_VALUE'
  | 'UNIT_VARIANCE'
  | 'VALUE_VARIANCE';

export interface RewardStatementEstimate {
  periodFrom: string;
  periodTo: string;
  estimatedUnits?: RewardRatio;
  estimatedValueMinor?: number;
  /** False means the run has no defensible redemption valuation. */
  valueKnown?: boolean;
}

export interface RewardStatementReconciliation {
  periodKey: string;
  status: RewardReconciliationStatus;
  estimatedUnits?: RewardRatio;
  actualUnits?: RewardRatio;
  unitVariance?: RewardRatio;
  estimatedValueMinor?: number;
  actualValueMinor?: number;
  valueVarianceMinor?: number;
  includedLineIds: readonly string[];
  excludedLineIds: readonly string[];
  reasons: readonly RewardReconciliationReason[];
}

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => Number.isFinite(Date.parse(`${value}T00:00:00Z`)), 'Invalid ISO date');
const currencySchema = z.string().regex(/^[A-Z]{3}$/);
const ratioSchema = z.object({
  numerator: z.number().int().safe(),
  denominator: z.number().int().positive().safe(),
});
const totalsSchema: z.ZodType<RewardStatementTotals> = z.object({
  earnedUnits: ratioSchema.optional(),
  redeemedUnits: ratioSchema.optional(),
  adjustedUnits: ratioSchema.optional(),
  earnedValueMinor: z.number().int().safe().optional(),
  redeemedValueMinor: z.number().int().safe().optional(),
});

export const rewardStatementPeriodSchema: z.ZodType<RewardStatementPeriod> = z
  .object({
    issuer: z.string().trim().min(1),
    accountId: z.number().int().positive(),
    productId: z.string().min(1).optional(),
    productVersionId: z.string().min(1).optional(),
    periodKey: z.string().trim().min(1),
    periodFrom: isoDateSchema,
    periodTo: isoDateSchema,
    statementDate: isoDateSchema,
    currency: currencySchema,
    status: z.enum(['complete', 'partial', 'unknown']),
    totals: totalsSchema.optional(),
    notes: z.string().optional(),
  })
  .superRefine((value, context) => {
    if (value.periodTo < value.periodFrom)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'periodTo precedes periodFrom' });
    if (value.statementDate < value.periodFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'statementDate cannot precede the statement period',
      });
  });

export const rewardStatementLineSchema: z.ZodType<RewardStatementLine> = z
  .object({
    lineId: z.string().trim().min(1),
    periodKey: z.string().trim().min(1),
    postedDate: isoDateSchema,
    kind: z.enum(['earned', 'redemption', 'adjustment', 'reversal', 'fee', 'unknown']),
    rewardCurrencyId: z.string().min(1).optional(),
    units: ratioSchema.optional(),
    valueMinor: z.number().int().safe().optional(),
    description: z.string().optional(),
    sourceRowHash: z.string().trim().min(1),
    mappingStatus: z.enum(['mapped', 'unmapped', 'ambiguous', 'excluded']),
    raw: z.unknown().optional(),
  })
  .superRefine((value, context) => {
    if (value.mappingStatus === 'mapped' && !value.rewardCurrencyId)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'mapped statement lines require rewardCurrencyId',
      });
    if (value.kind === 'unknown' && value.mappingStatus === 'mapped')
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'unknown statement line kinds require explicit unmapped or ambiguous status',
      });
    if (
      (value.kind === 'earned' ||
        value.kind === 'redemption' ||
        value.kind === 'adjustment' ||
        value.kind === 'reversal') &&
      !value.units
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${value.kind} statement lines require reward units`,
      });
  });

export const rewardStatementEarnedUnitSchema = rewardStatementLineSchema.refine(
  (value): value is RewardStatementEarnedUnit =>
    value.kind === 'earned' && value.rewardCurrencyId !== undefined && value.units !== undefined,
  'Expected a mapped earned-unit line',
);
export const rewardStatementRedemptionSchema = rewardStatementLineSchema.refine(
  (value): value is RewardStatementRedemption =>
    value.kind === 'redemption' &&
    value.rewardCurrencyId !== undefined &&
    value.units !== undefined,
  'Expected a mapped redemption line',
);
export const rewardStatementAdjustmentSchema = rewardStatementLineSchema.refine(
  (value): value is RewardStatementAdjustment =>
    (value.kind === 'adjustment' || value.kind === 'reversal') &&
    value.rewardCurrencyId !== undefined &&
    value.units !== undefined,
  'Expected a mapped adjustment or reversal line',
);

export const rewardStatementImportSchema: z.ZodType<RewardStatementImport> = z
  .object({
    issuer: z.string().trim().min(1),
    accountId: z.number().int().positive(),
    productId: z.string().min(1).optional(),
    productVersionId: z.string().min(1).optional(),
    importKey: z.string().trim().min(1),
    sourceName: z.string().optional(),
    importedAt: z.string().min(1).optional(),
    rawRows: z.array(z.unknown()),
    periods: z.array(rewardStatementPeriodSchema).min(1),
    lines: z.array(rewardStatementLineSchema),
  })
  .superRefine((value, context) => {
    const periods = new Map<string, RewardStatementPeriod>();
    for (const period of value.periods) {
      if (period.accountId !== value.accountId || period.issuer !== value.issuer)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `period ${period.periodKey} does not match import identity`,
        });
      if (
        period.productId !== value.productId ||
        period.productVersionId !== value.productVersionId
      )
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `period ${period.periodKey} does not match product identity`,
        });
      if (periods.has(period.periodKey))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `duplicate period key ${period.periodKey}`,
        });
      periods.set(period.periodKey, period);
    }
    const lineIds = new Set<string>();
    const sourceHashes = new Set<string>();
    for (const line of value.lines) {
      const period = periods.get(line.periodKey);
      if (!period)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines'],
          message: `line ${line.lineId} references unknown period ${line.periodKey}`,
        });
      else if (line.postedDate < period.periodFrom || line.postedDate > period.periodTo)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines'],
          message: `line ${line.lineId} falls outside period ${line.periodKey}`,
        });
      if (lineIds.has(line.lineId))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines'],
          message: `duplicate line id ${line.lineId}`,
        });
      if (sourceHashes.has(line.sourceRowHash))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines'],
          message: `duplicate source row hash ${line.sourceRowHash}`,
        });
      lineIds.add(line.lineId);
      sourceHashes.add(line.sourceRowHash);
    }
    for (const period of value.periods) {
      const periodLines = value.lines.filter((line) => line.periodKey === period.periodKey);
      const totals = period.totals;
      if (!totals || periodLines.some((line) => line.mappingStatus !== 'mapped')) continue;
      const earned = sumUnits(periodLines, ['earned']);
      const redeemed = sumUnits(periodLines, ['redemption']);
      const adjusted = sumUnits(periodLines, ['adjustment', 'reversal']);
      if (totals.earnedUnits && !sameRatio(totals.earnedUnits, ratio(earned)))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `earned total does not match mapped lines for period ${period.periodKey}`,
        });
      if (totals.redeemedUnits && !sameRatio(totals.redeemedUnits, ratio(redeemed)))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `redemption total does not match mapped lines for period ${period.periodKey}`,
        });
      if (totals.adjustedUnits && !sameRatio(totals.adjustedUnits, ratio(adjusted)))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `adjustment total does not match mapped lines for period ${period.periodKey}`,
        });
      const earnedValue = sumValues(periodLines, ['earned', 'adjustment', 'reversal']);
      const redeemedValue = sumValues(periodLines, ['redemption']);
      if (totals.earnedValueMinor !== undefined && totals.earnedValueMinor !== earnedValue)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `earned value total does not match mapped lines for period ${period.periodKey}`,
        });
      if (totals.redeemedValueMinor !== undefined && totals.redeemedValueMinor !== redeemedValue)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periods'],
          message: `redemption value total does not match mapped lines for period ${period.periodKey}`,
        });
    }
  });

export function parseRewardStatementPeriod(value: unknown): RewardStatementPeriod {
  return rewardStatementPeriodSchema.parse(value);
}

export function parseRewardStatementLine(value: unknown): RewardStatementLine {
  return rewardStatementLineSchema.parse(value);
}

export function parseRewardStatementEarnedUnit(value: unknown): RewardStatementEarnedUnit {
  return rewardStatementEarnedUnitSchema.parse(value);
}

export function parseRewardStatementRedemption(value: unknown): RewardStatementRedemption {
  return rewardStatementRedemptionSchema.parse(value);
}

export function parseRewardStatementAdjustment(value: unknown): RewardStatementAdjustment {
  return rewardStatementAdjustmentSchema.parse(value);
}

export function parseRewardStatementImport(value: unknown): RewardStatementImport {
  return rewardStatementImportSchema.parse(value);
}

type Fraction = { numerator: bigint; denominator: bigint };

function gcd(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a === 0n ? 1n : a;
}

function reduce(value: Fraction): Fraction {
  const divisor = gcd(value.numerator, value.denominator);
  return { numerator: value.numerator / divisor, denominator: value.denominator / divisor };
}

function add(left: Fraction, right: Fraction): Fraction {
  return reduce({
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  });
}

function subtract(left: Fraction, right: Fraction): Fraction {
  return add(left, { numerator: -right.numerator, denominator: right.denominator });
}

function fraction(value: RewardRatio | undefined): Fraction {
  return value
    ? reduce({ numerator: BigInt(value.numerator), denominator: BigInt(value.denominator) })
    : { numerator: 0n, denominator: 1n };
}

function sameRatio(left: RewardRatio, right: RewardRatio): boolean {
  return (
    BigInt(left.numerator) * BigInt(right.denominator) ===
    BigInt(right.numerator) * BigInt(left.denominator)
  );
}

function sumUnits(
  lines: readonly RewardStatementLine[],
  kinds: readonly RewardStatementLineKind[],
): Fraction {
  return lines.reduce((total, line) => {
    if (!kinds.includes(line.kind) || !line.units) return total;
    const units = fraction(line.units);
    const signed =
      line.kind === 'reversal' && units.numerator > 0n
        ? { numerator: -units.numerator, denominator: units.denominator }
        : units;
    return add(total, signed);
  }, fraction(undefined));
}

function sumValues(
  lines: readonly RewardStatementLine[],
  kinds: readonly RewardStatementLineKind[],
): number {
  return lines.reduce(
    (total, line) =>
      kinds.includes(line.kind) && line.valueMinor !== undefined ? total + line.valueMinor : total,
    0,
  );
}

function ratio(value: Fraction): RewardRatio {
  const numerator = Number(value.numerator);
  const denominator = Number(value.denominator);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator))
    throw new Error('Statement reconciliation exceeded safe integer limits');
  return { numerator, denominator };
}

function hasValue(value: number | undefined): value is number {
  return value !== undefined;
}

/** Compare one normalized statement period to one immutable optimizer estimate. */
export function reconcileRewardStatement(
  period: RewardStatementPeriod,
  lines: readonly RewardStatementLine[],
  estimate?: RewardStatementEstimate,
): RewardStatementReconciliation {
  const reasons = new Set<RewardReconciliationReason>();
  const includedLineIds: string[] = [];
  const excludedLineIds: string[] = [];
  let actualUnits: Fraction | undefined;
  let actualValueMinor: number | undefined;

  for (const line of lines) {
    if (line.mappingStatus !== 'mapped') {
      excludedLineIds.push(line.lineId);
      if (line.mappingStatus === 'unmapped') reasons.add('UNMAPPED_LINE');
      if (line.mappingStatus === 'ambiguous') reasons.add('AMBIGUOUS_LINE');
      if (line.mappingStatus === 'excluded') reasons.add('EXCLUDED_LINE');
      if (!line.rewardCurrencyId) reasons.add('UNMAPPED_REWARD_CURRENCY');
      if (line.kind === 'unknown') reasons.add('UNRECOGNIZED_LINE_KIND');
      continue;
    }
    if (line.kind === 'fee') {
      excludedLineIds.push(line.lineId);
      reasons.add('EXCLUDED_LINE');
      continue;
    }
    includedLineIds.push(line.lineId);
    if (line.kind === 'earned' || line.kind === 'adjustment' || line.kind === 'reversal')
      actualUnits = add(actualUnits ?? fraction(undefined), sumUnits([line], [line.kind]));
    if (
      (line.kind === 'earned' || line.kind === 'adjustment' || line.kind === 'reversal') &&
      hasValue(line.valueMinor)
    )
      actualValueMinor = (actualValueMinor ?? 0) + line.valueMinor;
  }

  if (includedLineIds.length === 0) reasons.add('NO_MAPPED_LINES');
  if (period.status === 'partial') reasons.add('PARTIAL_PERIOD');
  if (period.status === 'unknown') reasons.add('UNKNOWN_PERIOD');
  if (!estimate) reasons.add('NO_OPTIMIZER_ESTIMATE');
  if (
    estimate &&
    (estimate.periodFrom !== period.periodFrom || estimate.periodTo !== period.periodTo)
  )
    reasons.add('PERIOD_MISMATCH');

  const estimatedUnits = estimate?.estimatedUnits;
  const exactUnitVariance =
    estimatedUnits && actualUnits
      ? ratio(subtract(actualUnits, fraction(estimatedUnits)))
      : undefined;
  if (!estimatedUnits) reasons.add('UNAVAILABLE_UNIT_ESTIMATE');
  if (exactUnitVariance && exactUnitVariance.numerator !== 0) reasons.add('UNIT_VARIANCE');

  const valueKnown = estimate?.valueKnown !== false && estimate?.estimatedValueMinor !== undefined;
  const valueVariance =
    valueKnown && actualValueMinor !== undefined
      ? actualValueMinor - estimate!.estimatedValueMinor!
      : undefined;
  if (valueVariance === undefined) reasons.add('UNAVAILABLE_REWARD_VALUE');
  else if (valueVariance !== 0) reasons.add('VALUE_VARIANCE');

  let status: RewardReconciliationStatus;
  if (includedLineIds.length === 0) status = 'excluded';
  else if (!estimate) status = 'unmatched';
  else if (
    reasons.has('UNMAPPED_LINE') ||
    reasons.has('AMBIGUOUS_LINE') ||
    reasons.has('PARTIAL_PERIOD') ||
    reasons.has('UNKNOWN_PERIOD') ||
    reasons.has('PERIOD_MISMATCH') ||
    reasons.has('UNRECOGNIZED_LINE_KIND')
  )
    status = 'ambiguous';
  else status = 'matched';

  return {
    periodKey: period.periodKey,
    status,
    ...(estimatedUnits ? { estimatedUnits } : {}),
    ...(actualUnits ? { actualUnits: ratio(actualUnits) } : {}),
    ...(exactUnitVariance ? { unitVariance: exactUnitVariance } : {}),
    ...(estimate?.estimatedValueMinor !== undefined
      ? { estimatedValueMinor: estimate.estimatedValueMinor }
      : {}),
    ...(actualValueMinor !== undefined ? { actualValueMinor } : {}),
    ...(valueVariance !== undefined ? { valueVarianceMinor: valueVariance } : {}),
    includedLineIds,
    excludedLineIds,
    reasons: [...reasons],
  };
}
