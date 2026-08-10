/**
 * Stable reward categories are deliberately separate from Shiso's budgeting
 * categories. Issuers describe rewards using MCC/merchant semantics, while a
 * user may rename or reorganize budgeting categories without changing a card's
 * terms. These IDs are persisted in overrides and catalog rules; labels can
 * change without changing their meaning.
 */
export type RewardCategoryId =
  | 'groceries'
  | 'dining'
  | 'gas'
  | 'apparel'
  | 'travel'
  | 'transit'
  | 'streaming'
  | 'online_retail'
  | 'drugstores'
  | 'wholesale_clubs'
  | 'utilities'
  | 'home_improvement'
  | 'entertainment'
  | 'insurance'
  | 'education'
  | 'charity'
  | 'rent'
  | 'other';

export interface RewardCategoryDefinition {
  id: RewardCategoryId;
  label: string;
  description: string;
}

export const REWARD_CATEGORIES: readonly RewardCategoryDefinition[] = [
  { id: 'groceries', label: 'Groceries', description: 'Supermarkets and grocery stores.' },
  { id: 'dining', label: 'Dining', description: 'Restaurants, cafes, and food delivery.' },
  { id: 'gas', label: 'Gas', description: 'Fuel stations and automotive fuel purchases.' },
  { id: 'apparel', label: 'Apparel', description: 'Clothing, shoes, and apparel retailers.' },
  { id: 'travel', label: 'Travel', description: 'Airlines, hotels, and travel agencies.' },
  { id: 'transit', label: 'Transit', description: 'Public transit, taxis, and rideshare.' },
  {
    id: 'streaming',
    label: 'Streaming',
    description: 'Recurring digital entertainment subscriptions.',
  },
  {
    id: 'online_retail',
    label: 'Online retail',
    description: 'General online merchandise purchases.',
  },
  { id: 'drugstores', label: 'Drugstores', description: 'Pharmacies and health retailers.' },
  { id: 'wholesale_clubs', label: 'Wholesale clubs', description: 'Membership warehouse clubs.' },
  {
    id: 'utilities',
    label: 'Utilities',
    description: 'Electric, water, telecom, and internet bills.',
  },
  {
    id: 'home_improvement',
    label: 'Home improvement',
    description: 'Hardware, furnishings, and home supplies.',
  },
  {
    id: 'entertainment',
    label: 'Entertainment',
    description: 'Movies, events, games, and recreation.',
  },
  { id: 'insurance', label: 'Insurance', description: 'Insurance premiums and policies.' },
  {
    id: 'education',
    label: 'Education',
    description: 'Tuition, schools, and educational services.',
  },
  { id: 'charity', label: 'Charity', description: 'Qualifying charitable contributions.' },
  { id: 'rent', label: 'Rent', description: 'Residential rent and housing payments.' },
  { id: 'other', label: 'Other', description: 'Unclassified or unsupported spend.' },
] as const;

export type RewardCategoryMappingSource =
  'override' | 'mcc' | 'merchant' | 'budget_category' | 'description' | 'unknown';

export interface RewardCategoryMappingInput {
  /** A user-selected override should always win over inferred signals. */
  override?: RewardCategoryId;
  /** Shiso's editable category and optional parent names. */
  categoryName?: string;
  parentCategoryName?: string;
  merchant?: string;
  description?: string;
  /** Four-digit ISO/issuer merchant category code when available. */
  mcc?: string;
}

export interface RewardCategoryCandidate {
  categoryId: RewardCategoryId;
  confidenceBps: number;
  source: Exclude<RewardCategoryMappingSource, 'override' | 'unknown'>;
  evidence: string;
}

export interface RewardCategoryMapping {
  categoryId: RewardCategoryId;
  confidenceBps: number;
  source: RewardCategoryMappingSource;
  evidence: readonly string[];
  /** True when the mapper needs a user decision before category rewards apply. */
  ambiguous: boolean;
  candidates: readonly RewardCategoryCandidate[];
}

type Pattern = { categoryId: RewardCategoryId; expression: RegExp; evidence: string };

