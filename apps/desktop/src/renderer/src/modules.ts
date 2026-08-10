import type { View } from './store';

/**
 * Feature modularity. Shiso's nav can grow noisy for someone who only tracks a
 * checking account, so every view except a small **core** set is an optional
 * *module* the user turns on. The first-run wizard seeds sensible defaults from
 * the account types the user says they have (see `seedModules`), and the toggles
 * remain user-overridable forever (Settings › Modules). This file is the single
 * source of truth for what's core, what's optional, and how it's grouped — the
 * nav (App), the wizard (Onboarding), and Settings all read from it.
 */

/** Always-visible views. Never hidable — they anchor the app and host the
 * module controls themselves (Settings) or the primary workflow (Transactions). */
export const CORE_VIEWS = ['dashboard', 'transactions', 'accounts', 'import', 'settings'] as const;

/** Every view that is *not* core is an optional module keyed by its `View` id. */
export type ModuleId = Exclude<View, (typeof CORE_VIEWS)[number]>;

/**
 * Canonical optional-module set and order. Mirrors the nav order in App so a
 * persisted module list can be reconciled against it (add new modules, drop
 * removed ones) exactly like the dashboard widget layout.
 */
export const OPTIONAL_MODULE_IDS: ModuleId[] = [
  'merchants',
  'recurring',
  'reports',
  'investments',
  'budgets',
  'goals',
  'bills',
  'alerts',
  'categories',
  'tags',
  'rules',
  'review',
  'adapters',
  'rewards',
];

export type ModuleGroup = 'money' | 'insights' | 'organizing';

export interface ModuleMeta {
  id: ModuleId;
  label: string;
  icon: string;
  group: ModuleGroup;
  blurb: string;
}

/** Display groups for the wizard and Settings, in presentation order. */
export const MODULE_GROUPS: { id: ModuleGroup; label: string }[] = [
  { id: 'money', label: 'Money' },
  { id: 'insights', label: 'Insights' },
  { id: 'organizing', label: 'Organizing & tools' },
];

/** Label/icon/group/blurb for each optional module. Icons match the nav. */
export const MODULE_CATALOG: ModuleMeta[] = [
  {
    id: 'rewards',
    label: 'Card optimizer',
    icon: '💳',
    group: 'insights',
    blurb: 'Compare baseline credit-card rewards and cap-aware routing.',
  },
  {
    id: 'budgets',
    label: 'Budgets',
    icon: '🎯',
    group: 'money',
    blurb: 'Monthly per-category spending targets.',
  },
  {
    id: 'bills',
    label: 'Bills',
    icon: '📅',
    group: 'money',
    blurb: 'Track recurring bills and their due dates.',
  },
  {
    id: 'goals',
    label: 'Goals',
    icon: '🏆',
    group: 'money',
    blurb: 'Savings and debt-payoff targets.',
  },
  {
    id: 'investments',
    label: 'Investments',
    icon: '💹',
    group: 'money',
    blurb: 'Holdings, cost basis, and realized gains.',
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: '📈',
    group: 'insights',
    blurb: 'Trends, comparisons, and cash-flow Sankey.',
  },
  {
    id: 'merchants',
    label: 'Merchants',
    icon: '🏪',
    group: 'insights',
    blurb: 'Spending grouped by store or payee.',
  },
  {
    id: 'recurring',
    label: 'Recurring',
    icon: '🔁',
    group: 'insights',
    blurb: 'Detected subscriptions and repeating charges.',
  },
  {
    id: 'alerts',
    label: 'Alerts',
    icon: '🔔',
    group: 'insights',
    blurb: 'Overdue bills, over-budget, and low balances.',
  },
  {
    id: 'categories',
    label: 'Categories',
    icon: '🏷️',
    group: 'organizing',
    blurb: 'Manage your category tree.',
  },
  {
    id: 'tags',
    label: 'Tags',
    icon: '🔖',
    group: 'organizing',
    blurb: 'Free-form labels across transactions.',
  },
  {
    id: 'rules',
    label: 'Rules',
    icon: '⚡',
    group: 'organizing',
    blurb: 'Auto-categorize imported transactions.',
  },
  {
    id: 'review',
    label: 'Review',
    icon: '🔍',
    group: 'organizing',
    blurb: 'Resolve possible duplicate imports.',
  },
  {
    id: 'adapters',
    label: 'Adapters',
    icon: '🧩',
    group: 'organizing',
    blurb: 'Custom CSV import formats.',
  },
];

const MODULE_META_BY_ID = new Map(MODULE_CATALOG.map((m) => [m.id, m]));

export function moduleMeta(id: ModuleId): ModuleMeta {
  const meta = MODULE_META_BY_ID.get(id);
  if (!meta) throw new Error(`Unknown module: ${id}`);
  return meta;
}

/** Account types Shiso supports (mirrors the DB `accounts.type` values). */
export type AccountType =
  'checking' | 'savings' | 'credit_card' | 'debit_card' | 'cash' | 'investment' | 'loan' | 'other';

/** Account types for the wizard's "which accounts do you have?" step. */
export const ACCOUNT_TYPE_META: { id: AccountType; label: string; icon: string }[] = [
  { id: 'checking', label: 'Checking', icon: '🏦' },
  { id: 'savings', label: 'Savings', icon: '🐖' },
  { id: 'credit_card', label: 'Credit card', icon: '💳' },
  { id: 'debit_card', label: 'Debit card', icon: '💳' },
  { id: 'cash', label: 'Cash', icon: '💵' },
  { id: 'investment', label: 'Investments / brokerage', icon: '💹' },
  { id: 'loan', label: 'Loan', icon: '🏠' },
  { id: 'other', label: 'Other', icon: '📦' },
];

/**
 * Modules everyone benefits from regardless of account mix — they stay on unless
 * the user explicitly turns them off.
 */
const BASE_MODULES: ModuleId[] = ['reports', 'categories', 'alerts', 'review'];

/** Account type → modules that type makes worth turning on. */
const SEED_BY_TYPE: Record<AccountType, ModuleId[]> = {
  checking: ['budgets', 'bills'],
  savings: ['budgets', 'goals'],
  credit_card: ['budgets', 'bills', 'rewards'],
  debit_card: ['budgets', 'bills', 'rewards'],
  cash: ['budgets'],
  investment: ['investments'],
  loan: ['goals', 'bills'],
  other: [],
};

/**
 * Hybrid seeding: union the base modules with everything the given account types
 * suggest. This is only a *default* — the wizard and Settings let the user
 * override any toggle afterward.
 */
export function seedModules(types: Iterable<AccountType>): Set<ModuleId> {
  const set = new Set<ModuleId>(BASE_MODULES);
  for (const t of types) {
    for (const m of SEED_BY_TYPE[t] ?? []) set.add(m);
  }
  return set;
}
