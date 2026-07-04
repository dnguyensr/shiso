import { z } from 'zod';

/**
 * The categorization rules engine. Rules are ordered; the first rule whose
 * matcher fully matches a transaction assigns its category. Rules are data
 * (stored in the DB, editable in-app), and a manual recategorization can be
 * turned into a new rule ("always categorize matching transactions this way").
 */

export const ruleMatcherSchema = z
  .object({
    /** Case-insensitive substring test against the normalized description. */
    descriptionContains: z.string().min(1).optional(),
    /** Regular expression (matched against the normalized description). */
    descriptionRegex: z.string().min(1).optional(),
    /** Inclusive lower bound on amount in minor units. */
    amountMin: z.number().int().optional(),
    /** Inclusive upper bound on amount in minor units. */
    amountMax: z.number().int().optional(),
    /** Restrict the rule to a single account. */
    accountId: z.number().int().optional(),
  })
  .refine(
    (m) =>
      m.descriptionContains !== undefined ||
      m.descriptionRegex !== undefined ||
      m.amountMin !== undefined ||
      m.amountMax !== undefined ||
      m.accountId !== undefined,
    { message: 'A rule matcher must specify at least one condition' },
  );

export type RuleMatcher = z.infer<typeof ruleMatcherSchema>;

export interface Rule {
  id: number;
  priority: number;
  matcher: RuleMatcher;
  categoryId: number;
  enabled: boolean;
}

/** The transaction fields a rule can match against. */
export interface RuleInput {
  normalizedDescription: string;
  amount: number;
  accountId: number;
}

function matcherMatches(matcher: RuleMatcher, tx: RuleInput): boolean {
  if (matcher.accountId !== undefined && matcher.accountId !== tx.accountId) return false;
  if (matcher.amountMin !== undefined && tx.amount < matcher.amountMin) return false;
  if (matcher.amountMax !== undefined && tx.amount > matcher.amountMax) return false;
  if (
    matcher.descriptionContains !== undefined &&
    !tx.normalizedDescription.includes(matcher.descriptionContains.toLowerCase())
  ) {
    return false;
  }
  if (matcher.descriptionRegex !== undefined) {
    let re: RegExp;
    try {
      re = new RegExp(matcher.descriptionRegex, 'i');
    } catch {
      return false; // an invalid regex never matches rather than throwing mid-import
    }
    if (!re.test(tx.normalizedDescription)) return false;
  }
  return true;
}

/**
 * Return the category id assigned by the first enabled rule that matches, or
 * null if none match. Rules are evaluated in ascending `priority` order.
 */
export function categorize(tx: RuleInput, rules: readonly Rule[]): number | null {
  const ordered = [...rules].filter((r) => r.enabled).sort((a, b) => a.priority - b.priority);
  for (const rule of ordered) {
    if (matcherMatches(rule.matcher, tx)) return rule.categoryId;
  }
  return null;
}

/** Build a "description contains" matcher from a transaction the user recategorized. */
export function suggestRuleFromDescription(normalizedDescription: string): RuleMatcher {
  // Use the merchant-ish leading token(s): trim trailing reference numbers/dates.
  const cleaned = normalizedDescription.replace(/\s+\d[\d/:-]*$/g, '').trim();
  const candidate = cleaned.length >= 3 ? cleaned : normalizedDescription;
  return { descriptionContains: candidate };
}