const CATEGORY_PATTERNS: readonly Pattern[] = [
  {
    categoryId: 'groceries',
    expression: /grocer|supermarket|food market|produce/i,
    evidence: 'budget category indicates groceries',
  },
  {
    categoryId: 'dining',
    expression: /dining|restaurant|cafe|coffee|food delivery|takeout/i,
    evidence: 'budget category indicates dining',
  },
  {
    categoryId: 'gas',
    expression: /gas|fuel|automotive/i,
    evidence: 'budget category indicates gas',
  },
  {
    categoryId: 'apparel',
    expression: /apparel|clothing|shoes|fashion/i,
    evidence: 'budget category indicates apparel',
  },
  {
    categoryId: 'travel',
    expression: /travel|airline|hotel|lodging|vacation/i,
    evidence: 'budget category indicates travel',
  },
  {
    categoryId: 'transit',
    expression: /transit|taxi|rideshare|uber|lyft|bus|train/i,
    evidence: 'budget category indicates transit',
  },
  {
    categoryId: 'streaming',
    expression: /stream|subscription|digital media/i,
    evidence: 'budget category indicates streaming',
  },
  {
    categoryId: 'online_retail',
    expression: /online|e-commerce|retail|shopping/i,
    evidence: 'budget category indicates retail',
  },
  {
    categoryId: 'drugstores',
    expression: /pharmacy|drugstore|prescription|medical/i,
    evidence: 'budget category indicates drugstores',
  },
  {
    categoryId: 'wholesale_clubs',
    expression: /warehouse|wholesale|costco|sam'?s club/i,
    evidence: 'budget category indicates wholesale clubs',
  },
  {
    categoryId: 'utilities',
    expression: /utilit|electric|water|internet|telecom|phone|cable/i,
    evidence: 'budget category indicates utilities',
  },
  {
    categoryId: 'home_improvement',
    expression: /home|hardware|furniture|improvement/i,
    evidence: 'budget category indicates home improvement',
  },
  {
    categoryId: 'entertainment',
    expression: /entertainment|movie|theater|games?|recreation|event/i,
    evidence: 'budget category indicates entertainment',
  },
  {
    categoryId: 'insurance',
    expression: /insurance|premium/i,
    evidence: 'budget category indicates insurance',
  },
  {
    categoryId: 'education',
    expression: /education|tuition|school|college|university/i,
    evidence: 'budget category indicates education',
  },
  {
    categoryId: 'charity',
    expression: /charity|charitable|donation|nonprofit/i,
    evidence: 'budget category indicates charity',
  },
  {
    categoryId: 'rent',
    expression: /rent|housing|landlord/i,
    evidence: 'budget category indicates rent',
  },
] as const;

const MERCHANT_PATTERNS: readonly Pattern[] = [
  {
    categoryId: 'groceries',
    expression:
      /whole\s*foods|kroger|safeway|trader\s*joe|publix|aldi|h-?e-?b|wegmans|grocery delivery/i,
    evidence: 'merchant matches a grocery retailer',
  },
  {
    categoryId: 'dining',
    expression: /restaurant|starbucks|mcdonald|chipotle|doordash|grubhub|ubereats|panera/i,
    evidence: 'merchant matches a dining provider',
  },
  {
    categoryId: 'gas',
    expression: /shell|chevron|exxon|mobil|bp\b|76\b|arco|circle\s*k/i,
    evidence: 'merchant matches a fuel station',
  },
  {
    categoryId: 'apparel',
    expression: /clothing|apparel|fashion|nike|adidas|zappos/i,
    evidence: 'merchant matches an apparel retailer',
  },
  {
    categoryId: 'travel',
    expression:
      /delta|united airlines|american airlines|southwest|airbnb|marriott|hilton|hyatt|expedia/i,
    evidence: 'merchant matches a travel provider',
  },
  {
    categoryId: 'transit',
    expression: /uber(?!\s*eats)|lyft|metro|transit|amtrak|greyhound/i,
    evidence: 'merchant matches a transit provider',
  },
  {
    categoryId: 'streaming',
    expression: /netflix|spotify|hulu|disney\+?|hbo|paramount|peacock|youtube premium/i,
    evidence: 'merchant matches a streaming service',
  },
  {
    categoryId: 'online_retail',
    expression:
      /amazon|etsy|ebay|shopify|temu|walmart\s+com|target\s+com|best\s+buy\s+com|wayfair\s+com/i,
    evidence: 'merchant matches an online retailer',
  },
  {
    categoryId: 'drugstores',
    expression: /cvs|walgreens|rite aid|pharmacy/i,
    evidence: 'merchant matches a drugstore',
  },
  {
    categoryId: 'wholesale_clubs',
    expression: /costco|sam'?s club|bj'?s wholesale|bjs\s+com/i,
    evidence: 'merchant matches a wholesale club',
  },
  {
    categoryId: 'utilities',
    expression: /comcast|verizon|at&t|t-?mobile|spectrum|water district|electric company/i,
    evidence: 'merchant matches a utility provider',
  },
  {
    categoryId: 'home_improvement',
    expression: /home depot|lowe'?s|menards|wayfair|ikea|ace hardware|true value/i,
    evidence: 'merchant matches a home retailer',
  },
  {
    categoryId: 'entertainment',
    expression: /amc theaters?|regal|ticketmaster|fandango|steam games?|playstation|nintendo|xbox/i,
    evidence: 'merchant matches an entertainment provider',
  },
  {
    categoryId: 'insurance',
    expression: /geico|progressive|allstate|state farm|insurance/i,
    evidence: 'merchant matches an insurer',
  },
  {
    categoryId: 'education',
    expression: /university|college|tuition|coursera|udemy/i,
    evidence: 'merchant matches an education provider',
  },
  {
    categoryId: 'charity',
    expression: /red cross|goodwill|unicef|charity|donation/i,
    evidence: 'merchant matches a charitable organization',
  },
  {
    categoryId: 'rent',
    expression: /rent payment|property management|apartments?/i,
    evidence: 'merchant matches a housing payment',
  },
] as const;

