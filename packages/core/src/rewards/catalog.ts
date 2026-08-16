import type { RewardProductVersion, RewardRelationshipProgramVersion } from './types.js';
import { REWARD_CATEGORIES } from './categories.js';

export interface RewardCatalogProduct {
  id: string;
  issuer: string;
  slug: string;
  productKind: 'credit_card' | 'debit_card';
  versions: readonly RewardProductVersion[];
}

export interface RewardRelationshipCatalogProgram {
  id: string;
  issuer: string;
  slug: string;
  versions: readonly RewardRelationshipProgramVersion[];
}

export type RewardCatalogIssueSeverity = 'error' | 'warning';

export type RewardCatalogIssueCode =
  | 'DUPLICATE_PRODUCT_ID'
  | 'DUPLICATE_SLUG'
  | 'DUPLICATE_VERSION_ID'
  | 'PRODUCT_ID_MISMATCH'
  | 'INVALID_EFFECTIVE_DATE'
  | 'OVERLAPPING_VERSIONS'
  | 'INVALID_VERSION_LINK'
  | 'DUPLICATE_RULE_ID'
  | 'UNKNOWN_BASE_RULE'
  | 'INVALID_BASE_RULE_KIND'
  | 'UNKNOWN_FALLBACK_RULE'
  | 'RULE_CYCLE'
  | 'INVALID_RATIO'
  | 'DUPLICATE_REDEMPTION_OPTION_ID'
  | 'UNKNOWN_REDEMPTION_OPTION'
  | 'INVALID_REDEMPTION_OPTION'
  | 'DUPLICATE_TRANSFER_BONUS_ID'
  | 'INVALID_TRANSFER_TERMS'
  | 'DUPLICATE_ACQUISITION_OFFER_ID'
  | 'INVALID_ACQUISITION_OFFER'
  | 'INVALID_CAP'
  | 'INVALID_CATEGORY_RULE'
  | 'DUPLICATE_ACTIVATION_WORKFLOW_ID'
  | 'UNKNOWN_ACTIVATION_ELECTION'
  | 'INVALID_ACTIVATION_WORKFLOW'
  | 'UNSAFE_ACTIVATION_URL'
  | 'DUPLICATE_COST_ID'
  | 'INVALID_FOREIGN_TRANSACTION_FEE'
  | 'MISSING_SOURCE'
  | 'DUPLICATE_SOURCE_ID'
  | 'UNSAFE_SOURCE_URL'
  | 'INVALID_SOURCE_DATE'
  | 'STALE_SOURCE'
  | 'DUPLICATE_RELATIONSHIP_PROGRAM_ID'
  | 'DUPLICATE_RELATIONSHIP_SLUG'
  | 'DUPLICATE_RELATIONSHIP_VERSION_ID'
  | 'RELATIONSHIP_PROGRAM_ID_MISMATCH'
  | 'INVALID_RELATIONSHIP_EFFECTIVE_DATE'
  | 'OVERLAPPING_RELATIONSHIP_VERSIONS'
  | 'INVALID_RELATIONSHIP_VERSION_LINK'
  | 'DUPLICATE_RELATIONSHIP_TIER_ID'
  | 'INVALID_RELATIONSHIP_THRESHOLD'
  | 'DUPLICATE_RELATIONSHIP_BENEFIT_ID'
  | 'INVALID_RELATIONSHIP_BENEFIT'
  | 'UNKNOWN_RELATIONSHIP_PRODUCT'
  | 'UNKNOWN_RELATIONSHIP_RULE'
  | 'UNKNOWN_RELATIONSHIP_COST';

export interface RewardCatalogIssue {
  code: RewardCatalogIssueCode;
  severity: RewardCatalogIssueSeverity;
  message: string;
  productId?: string;
  versionId?: string;
  ruleId?: string;
  programId?: string;
  programVersionId?: string;
  tierId?: string;
  benefitId?: string;
}

export interface RewardCatalogValidationOptions {
  /** Date used for source freshness checks. Defaults to no freshness check. */
  asOf?: string;
  /** Maximum age for reviewed sources. Omit to skip the freshness warning. */
  maxSourceAgeDays?: number;
  /** Built-in catalog entries should have at least one official source. */
  requireSources?: boolean;
}

export interface RewardCatalogReviewDue {
  catalogKind: 'product' | 'relationship_program';
  catalogId: string;
  productId?: string;
  programId?: string;
  versionId: string;
  displayName: string;
  lastReviewedAt: string | null;
  ageDays: number | null;
  reason: 'missing_source' | 'invalid_review_date' | 'stale';
}

