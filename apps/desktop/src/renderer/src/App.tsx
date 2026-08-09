import Dashboard from './views/Dashboard';
import Accounts from './views/Accounts';
import ImportWizard from './views/ImportWizard';
import Transactions from './views/Transactions';
import Settings from './views/Settings';
import Rewards from './views/Rewards';
import Onboarding from './views/Onboarding';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { alertMessage } from './alerts';
import { useAppStore, type View } from './store';

// Optional modules are separate production chunks and are fetched only when the
// user opens them. Core ledger/setup views stay eager for immediate startup.
const Merchants = lazy(() => import('./views/Merchants'));
const Recurring = lazy(() => import('./views/Recurring'));
const Reports = lazy(() => import('./views/Reports'));
const Investments = lazy(() => import('./views/Investments'));
const Budgets = lazy(() => import('./views/Budgets'));
const Goals = lazy(() => import('./views/Goals'));
const Bills = lazy(() => import('./views/Bills'));
const Alerts = lazy(() => import('./views/Alerts'));
const Categories = lazy(() => import('./views/Categories'));
const Tags = lazy(() => import('./views/Tags'));
const Rules = lazy(() => import('./views/Rules'));
const Review = lazy(() => import('./views/Review'));
const AdapterEditor = lazy(() => import('./views/AdapterEditor'));

const NAV: { id: View; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '📊' },
  { id: 'transactions', label: 'Transactions', icon: '📃' },
  { id: 'merchants', label: 'Merchants', icon: '🏪' },
  { id: 'recurring', label: 'Recurring', icon: '🔁' },
  { id: 'reports', label: 'Reports', icon: '📈' },
  { id: 'investments', label: 'Investments', icon: '💹' },
  { id: 'budgets', label: 'Budgets', icon: '🎯' },
  { id: 'goals', label: 'Goals', icon: '🏆' },
  { id: 'bills', label: 'Bills', icon: '📅' },
  { id: 'alerts', label: 'Alerts', icon: '🔔' },
  { id: 'categories', label: 'Categories', icon: '🏷️' },
  { id: 'tags', label: 'Tags', icon: '🔖' },
  { id: 'rules', label: 'Rules', icon: '⚡' },
  { id: 'review', label: 'Review', icon: '🔍' },
  { id: 'accounts', label: 'Accounts', icon: '🏦' },
  { id: 'rewards', label: 'Card optimizer', icon: '💳' },
  { id: 'adapters', label: 'Adapters', icon: '🧩' },
  { id: 'import', label: 'Import CSV', icon: '⬆️' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
];

export default function App() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const onboarded = useAppStore((s) => s.onboarded);
  const modules = useAppStore((s) => s.modules);
  const isModuleEnabled = useAppStore((s) => s.isModuleEnabled);
  const themePref = useAppStore((s) => s.theme);
  const applyTheme = useAppStore((s) => s.applyTheme);
  const notifications = useAppStore((s) => s.notifications);
  const reviewCount = useQuery({ queryKey: ['reviewCount'], queryFn: () => api.reviewCount() });
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => api.listAlerts() });
  // Actionable (non-info) alerts drive the nav badge.
  const alertBadge = (alerts.data ?? []).filter((a) => a.severity !== 'info').length;

  // Fire a native desktop notification for each newly-appearing actionable alert
  // (opt-in). The first batch after load seeds the "seen" set silently so we don't
  // spew a notification for everything already outstanding on launch.
  const seenAlerts = useRef<Set<string> | null>(null);
  useEffect(() => {
    const data = alerts.data;
    if (!data) return;
    const actionable = data.filter((a) => a.severity !== 'info');
    if (seenAlerts.current === null) {
      seenAlerts.current = new Set(actionable.map((a) => a.id));
      return;
    }
    if (
      !notifications ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      // Still track ids so re-enabling later doesn't replay old alerts.
      for (const a of actionable) seenAlerts.current.add(a.id);
      return;
    }
    for (const a of actionable) {
      if (!seenAlerts.current.has(a.id)) {
        seenAlerts.current.add(a.id);
        new Notification('Shiso', { body: alertMessage(a) });
      }
    }
  }, [alerts.data, notifications]);

  // If the active view belongs to a module the user has since disabled, fall
  // back to the dashboard so a hidden view never lingers on screen.
  useEffect(() => {
    if (!isModuleEnabled(view)) setView('dashboard');
  }, [view, modules, isModuleEnabled, setView]);

  // Apply the theme on mount and whenever the preference changes; while on
  // 'system', also follow live OS theme changes.
  useEffect(() => {
    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [applyTheme, themePref]);

  // Core views are always present; optional modules only when the user enabled them.
  const visibleNav = NAV.filter((item) => isModuleEnabled(item.id));

  return (
    <div className="flex h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {!onboarded && <Onboarding />}
      <aside className="flex w-56 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="px-5 py-5 text-xl font-semibold tracking-tight">🌿 Shiso</div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-2">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              data-testid={`nav-${item.id}`}
              aria-current={view === item.id ? 'page' : undefined}
              onClick={() => setView(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                view === item.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <span aria-hidden>{item.icon}</span>
              {item.label}
              {item.id === 'review' && (reviewCount.data ?? 0) > 0 && (
                <span
                  data-testid="nav-review-badge"
                  className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${
                    view === item.id ? 'bg-white/20 text-white' : 'bg-amber-500 text-white'
                  }`}
                >
                  {reviewCount.data}
                </span>
              )}
              {item.id === 'alerts' && alertBadge > 0 && (
                <span
                  data-testid="nav-alerts-badge"
                  className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${
                    view === item.id ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                  }`}
                >
                  {alertBadge}
                </span>
              )}
            </button>
          ))}
        </nav>
        <button
          onClick={() => window.shisoPlatform.revealDataFile()}
          className="m-2 rounded-lg px-3 py-2 text-left text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Reveal data file…
        </button>
      </aside>

      <main className="flex-1 overflow-y-auto">
        {view === 'dashboard' && <Dashboard />}
        {view === 'transactions' && <Transactions />}
        {view === 'accounts' && <Accounts />}
        {view === 'rewards' && <Rewards />}
        {view === 'settings' && <Settings />}
        {view === 'import' && <ImportWizard />}
        <Suspense
          fallback={
            <div className="p-6 text-sm text-slate-500" data-testid="view-loading">
              Loading view…
            </div>
          }
        >
          {view === 'merchants' && <Merchants />}
          {view === 'recurring' && <Recurring />}
          {view === 'reports' && <Reports />}
          {view === 'investments' && <Investments />}
          {view === 'budgets' && <Budgets />}
          {view === 'goals' && <Goals />}
          {view === 'bills' && <Bills />}
          {view === 'alerts' && <Alerts />}
          {view === 'categories' && <Categories />}
          {view === 'tags' && <Tags />}
          {view === 'rules' && <Rules />}
          {view === 'review' && <Review />}
          {view === 'adapters' && <AdapterEditor />}
        </Suspense>
      </main>
    </div>
  );
}