const MCC_PATTERNS: readonly { prefix: string; categoryId: RewardCategoryId; evidence: string }[] =
  [
    { prefix: '5411', categoryId: 'groceries', evidence: 'MCC 5411 is grocery stores' },
    { prefix: '5812', categoryId: 'dining', evidence: 'MCC 5812 is restaurants' },
    { prefix: '5814', categoryId: 'dining', evidence: 'MCC 5814 is fast food' },
    { prefix: '5541', categoryId: 'gas', evidence: 'MCC 5541 is fuel dispensers' },
    { prefix: '5542', categoryId: 'gas', evidence: 'MCC 5542 is automated fuel dispensers' },
    { prefix: '4511', categoryId: 'travel', evidence: 'MCC 4511 is airlines' },
    { prefix: '7011', categoryId: 'travel', evidence: 'MCC 7011 is hotels and lodging' },
    { prefix: '4722', categoryId: 'travel', evidence: 'MCC 4722 is travel agencies' },
    { prefix: '4111', categoryId: 'transit', evidence: 'MCC 4111 is local transit' },
    { prefix: '4121', categoryId: 'transit', evidence: 'MCC 4121 is taxis and rideshare' },
    { prefix: '4131', categoryId: 'transit', evidence: 'MCC 4131 is bus lines' },
    {
      prefix: '4789',
      categoryId: 'transit',
      evidence: 'MCC 4789 is transportation services',
    },
    { prefix: '5815', categoryId: 'streaming', evidence: 'MCC 5815 is digital media' },
    { prefix: '5912', categoryId: 'drugstores', evidence: 'MCC 5912 is drugstores' },
    { prefix: '4899', categoryId: 'utilities', evidence: 'MCC 4899 is cable and utilities' },
    {
      prefix: '5200',
      categoryId: 'home_improvement',
      evidence: 'MCC 5200 is home supply warehouses',
    },
    {
      prefix: '5211',
      categoryId: 'home_improvement',
      evidence: 'MCC 5211 is lumber and building materials',
    },
    {
      prefix: '5231',
      categoryId: 'home_improvement',
      evidence: 'MCC 5231 is glass, paint, and wallpaper stores',
    },
    { prefix: '5251', categoryId: 'home_improvement', evidence: 'MCC 5251 is hardware stores' },
    {
      prefix: '5712',
      categoryId: 'home_improvement',
      evidence: 'MCC 5712 is furniture and home furnishings',
    },
    {
      prefix: '5964',
      categoryId: 'online_retail',
      evidence: 'MCC 5964 is direct marketing catalog merchants',
    },
    {
      prefix: '5969',
      categoryId: 'online_retail',
      evidence: 'MCC 5969 is other direct marketing merchants',
    },
    {
      prefix: '7832',
      categoryId: 'entertainment',
      evidence: 'MCC 7832 is motion picture theaters',
    },
    { prefix: '7994', categoryId: 'entertainment', evidence: 'MCC 7994 is video game arcades' },
    { prefix: '7999', categoryId: 'entertainment', evidence: 'MCC 7999 is recreation services' },
    { prefix: '6300', categoryId: 'insurance', evidence: 'MCC 6300 is insurance' },
    {
      prefix: '8211',
      categoryId: 'education',
      evidence: 'MCC 8211 is elementary and secondary schools',
    },
    { prefix: '8220', categoryId: 'education', evidence: 'MCC 8220 is colleges and universities' },
    { prefix: '8241', categoryId: 'education', evidence: 'MCC 8241 is correspondence schools' },
    {
      prefix: '8244',
      categoryId: 'education',
      evidence: 'MCC 8244 is business and secretarial schools',
    },
    { prefix: '8398', categoryId: 'charity', evidence: 'MCC 8398 is charitable organizations' },
    { prefix: '8661', categoryId: 'charity', evidence: 'MCC 8661 is religious organizations' },
    { prefix: '6513', categoryId: 'rent', evidence: 'MCC 6513 is real estate rentals' },
  ] as const;

