import { useState } from 'react';
import Dashboard from './views/Dashboard';
import Accounts from './views/Accounts';
import ImportWizard from './views/ImportWizard';
import Transactions from './views/Transactions';

type View = 'dashboard' | 'transactions' | 'accounts' | 'import';

const NAV: { id: View; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '📊' },
  { id: 'transactions', label: 'Transactions', icon: '📃' },
  { id: 'accounts', label: 'Accounts', icon: '🏦' },
  { id: 'import', label: 'Import CSV', icon: '⬆️' },
];

export default function App() {
  const [view, setView] = useState<View>('dashboard');

  return (
    <div className="flex h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside className="flex w-56 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="px-5 py-5 text-xl font-semibold tracking-tight">🌿 Shiso</div>
        <nav className="flex-1 space-y-1 px-2">
          {NAV.map((item) => (
            <button
              key={item.id}
              onClick={() => setView(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                view === item.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <span aria-hidden>{item.icon}</span>
              {item.label}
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
        {view === 'import' && <ImportWizard />}
      </main>
    </div>
  );
}