export interface RewardCatalogReviewDueOptions {
  asOf: string;
  maxAgeDays?: number;
}

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function validIsoDate(value: string): boolean {
  if (!isoDatePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function daysBetween(from: string, to: string): number {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function issue(
  code: RewardCatalogIssueCode,
  message: string,
  context: Omit<RewardCatalogIssue, 'code' | 'severity' | 'message'> = {},
  severity: RewardCatalogIssueSeverity = 'error',
): RewardCatalogIssue {
  return { code, severity, message, ...context };
}

function intervalsOverlap(
  first: Pick<
    RewardRelationshipProgramVersion | RewardProductVersion,
    'effectiveFrom' | 'effectiveTo'
  >,
  second: Pick<
    RewardRelationshipProgramVersion | RewardProductVersion,
    'effectiveFrom' | 'effectiveTo'
  >,
): boolean {
  return (
    (first.effectiveTo === undefined || second.effectiveFrom <= first.effectiveTo) &&
    (second.effectiveTo === undefined || first.effectiveFrom <= second.effectiveTo)
  );
}

function validRelationshipRatio(
  ratio: { numerator: number; denominator: number },
  positive = false,
): boolean {
  return (
    Number.isInteger(ratio.numerator) &&
    ratio.numerator >= (positive ? 1 : 0) &&
    Number.isInteger(ratio.denominator) &&
    ratio.denominator > 0
  );
}

/**
 * Validate semantic catalog invariants before seeding or shipping a snapshot.
 * The evaluator still validates individual rules at runtime; this check is
 * intentionally catalog-wide so one malformed release cannot hide in a later
 * product/version branch.
 */
export function validateRewardCatalog(
  catalog: readonly RewardCatalogProduct[],
  options: RewardCatalogValidationOptions = {},
): readonly RewardCatalogIssue[] {
  const issues: RewardCatalogIssue[] = [];
  const productIds = new Set<string>();
  const slugs = new Set<string>();
  const versionIds = new Set<string>();
  const sourceIds = new Set<string>();
  const asOf = options.asOf;
  const maxSourceAgeDays = options.maxSourceAgeDays;
  const requireSources = options.requireSources ?? true;

  if (asOf !== undefined && !validIsoDate(asOf))
    issues.push(issue('INVALID_SOURCE_DATE', `Catalog validation date is not ISO: ${asOf}`));
  if (
    maxSourceAgeDays !== undefined &&
    (!Number.isInteger(maxSourceAgeDays) || maxSourceAgeDays < 0)
  )
    issues.push(issue('STALE_SOURCE', 'maxSourceAgeDays must be a non-negative integer'));

  for (const product of catalog) {
    const productContext = { productId: product.id };
    if (productIds.has(product.id))
      issues.push(
        issue('DUPLICATE_PRODUCT_ID', `Duplicate product id: ${product.id}`, productContext),
      );
    productIds.add(product.id);
    if (slugs.has(product.slug))
      issues.push(
        issue('DUPLICATE_SLUG', `Duplicate product slug: ${product.slug}`, productContext),
      );
    slugs.add(product.slug);

    const orderedVersions = [...product.versions].sort((a, b) =>
      a.effectiveFrom.localeCompare(b.effectiveFrom),
    );
    for (let index = 0; index < orderedVersions.length; index++) {
      const version = orderedVersions[index]!;
      const versionContext = { productId: product.id, versionId: version.id };
      if (versionIds.has(version.id))
        issues.push(
          issue('DUPLICATE_VERSION_ID', `Duplicate version id: ${version.id}`, versionContext),
        );
      versionIds.add(version.id);
      if (version.productId !== product.id)
        issues.push(
          issue(
            'PRODUCT_ID_MISMATCH',
            `Version ${version.id} belongs to ${version.productId}, not ${product.id}`,
            versionContext,
          ),
        );
      if (!validIsoDate(version.effectiveFrom))
        issues.push(
          issue(
            'INVALID_EFFECTIVE_DATE',
            `Invalid effective-from date: ${version.effectiveFrom}`,
            versionContext,
          ),
        );
      if (version.effectiveTo !== undefined && !validIsoDate(version.effectiveTo))
        issues.push(
          issue(
            'INVALID_EFFECTIVE_DATE',
            `Invalid effective-to date: ${version.effectiveTo}`,
            versionContext,
          ),
        );
      if (
        version.effectiveTo !== undefined &&
        validIsoDate(version.effectiveFrom) &&
        validIsoDate(version.effectiveTo) &&
        version.effectiveTo < version.effectiveFrom
      )
        issues.push(
          issue(
            'INVALID_EFFECTIVE_DATE',
            `Version ends before it starts: ${version.effectiveFrom}–${version.effectiveTo}`,
            versionContext,
          ),
        );
      const previous = orderedVersions[index - 1];
      if (
        previous &&
        (previous.effectiveTo === undefined || version.effectiveFrom <= previous.effectiveTo)
      )
        issues.push(
          issue(
            'OVERLAPPING_VERSIONS',
            `Versions ${previous.id} and ${version.id} overlap`,
            versionContext,
          ),
        );
      if (
        version.supersedesVersionId &&
        !product.versions.some((item) => item.id === version.supersedesVersionId)
      )
        issues.push(
          issue(
            'INVALID_VERSION_LINK',
            `Superseded version is not in product: ${version.supersedesVersionId}`,
            versionContext,
          ),
        );

      const ruleIds = new Set<string>();
      const redemptionOptionIds = new Set<string>();
      for (const option of version.redemptionOptions ?? []) {
        if (redemptionOptionIds.has(option.id))
          issues.push(
            issue(
              'DUPLICATE_REDEMPTION_OPTION_ID',
              `Duplicate redemption option id: ${option.id}`,
              versionContext,
            ),
          );
        redemptionOptionIds.add(option.id);
        if (
          !Number.isInteger(option.value.numerator) ||
          option.value.numerator < 0 ||
          !Number.isInteger(option.value.denominator) ||
          option.value.denominator <= 0
        )
          issues.push(
            issue(
              'INVALID_REDEMPTION_OPTION',
              `Redemption option ${option.id} has an invalid value ratio`,
              versionContext,
            ),
          );
        if (option.minimumRedemptionUnits) {
          if (
            !Number.isInteger(option.minimumRedemptionUnits.numerator) ||
            option.minimumRedemptionUnits.numerator <= 0 ||
            !Number.isInteger(option.minimumRedemptionUnits.denominator) ||
            option.minimumRedemptionUnits.denominator <= 0
          )
            issues.push(
              issue(
                'INVALID_TRANSFER_TERMS',
                `Redemption option ${option.id} has an invalid minimum redemption increment`,
                versionContext,
              ),
            );
        }
        if (option.transfer) {
          const transfer = option.transfer;
          if (
            !Number.isInteger(transfer.ratio.numerator) ||
            transfer.ratio.numerator <= 0 ||
            !Number.isInteger(transfer.ratio.denominator) ||
            transfer.ratio.denominator <= 0
          )
            issues.push(
              issue(
                'INVALID_TRANSFER_TERMS',
                `Transfer option ${option.id} has an invalid transfer ratio`,
                versionContext,
              ),
            );
          if (
            transfer.minimumTransferUnits &&
            (!Number.isInteger(transfer.minimumTransferUnits.numerator) ||
              transfer.minimumTransferUnits.numerator <= 0 ||
              !Number.isInteger(transfer.minimumTransferUnits.denominator) ||
              transfer.minimumTransferUnits.denominator <= 0)
          )
            issues.push(
              issue(
                'INVALID_TRANSFER_TERMS',
                `Transfer option ${option.id} has an invalid minimum transfer increment`,
                versionContext,
              ),
            );
          if (transfer.expirationDays !== undefined && transfer.expirationDays < 0)
            issues.push(
              issue(
                'INVALID_TRANSFER_TERMS',
                `Transfer option ${option.id} has a negative expiration period`,
                versionContext,
              ),
            );
          const bonusIds = new Set<string>();
          for (const bonus of transfer.bonuses ?? []) {
            if (bonusIds.has(bonus.id))
              issues.push(
                issue(
                  'DUPLICATE_TRANSFER_BONUS_ID',
                  `Transfer option ${option.id} repeats bonus ${bonus.id}`,
                  versionContext,
                ),
              );
            bonusIds.add(bonus.id);
            if (
              !validIsoDate(bonus.effectiveFrom) ||
              (bonus.effectiveTo !== undefined && !validIsoDate(bonus.effectiveTo)) ||
              (bonus.effectiveTo !== undefined && bonus.effectiveTo < bonus.effectiveFrom) ||
              !Number.isInteger(bonus.bonusRate.numerator) ||
              bonus.bonusRate.numerator < 0 ||
              !Number.isInteger(bonus.bonusRate.denominator) ||
              bonus.bonusRate.denominator <= 0
            )
              issues.push(
                issue(
                  'INVALID_TRANSFER_TERMS',
                  `Transfer bonus ${bonus.id} on ${option.id} has invalid dates or rate`,
                  versionContext,
                ),
              );
          }
        }
      }
      const acquisitionOfferIds = new Set<string>();
      for (const offer of version.acquisitionOffers ?? []) {
        if (acquisitionOfferIds.has(offer.id))
          issues.push(
            issue(
              'DUPLICATE_ACQUISITION_OFFER_ID',
              `Duplicate acquisition offer id: ${offer.id}`,
              versionContext,
            ),
          );
        acquisitionOfferIds.add(offer.id);
        if (
          !validIsoDate(offer.effectiveFrom) ||
          (offer.effectiveTo !== undefined && !validIsoDate(offer.effectiveTo)) ||
          (offer.effectiveTo !== undefined && offer.effectiveTo < offer.effectiveFrom) ||
          !Number.isInteger(offer.minimumSpendMinor) ||
          offer.minimumSpendMinor <= 0 ||
          !Number.isInteger(offer.spendWindowDays) ||
          offer.spendWindowDays <= 0 ||
          (offer.payoutDelayDays !== undefined &&
            (!Number.isInteger(offer.payoutDelayDays) || offer.payoutDelayDays < 0)) ||
          (offer.firstYearFeeWaiverMinor !== undefined &&
            (!Number.isInteger(offer.firstYearFeeWaiverMinor) || offer.firstYearFeeWaiverMinor < 0))
        )
          issues.push(
            issue(
              'INVALID_ACQUISITION_OFFER',
              `Acquisition offer ${offer.id} has invalid dates, window, or fee terms`,
              versionContext,
            ),
          );
        if (
          offer.bonus &&
          (!Number.isInteger(offer.bonus.units.numerator) ||
            offer.bonus.units.numerator <= 0 ||
            !Number.isInteger(offer.bonus.units.denominator) ||
            offer.bonus.units.denominator <= 0)
        )
          issues.push(
            issue(
              'INVALID_ACQUISITION_OFFER',
              `Acquisition offer ${offer.id} has an invalid bonus ratio`,
              versionContext,
            ),
          );
        const requirementKeys = new Set<string>();
        for (const requirement of offer.requirements ?? []) {
          if (requirementKeys.has(requirement.key))
            issues.push(
              issue(
                'INVALID_ACQUISITION_OFFER',
                `Acquisition offer ${offer.id} repeats requirement ${requirement.key}`,
                versionContext,
              ),
            );
          requirementKeys.add(requirement.key);
        }
        const includedCategories = new Set(offer.qualification?.rewardCategoryIds ?? []);
        const knownCategoryIds = new Set(REWARD_CATEGORIES.map((category) => category.id));
        for (const categoryId of [
          ...(offer.qualification?.rewardCategoryIds ?? []),
          ...(offer.qualification?.excludedRewardCategoryIds ?? []),
        ])
          if (!knownCategoryIds.has(categoryId))
            issues.push(
              issue(
                'INVALID_ACQUISITION_OFFER',
                `Acquisition offer ${offer.id} references unknown reward category ${categoryId}`,
                versionContext,
              ),
            );
        for (const currency of offer.qualification?.currencies ?? [])
          if (!/^[A-Z]{3}$/.test(currency))
            issues.push(
              issue(
                'INVALID_ACQUISITION_OFFER',
                `Acquisition offer ${offer.id} has an invalid currency code ${currency}`,
                versionContext,
              ),
            );
        for (const categoryId of offer.qualification?.excludedRewardCategoryIds ?? [])
          if (includedCategories.has(categoryId))
            issues.push(
              issue(
                'INVALID_ACQUISITION_OFFER',
                `Acquisition offer ${offer.id} both includes and excludes ${categoryId}`,
                versionContext,
              ),
            );
      }
      for (const rule of version.rules) {
        const ruleContext = { ...versionContext, ruleId: rule.id };
        if (ruleIds.has(rule.id))
          issues.push(issue('DUPLICATE_RULE_ID', `Duplicate rule id: ${rule.id}`, ruleContext));
        ruleIds.add(rule.id);
        if (
          !Number.isInteger(rule.earnRate.numerator) ||
          rule.earnRate.numerator < 0 ||
          !Number.isInteger(rule.earnRate.denominator) ||
          rule.earnRate.denominator <= 0 ||
          !Number.isInteger(rule.redemptionValue.numerator) ||
          rule.redemptionValue.numerator < 0 ||
          !Number.isInteger(rule.redemptionValue.denominator) ||
          rule.redemptionValue.denominator <= 0
        )
          issues.push(
            issue(
              'INVALID_RATIO',
              `Rule ${rule.id} has an invalid earn or redemption ratio`,
              ruleContext,
            ),
          );
        if (rule.redemptionOptionId) {
          const option = (version.redemptionOptions ?? []).find(
            (candidate) => candidate.id === rule.redemptionOptionId,
          );
          if (!option)
            issues.push(
              issue(
                'UNKNOWN_REDEMPTION_OPTION',
                `Rule ${rule.id} references missing redemption option ${rule.redemptionOptionId}`,
                ruleContext,
              ),
            );
          else if (option.rewardCurrencyId !== rule.rewardCurrencyId)
            issues.push(
              issue(
                'INVALID_REDEMPTION_OPTION',
                `Redemption option ${option.id} uses ${option.rewardCurrencyId}, but rule ${rule.id} earns ${rule.rewardCurrencyId}`,
                ruleContext,
              ),
            );
        }
        if (rule.scope === 'reward_categories') {
          if (!rule.categoryIds || rule.categoryIds.length === 0)
            issues.push(
              issue(
                'INVALID_CATEGORY_RULE',
                `Category rule ${rule.id} must name at least one reward category`,
                ruleContext,
              ),
            );
          else {
            const knownCategoryIds = new Set(REWARD_CATEGORIES.map((category) => category.id));
            const seenCategoryIds = new Set<string>();
            for (const categoryId of rule.categoryIds) {
              if (!knownCategoryIds.has(categoryId))
                issues.push(
                  issue(
                    'INVALID_CATEGORY_RULE',
                    `Category rule ${rule.id} references unknown reward category ${categoryId}`,
                    ruleContext,
                  ),
                );
              if (seenCategoryIds.has(categoryId))
                issues.push(
                  issue(
                    'INVALID_CATEGORY_RULE',
                    `Category rule ${rule.id} repeats reward category ${categoryId}`,
                    ruleContext,
                  ),
                );
              seenCategoryIds.add(categoryId);
            }
          }
        }
        if (rule.electionKey && rule.scope !== 'reward_categories')
          issues.push(
            issue(
              'INVALID_CATEGORY_RULE',
              `Rule ${rule.id} references an election but is not category-scoped`,
              ruleContext,
            ),
          );
        if (rule.cap) {
          if (!Number.isInteger(rule.cap.amountMinor) || rule.cap.amountMinor <= 0)
            issues.push(
              issue('INVALID_CAP', `Rule ${rule.id} has an invalid cap amount`, ruleContext),
            );
          if (rule.cap.period === 'cardmember_year' && !rule.cap.anchorDate)
            issues.push(
              issue(
                'INVALID_CAP',
                `Cardmember-year cap ${rule.cap.id} is missing an anchor date`,
                ruleContext,
              ),
            );
          if (rule.cap.anchorDate && !validIsoDate(rule.cap.anchorDate))
            issues.push(
              issue('INVALID_CAP', `Cap ${rule.cap.id} has an invalid anchor date`, ruleContext),
            );
        }
      }
      const baseRule = version.rules.find((rule) => rule.id === version.baseRuleId);
      if (!baseRule)
        issues.push(
          issue(
            'UNKNOWN_BASE_RULE',
            `Base reward rule is missing: ${version.baseRuleId}`,
            versionContext,
          ),
        );
      else if (baseRule.kind !== 'base')
        issues.push(
          issue(
            'INVALID_BASE_RULE_KIND',
            `Base rule ${baseRule.id} is ${baseRule.kind}`,
            versionContext,
          ),
        );
      for (const rule of version.rules) {
        if (rule.fallbackRuleId && !ruleIds.has(rule.fallbackRuleId))
          issues.push(
            issue('UNKNOWN_FALLBACK_RULE', `Fallback rule is missing: ${rule.fallbackRuleId}`, {
              ...versionContext,
              ruleId: rule.id,
            }),
          );
        const visited = new Set<string>();
        let next: string | undefined = rule.id;
        while (next) {
          if (visited.has(next)) {
            issues.push(
              issue('RULE_CYCLE', `Fallback cycle includes ${next}`, {
                ...versionContext,
                ruleId: rule.id,
              }),
            );
            break;
          }
          visited.add(next);
          next = version.rules.find((candidate) => candidate.id === next)?.fallbackRuleId;
        }
      }
      const electionKeys = new Set(
        version.rules.map((rule) => rule.electionKey).filter((key): key is string => Boolean(key)),
      );
      const workflowIds = new Set<string>();
      for (const workflow of version.activationWorkflows ?? []) {
        if (workflowIds.has(workflow.id))
          issues.push(
            issue(
              'DUPLICATE_ACTIVATION_WORKFLOW_ID',
              `Duplicate activation workflow id: ${workflow.id}`,
              versionContext,
            ),
          );
        workflowIds.add(workflow.id);
        if (
          !workflow.label.trim() ||
          workflow.electionKeys.length === 0 ||
          !Number.isInteger(workflow.activationWindowDays) ||
          workflow.activationWindowDays < 0
        )
          issues.push(
            issue(
              'INVALID_ACTIVATION_WORKFLOW',
              `Activation workflow ${workflow.id} has invalid metadata`,
              versionContext,
            ),
          );
        const seenElectionKeys = new Set<string>();
        for (const electionKey of workflow.electionKeys) {
          if (seenElectionKeys.has(electionKey))
            issues.push(
              issue(
                'INVALID_ACTIVATION_WORKFLOW',
                `Activation workflow ${workflow.id} repeats election ${electionKey}`,
                versionContext,
              ),
            );
          seenElectionKeys.add(electionKey);
          if (!electionKeys.has(electionKey))
            issues.push(
              issue(
                'UNKNOWN_ACTIVATION_ELECTION',
                `Activation workflow ${workflow.id} references unknown election ${electionKey}`,
                versionContext,
              ),
            );
        }
        if (workflow.helpUrl && !workflow.helpUrl.startsWith('https://'))
          issues.push(
            issue(
              'UNSAFE_ACTIVATION_URL',
              `Activation workflow ${workflow.id} help URL must use HTTPS`,
              versionContext,
            ),
          );
      }
      const costIds = new Set<string>();
      for (const cost of version.costs ?? []) {
        if (costIds.has(cost.id))
          issues.push(issue('DUPLICATE_COST_ID', `Duplicate cost id: ${cost.id}`, versionContext));
        costIds.add(cost.id);
      }
      const foreignFee = version.foreignTransactionFee;
      if (
        foreignFee &&
        (!foreignFee.id.trim() ||
          !foreignFee.label.trim() ||
          !Number.isInteger(foreignFee.rate.numerator) ||
          foreignFee.rate.numerator <= 0 ||
          !Number.isInteger(foreignFee.rate.denominator) ||
          foreignFee.rate.denominator <= 0 ||
          foreignFee.basis !== 'settled_amount' ||
          !['floor', 'nearest', 'ceil'].includes(foreignFee.rounding) ||
          !['reversed_with_refund', 'not_refunded', 'unknown'].includes(foreignFee.refundPolicy))
      )
        issues.push(
          issue(
            'INVALID_FOREIGN_TRANSACTION_FEE',
            `Version ${version.id} has invalid foreign transaction fee terms`,
            versionContext,
          ),
        );
      const sources = version.sources ?? [];
      if (requireSources && sources.length === 0)
        issues.push(issue('MISSING_SOURCE', `Version ${version.id} has no source`, versionContext));
      for (const source of sources) {
        if (sourceIds.has(source.id))
          issues.push(
            issue('DUPLICATE_SOURCE_ID', `Duplicate source id: ${source.id}`, versionContext),
          );
        sourceIds.add(source.id);
        if (!source.url.startsWith('https://'))
          issues.push(
            issue('UNSAFE_SOURCE_URL', `Source URL must use HTTPS: ${source.url}`, versionContext),
          );
        if (
          !validIsoDate(source.retrievedAt.slice(0, 10)) ||
          !validIsoDate(source.reviewedAt.slice(0, 10))
        )
          issues.push(
            issue('INVALID_SOURCE_DATE', `Source ${source.id} has an invalid date`, versionContext),
          );
        if (
          asOf &&
          maxSourceAgeDays !== undefined &&
          validIsoDate(source.reviewedAt.slice(0, 10))
        ) {
          const age = daysBetween(source.reviewedAt.slice(0, 10), asOf);
          if (age > maxSourceAgeDays)
            issues.push(
              issue(
                'STALE_SOURCE',
                `Source ${source.id} was reviewed ${age} days before ${asOf}`,
                versionContext,
                'warning',
              ),
            );
        }
      }
    }
  }
  return issues;
}

/** Validate issuer relationship timelines and their references into the product catalog. */
export function validateRewardRelationshipCatalog(
  programs: readonly RewardRelationshipCatalogProgram[],
  products: readonly RewardCatalogProduct[],
  options: RewardCatalogValidationOptions = {},
): readonly RewardCatalogIssue[] {
  const issues: RewardCatalogIssue[] = [];
  const programIds = new Set<string>();
  const slugs = new Set<string>();
  const versionIds = new Set<string>();
  const sourceIds = new Set<string>();
  const requireSources = options.requireSources ?? true;

  if (options.asOf !== undefined && !validIsoDate(options.asOf))
    issues.push(
      issue('INVALID_SOURCE_DATE', `Catalog validation date is not ISO: ${options.asOf}`),
    );
  if (
    options.maxSourceAgeDays !== undefined &&
    (!Number.isInteger(options.maxSourceAgeDays) || options.maxSourceAgeDays < 0)
  )
    issues.push(issue('STALE_SOURCE', 'maxSourceAgeDays must be a non-negative integer'));

  for (const program of programs) {
    const programContext = { programId: program.id };
    if (programIds.has(program.id))
      issues.push(
        issue(
          'DUPLICATE_RELATIONSHIP_PROGRAM_ID',
          `Duplicate relationship program id: ${program.id}`,
          programContext,
        ),
      );
    programIds.add(program.id);
    if (slugs.has(program.slug))
      issues.push(
        issue(
          'DUPLICATE_RELATIONSHIP_SLUG',
          `Duplicate relationship program slug: ${program.slug}`,
          programContext,
        ),
      );
    slugs.add(program.slug);

    const orderedVersions = [...program.versions].sort((a, b) =>
      a.effectiveFrom.localeCompare(b.effectiveFrom),
    );
    for (let versionIndex = 0; versionIndex < orderedVersions.length; versionIndex++) {
      const version = orderedVersions[versionIndex]!;
      const versionContext = {
        programId: program.id,
        programVersionId: version.id,
      };
      if (versionIds.has(version.id))
        issues.push(
          issue(
            'DUPLICATE_RELATIONSHIP_VERSION_ID',
            `Duplicate relationship version id: ${version.id}`,
            versionContext,
          ),
        );
      versionIds.add(version.id);
      if (version.programId !== program.id)
        issues.push(
          issue(
            'RELATIONSHIP_PROGRAM_ID_MISMATCH',
            `Relationship version ${version.id} belongs to ${version.programId}, not ${program.id}`,
            versionContext,
          ),
        );
      if (
        !validIsoDate(version.effectiveFrom) ||
        (version.effectiveTo !== undefined && !validIsoDate(version.effectiveTo)) ||
        (version.effectiveTo !== undefined && version.effectiveTo < version.effectiveFrom)
      )
        issues.push(
          issue(
            'INVALID_RELATIONSHIP_EFFECTIVE_DATE',
            `Relationship version ${version.id} has invalid effective dates`,
            versionContext,
          ),
        );
      const previous = orderedVersions[versionIndex - 1];
      if (
        previous &&
        (previous.effectiveTo === undefined || version.effectiveFrom <= previous.effectiveTo)
      )
        issues.push(
          issue(
            'OVERLAPPING_RELATIONSHIP_VERSIONS',
            `Relationship versions ${previous.id} and ${version.id} overlap`,
            versionContext,
          ),
        );
      if (
        version.supersedesVersionId &&
        !program.versions.some((candidate) => candidate.id === version.supersedesVersionId)
      )
        issues.push(
          issue(
            'INVALID_RELATIONSHIP_VERSION_LINK',
            `Superseded relationship version is not in program: ${version.supersedesVersionId}`,
            versionContext,
          ),
        );

      if (
        !/^[A-Z]{3}$/.test(version.currency) ||
        version.qualifyingAccountKinds.length === 0 ||
        new Set(version.qualifyingAccountKinds).size !== version.qualifyingAccountKinds.length ||
        (version.requiredAccountKinds !== undefined &&
          (new Set(version.requiredAccountKinds).size !== version.requiredAccountKinds.length ||
            version.requiredAccountKinds.some(
              (kind) => !version.qualifyingAccountKinds.includes(kind),
            ))) ||
        (version.measurementPolicy.method === 'daily_average' &&
          (!Number.isInteger(version.measurementPolicy.lookbackDays) ||
            version.measurementPolicy.lookbackDays <= 0)) ||
        (version.measurementPolicy.method === 'monthly_average' &&
          (!Number.isInteger(version.measurementPolicy.lookbackMonths) ||
            version.measurementPolicy.lookbackMonths <= 0))
      )
        issues.push(
          issue(
            'INVALID_RELATIONSHIP_BENEFIT',
            `Relationship version ${version.id} has invalid qualification or measurement terms`,
            versionContext,
          ),
        );

      const tierIds = new Set<string>();
      const thresholds = new Set<number>();
      const benefitIds = new Set<string>();
      let previousThreshold = -1;
      for (const tier of version.tiers) {
        const tierContext = { ...versionContext, tierId: tier.id };
        if (tierIds.has(tier.id))
          issues.push(
            issue(
              'DUPLICATE_RELATIONSHIP_TIER_ID',
              `Duplicate relationship tier id: ${tier.id}`,
              tierContext,
            ),
          );
        tierIds.add(tier.id);
        if (
          !Number.isSafeInteger(tier.minimumBalanceMinor) ||
          tier.minimumBalanceMinor < 0 ||
          thresholds.has(tier.minimumBalanceMinor) ||
          tier.minimumBalanceMinor <= previousThreshold
        )
          issues.push(
            issue(
              'INVALID_RELATIONSHIP_THRESHOLD',
              `Tier ${tier.id} has an overlapping or unordered balance threshold`,
              tierContext,
            ),
          );
        thresholds.add(tier.minimumBalanceMinor);
        previousThreshold = tier.minimumBalanceMinor;

        const priorities = new Set<number>();
        for (const benefit of tier.benefits) {
          const benefitContext = { ...tierContext, benefitId: benefit.id };
          if (benefitIds.has(benefit.id))
            issues.push(
              issue(
                'DUPLICATE_RELATIONSHIP_BENEFIT_ID',
                `Duplicate relationship benefit id: ${benefit.id}`,
                benefitContext,
              ),
            );
          benefitIds.add(benefit.id);
          if (
            !Number.isInteger(benefit.priority) ||
            benefit.priority < 0 ||
            priorities.has(benefit.priority)
          )
            issues.push(
              issue(
                'INVALID_RELATIONSHIP_BENEFIT',
                `Benefit ${benefit.id} has an invalid or ambiguous composition priority`,
                benefitContext,
              ),
            );
          priorities.add(benefit.priority);

          const product = products.find((candidate) => candidate.id === benefit.productId);
          if (!product) {
            issues.push(
              issue(
                'UNKNOWN_RELATIONSHIP_PRODUCT',
                `Benefit ${benefit.id} references unknown product ${benefit.productId}`,
                benefitContext,
              ),
            );
            continue;
          }
          const overlappingProductVersions = product.versions.filter((candidate) =>
            intervalsOverlap(version, candidate),
          );
          if (overlappingProductVersions.length === 0)
            issues.push(
              issue(
                'UNKNOWN_RELATIONSHIP_PRODUCT',
                `Benefit ${benefit.id} has no product version effective during ${version.id}`,
                benefitContext,
              ),
            );

          if (benefit.kind === 'reward_multiplier' || benefit.kind === 'reward_rate_addition') {
            if (
              benefit.ruleIds.length === 0 ||
              new Set(benefit.ruleIds).size !== benefit.ruleIds.length ||
              !validRelationshipRatio(
                benefit.kind === 'reward_multiplier' ? benefit.multiplier : benefit.rate,
                benefit.kind === 'reward_multiplier',
              )
            )
              issues.push(
                issue(
                  'INVALID_RELATIONSHIP_BENEFIT',
                  `Reward benefit ${benefit.id} has invalid targets or ratio`,
                  benefitContext,
                ),
              );
            for (const ruleId of benefit.ruleIds) {
              const matchingRules = overlappingProductVersions.flatMap((candidate) =>
                candidate.rules.filter((rule) => rule.id === ruleId),
              );
              if (matchingRules.length === 0)
                issues.push(
                  issue(
                    'UNKNOWN_RELATIONSHIP_RULE',
                    `Benefit ${benefit.id} references unknown effective rule ${ruleId}`,
                    { ...benefitContext, ruleId },
                  ),
                );
              if (
                benefit.kind === 'reward_rate_addition' &&
                matchingRules.some((rule) => rule.rewardCurrencyId !== benefit.rewardCurrencyId)
              )
                issues.push(
                  issue(
                    'INVALID_RELATIONSHIP_BENEFIT',
                    `Benefit ${benefit.id} currency does not match rule ${ruleId}`,
                    { ...benefitContext, ruleId },
                  ),
                );
            }
          } else {
            if (
              benefit.costIds.length === 0 ||
              new Set(benefit.costIds).size !== benefit.costIds.length ||
              (benefit.qualificationTiming !== 'period_start' &&
                benefit.qualificationTiming !== 'period_end') ||
              (benefit.kind === 'fee_credit' &&
                (!Number.isSafeInteger(benefit.amountMinor) || benefit.amountMinor <= 0))
            )
              issues.push(
                issue(
                  'INVALID_RELATIONSHIP_BENEFIT',
                  `Fee benefit ${benefit.id} has invalid targets or amount`,
                  benefitContext,
                ),
              );
            for (const costId of benefit.costIds)
              if (
                !overlappingProductVersions.some((candidate) =>
                  (candidate.costs ?? []).some((cost) => cost.id === costId),
                )
              )
                issues.push(
                  issue(
                    'UNKNOWN_RELATIONSHIP_COST',
                    `Benefit ${benefit.id} references unknown effective cost ${costId}`,
                    benefitContext,
                  ),
                );
          }
        }
      }
      if (version.tiers.length === 0)
        issues.push(
          issue(
            'INVALID_RELATIONSHIP_THRESHOLD',
            `Relationship version ${version.id} has no tiers`,
            versionContext,
          ),
        );

      const sources = version.sources ?? [];
      if (requireSources && sources.length === 0)
        issues.push(
          issue(
            'MISSING_SOURCE',
            `Relationship version ${version.id} has no source`,
            versionContext,
          ),
        );
      for (const source of sources) {
        if (sourceIds.has(source.id))
          issues.push(
            issue('DUPLICATE_SOURCE_ID', `Duplicate source id: ${source.id}`, versionContext),
          );
        sourceIds.add(source.id);
        if (!source.url.startsWith('https://'))
          issues.push(
            issue('UNSAFE_SOURCE_URL', `Source URL must use HTTPS: ${source.url}`, versionContext),
          );
        if (
          !validIsoDate(source.retrievedAt.slice(0, 10)) ||
          !validIsoDate(source.reviewedAt.slice(0, 10))
        )
          issues.push(
            issue('INVALID_SOURCE_DATE', `Source ${source.id} has an invalid date`, versionContext),
          );
        if (
          options.asOf &&
          options.maxSourceAgeDays !== undefined &&
          validIsoDate(source.reviewedAt.slice(0, 10))
        ) {
          const age = daysBetween(source.reviewedAt.slice(0, 10), options.asOf);
          if (age > options.maxSourceAgeDays)
            issues.push(
              issue(
                'STALE_SOURCE',
                `Source ${source.id} was reviewed ${age} days before ${options.asOf}`,
                versionContext,
                'warning',
              ),
            );
        }
      }
    }
  }
  return issues;
}

export function assertValidRewardRelationshipCatalog(
  programs: readonly RewardRelationshipCatalogProgram[],
  products: readonly RewardCatalogProduct[],
  options?: RewardCatalogValidationOptions,
): void {
  const issues = validateRewardRelationshipCatalog(programs, products, options).filter(
    (item) => item.severity === 'error',
  );
  if (issues.length > 0)
    throw new Error(
      `Reward relationship catalog validation failed:\n${issues.map((item) => item.message).join('\n')}`,
    );
}

export function assertValidRewardCatalog(
  catalog: readonly RewardCatalogProduct[],
  options?: RewardCatalogValidationOptions,
): void {
  const issues = validateRewardCatalog(catalog, options).filter(
    (item) => item.severity === 'error',
  );
  if (issues.length > 0)
    throw new Error(
      `Reward catalog validation failed:\n${issues.map((item) => item.message).join('\n')}`,
    );
}

/** Return versions that should be re-reviewed before the next catalog release. */
export function findRewardCatalogReviewDue(
  catalog: readonly RewardCatalogProduct[],
  options: RewardCatalogReviewDueOptions,
): readonly RewardCatalogReviewDue[] {
  const maxAgeDays = options.maxAgeDays ?? 365;
  const due: RewardCatalogReviewDue[] = [];
  for (const product of catalog) {
    for (const version of product.versions) {
      const reviewedDates = (version.sources ?? [])
        .map((source) => source.reviewedAt)
        .filter((date) => validIsoDate(date.slice(0, 10)))
        .sort();
      if (reviewedDates.length === 0) {
        due.push({
          catalogKind: 'product',
          catalogId: product.id,
          productId: product.id,
          versionId: version.id,
          displayName: version.displayName,
          lastReviewedAt: null,
          ageDays: null,
          reason: (version.sources ?? []).length === 0 ? 'missing_source' : 'invalid_review_date',
        });
        continue;
      }
      const lastReviewedAt = reviewedDates.at(-1)!;
      const ageDays = daysBetween(lastReviewedAt.slice(0, 10), options.asOf);
      if (ageDays > maxAgeDays)
        due.push({
          catalogKind: 'product',
          catalogId: product.id,
          productId: product.id,
          versionId: version.id,
          displayName: version.displayName,
          lastReviewedAt,
          ageDays,
          reason: 'stale',
        });
    }
  }
  return due.sort(
    (a, b) => (b.ageDays ?? Number.POSITIVE_INFINITY) - (a.ageDays ?? Number.POSITIVE_INFINITY),
  );
}

/** Return issuer relationship versions that should be re-reviewed before release. */
export function findRewardRelationshipCatalogReviewDue(
  programs: readonly RewardRelationshipCatalogProgram[],
  options: RewardCatalogReviewDueOptions,
): readonly RewardCatalogReviewDue[] {
  const maxAgeDays = options.maxAgeDays ?? 365;
  const due: RewardCatalogReviewDue[] = [];
  for (const program of programs) {
    for (const version of program.versions) {
      const reviewedDates = (version.sources ?? [])
        .map((source) => source.reviewedAt)
        .filter((date) => validIsoDate(date.slice(0, 10)))
        .sort();
      const base = {
        catalogKind: 'relationship_program' as const,
        catalogId: program.id,
        programId: program.id,
        versionId: version.id,
        displayName: version.displayName,
      };
      if (reviewedDates.length === 0) {
        due.push({
          ...base,
          lastReviewedAt: null,
          ageDays: null,
          reason: (version.sources ?? []).length === 0 ? 'missing_source' : 'invalid_review_date',
        });
        continue;
      }
      const lastReviewedAt = reviewedDates.at(-1)!;
      const ageDays = daysBetween(lastReviewedAt.slice(0, 10), options.asOf);
      if (ageDays > maxAgeDays) due.push({ ...base, lastReviewedAt, ageDays, reason: 'stale' });
    }
  }
  return due.sort(
    (a, b) => (b.ageDays ?? Number.POSITIVE_INFINITY) - (a.ageDays ?? Number.POSITIVE_INFINITY),
  );
}

const reviewDate = '2026-08-09T00:00:00Z';
const catalogDate = '2026-08-09';
const relationshipReviewDate = '2026-08-13T00:00:00Z';
const fidelityReviewDate = '2026-08-15T00:00:00Z';
const fidelityCatalogDate = '2026-08-15';

const chaseFreedomUnlimited: RewardCatalogProduct = {
  id: 'chase-freedom-unlimited',
  issuer: 'Chase',
  slug: 'chase-freedom-unlimited',
  productKind: 'credit_card',
  versions: [
    {
      id: 'chase-freedom-unlimited-v2026-08-09',
      productId: 'chase-freedom-unlimited',
      displayName: 'Chase Freedom Unlimited',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'chase-freedom-unlimited-v2026-08-09-base',
      rules: [
        {
          id: 'chase-freedom-unlimited-v2026-08-09-base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 200 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      acquisitionOffers: [
        {
          id: 'chase-freedom-unlimited-welcome-2026-08-09',
          label: '$200 after $500 in the first 3 months',
          status: 'available',
          effectiveFrom: catalogDate,
          minimumSpendMinor: 50_000,
          spendWindowDays: 90,
          bonus: {
            rewardCurrencyId: 'cash-usd',
            units: { numerator: 20_000, denominator: 1 },
          },
          requirements: [
            {
              key: 'chaseFreedomUnlimitedBonusWithin24Months',
              label: 'No new cardmember bonus for this card in the past 24 months',
              expected: false,
            },
          ],
        },
      ],
      sources: [
        {
          id: 'chase-freedom-unlimited-page-2026-08-09',
          url: 'https://creditcards.chase.com/cash-back-credit-cards/freedom/unlimited',
          title: 'Chase Freedom Unlimited product page',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Base catch-all rate only; category and portal bonuses are intentionally deferred from Phase 1.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const wellsFargoActiveCash: RewardCatalogProduct = {
  id: 'wells-fargo-active-cash',
  issuer: 'Wells Fargo',
  slug: 'wells-fargo-active-cash',
  productKind: 'credit_card',
  versions: [
    {
      id: 'wells-fargo-active-cash-v2026-08-09',
      productId: 'wells-fargo-active-cash',
      displayName: 'Wells Fargo Active Cash',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'wells-fargo-active-cash-v2026-08-09-base',
      rules: [
        {
          id: 'wells-fargo-active-cash-v2026-08-09-base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 2, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      acquisitionOffers: [
        {
          id: 'wells-fargo-active-cash-welcome-2026-08-09',
          label: '$200 after $500 in the first 3 months',
          status: 'available',
          effectiveFrom: catalogDate,
          minimumSpendMinor: 50_000,
          spendWindowDays: 90,
          bonus: {
            rewardCurrencyId: 'cash-usd',
            units: { numerator: 20_000, denominator: 1 },
          },
          requirements: [
            {
              key: 'wellsFargoBonusEligible',
              label: 'Issuer confirms the account is eligible for the current bonus',
              expected: true,
            },
          ],
        },
      ],
      sources: [
        {
          id: 'wells-fargo-active-cash-terms-2026-08-09',
          url: 'https://www.wellsfargo.com/credit-cards/active-cash/terms/?tabularIndicator=N',
          title: 'Wells Fargo Active Cash terms and conditions',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Terms describe two cents per dollar on net purchases; issuer exclusions and rounding are retained for later refinement.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const fidelityRewardsVisaSignature: RewardCatalogProduct = {
  id: 'fidelity-rewards-visa-signature',
  issuer: 'Fidelity',
  slug: 'fidelity-rewards-visa-signature',
  productKind: 'credit_card',
  versions: [
    {
      id: 'fidelity-rewards-visa-signature-v2026-08-15',
      productId: 'fidelity-rewards-visa-signature',
      displayName: 'Fidelity Rewards Visa Signature Card',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: fidelityCatalogDate,
      recordedAt: fidelityReviewDate,
      baseRuleId: 'fidelity-rewards-visa-signature-v2026-08-15-base',
      redemptionOptions: [
        {
          id: 'fidelity-rewards-visa-signature-v2026-08-15-account-deposit',
          label: 'Deposit into an eligible Fidelity account',
          kind: 'cash',
          rewardCurrencyId: 'fidelity-points',
          value: { numerator: 1, denominator: 1 },
          cashFloor: true,
        },
      ],
      rules: [
        {
          id: 'fidelity-rewards-visa-signature-v2026-08-15-base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 2, denominator: 100 },
          rewardCurrencyId: 'fidelity-points',
          redemptionValue: { numerator: 1, denominator: 1 },
          redemptionOptionId: 'fidelity-rewards-visa-signature-v2026-08-15-account-deposit',
          requirements: [
            {
              key: 'fidelityEligibleAccountOpen',
              label: 'Eligible Fidelity account open for reward deposits',
              expected: true,
            },
            {
              key: 'redemptionMethod',
              label: 'Deposit into an eligible Fidelity account selected',
              expected: 'fidelity_account_deposit',
            },
          ],
        },
      ],
      sources: [
        {
          id: 'fidelity-rewards-visa-signature-card-page-2026-08-15',
          url: 'https://www.fidelity.com/spend-save/visa-signature-card',
          title: 'Fidelity Rewards Visa Signature Card product page',
          retrievedAt: fidelityReviewDate,
          reviewedAt: fidelityReviewDate,
          notes:
            'Two points per dollar on eligible net purchases with no annual fee, no foreign transaction fee, no caps, and no category restrictions. The card is issued by Elan Financial Services; the issuer field records the consumer-facing Fidelity brand used for search.',
        },
        {
          id: 'fidelity-rewards-visa-signature-rewards-terms-2026-08-15',
          url: 'https://www.fidelity.com/spend-save/help-center/credit-card/rewards',
          title: 'Fidelity Visa Signature Card rewards overview',
          retrievedAt: fidelityReviewDate,
          reviewedAt: fidelityReviewDate,
          notes:
            'The 2% cash back value applies only to points redeemed as a deposit into an eligible Fidelity account, so the point value is modeled through that redemption option rather than as a flat rate. Points do not expire while the account remains open. Gift card, statement credit, merchandise, and travel redemptions are stated to carry different values and are intentionally omitted until each value has a primary source.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const robinhoodGold: RewardCatalogProduct = {
  id: 'robinhood-gold-card',
  issuer: 'Robinhood',
  slug: 'robinhood-gold-card',
  productKind: 'credit_card',
  versions: [
    {
      id: 'robinhood-gold-card-v2026-08-09',
      productId: 'robinhood-gold-card',
      displayName: 'Robinhood Gold Card',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'robinhood-gold-card-v2026-08-09-gold',
      redemptionOptions: [
        {
          id: 'robinhood-gold-card-v2026-08-09-brokerage-cashback',
          label: 'Brokerage cash back',
          kind: 'cash',
          rewardCurrencyId: 'robinhood-points',
          value: { numerator: 1, denominator: 1 },
          cashFloor: true,
        },
      ],
      rules: [
        {
          id: 'robinhood-gold-card-v2026-08-09-gold',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'robinhood-points',
          redemptionValue: { numerator: 1, denominator: 1 },
          redemptionOptionId: 'robinhood-gold-card-v2026-08-09-brokerage-cashback',
          requirements: [
            {
              key: 'robinhoodGoldActive',
              label: 'Robinhood Gold membership active',
              expected: true,
            },
            {
              key: 'redemptionMethod',
              label: 'Brokerage cash-back redemption selected',
              expected: 'brokerage_cashback',
            },
          ],
          fallbackRuleId: 'robinhood-gold-card-v2026-08-09-standard',
        },
        {
          id: 'robinhood-gold-card-v2026-08-09-standard',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 200 },
          rewardCurrencyId: 'robinhood-points',
          redemptionValue: { numerator: 1, denominator: 1 },
          redemptionOptionId: 'robinhood-gold-card-v2026-08-09-brokerage-cashback',
        },
      ],
      costs: [
        {
          id: 'robinhood-gold-card-v2026-08-09-membership',
          kind: 'membership',
          cadence: 'annual',
          amountMinor: 5_000,
          label: 'Robinhood Gold annual membership',
          required: true,
        },
      ],
      sources: [
        {
          id: 'robinhood-gold-card-reward-terms-2026-08-09',
          url: 'https://api.robinhood.com/creditcard/legal/reward-terms',
          title: 'Robinhood Gold Card Rewards Program Rules',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Three points per dollar for Gold members and 1.5 points per dollar otherwise; base model values brokerage cash back at one cent per point.',
        },
        {
          id: 'robinhood-gold-membership-2026-08-09',
          url: 'https://robinhood.com/us/en/support/articles/gold-overview/',
          title: 'What is Robinhood Gold?',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes: 'Annual Gold membership is $50; the card requires Gold membership.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const amexBlueCashEveryday: RewardCatalogProduct = {
  id: 'amex-blue-cash-everyday',
  issuer: 'American Express',
  slug: 'amex-blue-cash-everyday',
  productKind: 'credit_card',
  versions: [
    {
      id: 'amex-blue-cash-everyday-v2026-08-09',
      productId: 'amex-blue-cash-everyday',
      displayName: 'Blue Cash Everyday Card',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'amex-blue-cash-everyday-v2026-08-09-groceries',
      rules: [
        {
          id: 'amex-blue-cash-everyday-v2026-08-09-groceries',
          kind: 'base',
          scope: 'reward_categories',
          categoryIds: ['groceries'],
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'amex-blue-cash-everyday-v2026-08-09-groceries-annual',
            metric: 'eligible_spend',
            amountMinor: 600_000,
            period: 'calendar_year',
            splitTransactions: true,
          },
          fallbackRuleId: 'amex-blue-cash-everyday-v2026-08-09-gas',
        },
        {
          id: 'amex-blue-cash-everyday-v2026-08-09-gas',
          kind: 'bonus',
          scope: 'reward_categories',
          categoryIds: ['gas'],
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'amex-blue-cash-everyday-v2026-08-09-gas-annual',
            metric: 'eligible_spend',
            amountMinor: 600_000,
            period: 'calendar_year',
            splitTransactions: true,
          },
          fallbackRuleId: 'amex-blue-cash-everyday-v2026-08-09-online-retail',
        },
        {
          id: 'amex-blue-cash-everyday-v2026-08-09-online-retail',
          kind: 'bonus',
          scope: 'reward_categories',
          categoryIds: ['online_retail'],
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'amex-blue-cash-everyday-v2026-08-09-online-retail-annual',
            metric: 'eligible_spend',
            amountMinor: 600_000,
            period: 'calendar_year',
            splitTransactions: true,
          },
          fallbackRuleId: 'amex-blue-cash-everyday-v2026-08-09-base',
        },
        {
          id: 'amex-blue-cash-everyday-v2026-08-09-base',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      sources: [
        {
          id: 'amex-blue-cash-everyday-rewards-2026-08-09',
          url: 'https://www.americanexpress.com/en-us/account/get-started/bce/earn-rewards',
          title: 'American Express Blue Cash Everyday Membership Guide',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Three percent applies separately to U.S. supermarkets, U.S. gas stations, and U.S. online retail purchases up to $6,000 per calendar year in each category; other eligible purchases earn one percent.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const paypalDebitCard: RewardCatalogProduct = {
  id: 'paypal-debit-card',
  issuer: 'PayPal',
  slug: 'paypal-debit-card',
  productKind: 'debit_card',
  versions: [
    {
      id: 'paypal-debit-card-v2026-08-09',
      productId: 'paypal-debit-card',
      displayName: 'PayPal Debit Card',
      productKind: 'debit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'paypal-debit-card-v2026-08-09-selected-category',
      rules: [
        {
          id: 'paypal-debit-card-v2026-08-09-selected-category',
          kind: 'base',
          scope: 'reward_categories',
          categoryIds: ['dining', 'apparel', 'groceries', 'gas', 'transit'],
          electionKey: 'paypal-monthly-category',
          earnRate: { numerator: 5, denominator: 100 },
          rewardCurrencyId: 'paypal-points',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'paypal-debit-card-v2026-08-09-monthly-category',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'calendar_month',
            sharedPoolId: 'paypal-debit-card-v2026-08-09-monthly-category',
            splitTransactions: true,
          },
          fallbackRuleId: 'paypal-debit-card-v2026-08-09-base',
        },
        {
          id: 'paypal-debit-card-v2026-08-09-base',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'paypal-points',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      activationWorkflows: [
        {
          id: 'paypal-monthly-category-activation',
          label: 'PayPal monthly category selection',
          electionKeys: ['paypal-monthly-category'],
          cadence: 'monthly',
          activationWindowDays: 14,
          helpUrl: 'https://www.paypal.com/us/digital-wallet/rewards/rewards-categories',
        },
      ],
      sources: [
        {
          id: 'paypal-debit-card-rewards-categories-2026-08-09',
          url: 'https://www.paypal.com/us/digital-wallet/rewards/rewards-categories',
          title: 'PayPal Debit Card rewards categories',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Monthly selected-category rule modeled for restaurants, apparel, groceries, fuel, and rideshare/public transit; PayPal states that categories may change.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const usBankCashPlus: RewardCatalogProduct = {
  id: 'us-bank-cash-plus',
  issuer: 'U.S. Bank',
  slug: 'us-bank-cash-plus',
  productKind: 'credit_card',
  versions: [
    {
      id: 'us-bank-cash-plus-v2024-11-01',
      productId: 'us-bank-cash-plus',
      displayName: 'U.S. Bank Cash+',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: '2024-11-01',
      recordedAt: reviewDate,
      baseRuleId: 'us-bank-cash-plus-v2024-11-01-five-percent',
      rules: [
        {
          id: 'us-bank-cash-plus-v2024-11-01-five-percent',
          kind: 'base',
          scope: 'reward_categories',
          categoryIds: [
            'streaming',
            'utilities',
            'transit',
            'apparel',
            'gas',
            'dining',
            'groceries',
            'home_improvement',
            'entertainment',
            'online_retail',
          ],
          electionKey: 'us-bank-cash-plus-quarterly-five-percent',
          earnRate: { numerator: 5, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'us-bank-cash-plus-v2024-11-01-five-percent-quarterly',
            metric: 'eligible_spend',
            amountMinor: 200_000,
            period: 'calendar_quarter',
            sharedPoolId: 'us-bank-cash-plus-v2024-11-01-five-percent-quarterly',
            splitTransactions: true,
          },
          fallbackRuleId: 'us-bank-cash-plus-v2024-11-01-two-percent',
        },
        {
          id: 'us-bank-cash-plus-v2024-11-01-two-percent',
          kind: 'bonus',
          scope: 'reward_categories',
          categoryIds: [
            'streaming',
            'utilities',
            'transit',
            'apparel',
            'gas',
            'dining',
            'groceries',
            'home_improvement',
            'entertainment',
            'online_retail',
          ],
          electionKey: 'us-bank-cash-plus-quarterly-two-percent',
          earnRate: { numerator: 2, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          fallbackRuleId: 'us-bank-cash-plus-v2024-11-01-one-percent',
        },
        {
          id: 'us-bank-cash-plus-v2024-11-01-one-percent',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      activationWorkflows: [
        {
          id: 'us-bank-cash-plus-quarterly-activation',
          label: 'U.S. Bank Cash+ quarterly category selection',
          electionKeys: [
            'us-bank-cash-plus-quarterly-five-percent',
            'us-bank-cash-plus-quarterly-two-percent',
          ],
          cadence: 'quarterly',
          activationWindowDays: 21,
          helpUrl:
            'https://cashplus.usbank.com/content/dam/usbankrewards/pdf/USR-16476_Cash_plus_Categories_CM_V1.pdf',
        },
      ],
      sources: [
        {
          id: 'us-bank-cash-plus-categories-2024-11-01',
          url: 'https://cashplus.usbank.com/content/dam/usbankrewards/pdf/USR-16476_Cash_plus_Categories_CM_V1.pdf',
          title: 'U.S. Bank Cash+ category terms',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Quarterly enrollment is modeled as two 5% categories and one 2% category; the two 5% categories share a $2,000 quarterly eligible-spend pool. The catalog currently maps only categories represented by the stable Shiso taxonomy.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const bankOfAmericaUnlimitedCashRewards: RewardCatalogProduct = {
  id: 'bank-of-america-unlimited-cash-rewards',
  issuer: 'Bank of America',
  slug: 'bank-of-america-unlimited-cash-rewards',
  productKind: 'credit_card',
  versions: [
    {
      id: 'bank-of-america-unlimited-cash-rewards-v2026-05-27',
      productId: 'bank-of-america-unlimited-cash-rewards',
      displayName: 'Bank of America Unlimited Cash Rewards',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: '2026-05-27',
      recordedAt: relationshipReviewDate,
      baseRuleId: 'bank-of-america-unlimited-cash-rewards-v2026-05-27-base',
      rules: [
        {
          id: 'bank-of-america-unlimited-cash-rewards-v2026-05-27-base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 200 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      sources: [
        {
          id: 'bank-of-america-unlimited-cash-rewards-2026-08-13',
          url: 'https://www.bankofamerica.com/credit-cards/products/unlimited-cash-back-credit-card/',
          title: 'Bank of America Unlimited Cash Rewards product page',
          retrievedAt: relationshipReviewDate,
          reviewedAt: relationshipReviewDate,
          notes:
            'Models the ongoing 1.5% base rate and no annual fee. The channel-specific first-year 2% promotion and welcome offer are intentionally excluded because the relationship bonus does not apply to the promotional first-year cash-back bonus.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const bankOfAmericaRewards: RewardRelationshipCatalogProgram = {
  id: 'bank-of-america-bofa-rewards',
  issuer: 'Bank of America',
  slug: 'bank-of-america-bofa-rewards',
  versions: [
    {
      id: 'bank-of-america-bofa-rewards-v2026-05-27',
      programId: 'bank-of-america-bofa-rewards',
      displayName: 'BofA Rewards',
      effectiveFrom: '2026-05-27',
      recordedAt: relationshipReviewDate,
      region: 'US',
      currency: 'USD',
      ownershipScope: 'individual',
      qualifyingAccountKinds: [
        'checking',
        'savings',
        'investment',
        'retirement',
        'cash_management',
      ],
      requiredAccountKinds: ['checking'],
      measurementPolicy: { method: 'monthly_average', lookbackMonths: 3 },
      tiers: [
        {
          id: 'member',
          label: 'Member',
          minimumBalanceMinor: 0,
          benefits: [
            {
              id: 'bofa-rewards-member-unlimited-cash-multiplier',
              kind: 'reward_multiplier',
              productId: 'bank-of-america-unlimited-cash-rewards',
              ruleIds: ['bank-of-america-unlimited-cash-rewards-v2026-05-27-base'],
              multiplier: { numerator: 11, denominator: 10 },
              priority: 10,
            },
          ],
        },
        {
          id: 'preferred-plus',
          label: 'Preferred Plus',
          minimumBalanceMinor: 3_000_000,
          benefits: [
            {
              id: 'bofa-rewards-preferred-plus-unlimited-cash-multiplier',
              kind: 'reward_multiplier',
              productId: 'bank-of-america-unlimited-cash-rewards',
              ruleIds: ['bank-of-america-unlimited-cash-rewards-v2026-05-27-base'],
              multiplier: { numerator: 5, denominator: 4 },
              priority: 10,
            },
          ],
        },
        {
          id: 'preferred-honors',
          label: 'Preferred Honors',
          minimumBalanceMinor: 10_000_000,
          benefits: [
            {
              id: 'bofa-rewards-preferred-honors-unlimited-cash-multiplier',
              kind: 'reward_multiplier',
              productId: 'bank-of-america-unlimited-cash-rewards',
              ruleIds: ['bank-of-america-unlimited-cash-rewards-v2026-05-27-base'],
              multiplier: { numerator: 3, denominator: 2 },
              priority: 10,
            },
          ],
        },
        {
          id: 'premier',
          label: 'Premier',
          minimumBalanceMinor: 100_000_000,
          benefits: [
            {
              id: 'bofa-rewards-premier-unlimited-cash-multiplier',
              kind: 'reward_multiplier',
              productId: 'bank-of-america-unlimited-cash-rewards',
              ruleIds: ['bank-of-america-unlimited-cash-rewards-v2026-05-27-base'],
              multiplier: { numerator: 7, denominator: 4 },
              priority: 10,
            },
          ],
        },
      ],
      sources: [
        {
          id: 'bofa-rewards-launch-terms-2026-08-13',
          url: 'https://newsroom.bankofamerica.com/content/newsroom/press-releases/2026/02/new-bofa-rewards--program-to-reach-millions-more-clients-with-ex.html',
          title: 'Bank of America announces BofA Rewards tiers and qualification',
          retrievedAt: relationshipReviewDate,
          reviewedAt: relationshipReviewDate,
          notes:
            'Effective May 27, 2026. Tier thresholds use a three-month average combined balance across qualifying Bank of America and Merrill accounts; participation requires an eligible personal checking account.',
        },
        {
          id: 'bofa-rewards-card-benefits-2026-08-13',
          url: 'https://www.privatebank.bankofamerica.com/solutions/credit-cards.html',
          title: 'Bank of America Private Bank credit-card reward bonuses',
          retrievedAt: relationshipReviewDate,
          reviewedAt: relationshipReviewDate,
          notes:
            'Eligible-card purchase bonuses are 10%, 25%, 50%, and 75% by tier and apply after base and bonus cash rewards. Account-opening bonuses and non-standard special offers are excluded unless their terms say otherwise.',
        },
      ],
      dataQuality: 'verified',
    },
  ],
};

/**
 * Starter catalog for the baseline engine. Entries are intentionally marked
 * partial until issuer exclusions, rounding, and effective dates have been
 * reviewed into a release-ready catalog record.
 */
export const BUILTIN_REWARD_CATALOG: readonly RewardCatalogProduct[] = [
  chaseFreedomUnlimited,
  wellsFargoActiveCash,
  fidelityRewardsVisaSignature,
  robinhoodGold,
  amexBlueCashEveryday,
  paypalDebitCard,
  usBankCashPlus,
  bankOfAmericaUnlimitedCashRewards,
];

/** Reviewed issuer-wide terms remain separate from immutable product timelines. */
export const BUILTIN_REWARD_RELATIONSHIP_PROGRAMS: readonly RewardRelationshipCatalogProgram[] = [
  bankOfAmericaRewards,
];