function addSignal(
  signals: Map<RewardCategoryId, RewardCategoryCandidate>,
  candidate: RewardCategoryCandidate,
): void {
  const previous = signals.get(candidate.categoryId);
  if (!previous) signals.set(candidate.categoryId, candidate);
  else if (candidate.confidenceBps > previous.confidenceBps)
    signals.set(candidate.categoryId, {
      ...candidate,
      evidence: `${candidate.evidence}; ${previous.evidence}`,
    });
  else
    signals.set(candidate.categoryId, {
      ...previous,
      evidence: `${previous.evidence}; ${candidate.evidence}`,
    });
}

function normalized(value: string | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ');
}

/** Resolve one transaction's likely reward category without mutating ledger categories. */
export function resolveRewardCategory(input: RewardCategoryMappingInput): RewardCategoryMapping {
  if (input.override) {
    return {
      categoryId: input.override,
      confidenceBps: 10_000,
      source: 'override',
      evidence: ['user override'],
      ambiguous: false,
      candidates: [],
    };
  }

  const signals = new Map<RewardCategoryId, RewardCategoryCandidate>();
  const budgetText =
    `${normalized(input.categoryName)} ${normalized(input.parentCategoryName)}`.trim();
  const merchant = normalized(input.merchant);
  const description = normalized(input.description);
  const mcc = (input.mcc ?? '').replace(/\D/g, '').slice(0, 4);

  for (const pattern of CATEGORY_PATTERNS)
    if (pattern.expression.test(budgetText))
      addSignal(signals, {
        categoryId: pattern.categoryId,
        confidenceBps: 9_400,
        source: 'budget_category',
        evidence: pattern.evidence,
      });
  for (const pattern of MERCHANT_PATTERNS)
    if (pattern.expression.test(merchant))
      addSignal(signals, {
        categoryId: pattern.categoryId,
        confidenceBps: 8_800,
        source: 'merchant',
        evidence: pattern.evidence,
      });
  for (const pattern of MERCHANT_PATTERNS)
    if (pattern.expression.test(description))
      addSignal(signals, {
        categoryId: pattern.categoryId,
        confidenceBps: 6_800,
        source: 'description',
        evidence: `${pattern.evidence} in description`,
      });
  for (const pattern of MCC_PATTERNS)
    if (mcc.startsWith(pattern.prefix))
      addSignal(signals, {
        categoryId: pattern.categoryId,
        confidenceBps: 9_700,
        source: 'mcc',
        evidence: pattern.evidence,
      });

  const candidates = [...signals.values()].sort(
    (left, right) =>
      right.confidenceBps - left.confidenceBps || left.categoryId.localeCompare(right.categoryId),
  );
  const best = candidates[0];
  if (!best) {
    return {
      categoryId: 'other',
      confidenceBps: 0,
      source: 'unknown',
      evidence: ['no category, merchant, description, or MCC signal'],
      ambiguous: true,
      candidates: [],
    };
  }
  const second = candidates[1];
  return {
    categoryId: best.categoryId,
    confidenceBps: best.confidenceBps,
    source: best.source,
    evidence: candidates.slice(0, 3).map((candidate) => candidate.evidence),
    ambiguous:
      best.confidenceBps < 7_000 ||
      Boolean(second && best.confidenceBps - second.confidenceBps < 800),
    candidates,
  };
}
