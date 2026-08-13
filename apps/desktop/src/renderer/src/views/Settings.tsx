import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { PageHeader, Card, Button, inputClass } from '../components/ui';
import { useAppStore, type ThemePref } from '../store';
import { MODULE_CATALOG, MODULE_GROUPS } from '../modules';

const THEME_OPTIONS: { value: ThemePref; label: string; icon: string }[] = [
  { value: 'system', label: 'System', icon: '🖥️' },
  { value: 'light', label: 'Light', icon: '☀️' },
  { value: 'dark', label: 'Dark', icon: '🌙' },
];

export default function Settings() {
  const qc = useQueryClient();
  const theme = useAppStore((s) => s.theme);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const setTheme = useAppStore((s) => s.setTheme);
  const notifications = useAppStore((s) => s.notifications);
  const setNotifications = useAppStore((s) => s.setNotifications);

  // Turning notifications on needs OS permission; only enable if the user grants it.
  const toggleNotifications = async () => {
    if (notifications) {
      setNotifications(false);
      return;
    }
    if (typeof Notification === 'undefined') return;
    const permission =
      Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    setNotifications(permission === 'granted');
  };

  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const alertPreferences = useQuery({
    queryKey: ['alertPreferences'],
    queryFn: () => api.getAlertPreferences(),
  });
  const [alertForm, setAlertForm] = useState({ electionDays: '14', capFraction: '90' });
  useEffect(() => {
    if (alertPreferences.data)
      setAlertForm({
        electionDays: String(alertPreferences.data.rewardElectionDueDays),
        capFraction: String(Math.round(alertPreferences.data.rewardCapNearFraction * 100)),
      });
  }, [alertPreferences.data]);
  const saveAlertPreferences = useMutation({
    mutationFn: () => {
      const electionDays = Number(alertForm.electionDays);
      const capPercent = Number(alertForm.capFraction);
      if (!Number.isInteger(electionDays) || electionDays < 0 || electionDays > 366)
        throw new Error('Election lead days must be an integer from 0 to 366');
      if (!Number.isFinite(capPercent) || capPercent <= 0 || capPercent > 100)
        throw new Error('Cap threshold must be between 1 and 100 percent');
      return api.saveAlertPreferences({
        rewardElectionDueDays: electionDays,
        rewardCapNearFraction: capPercent / 100,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['alertPreferences'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
    },
  });

  const doExport = async () => {
    setBusy('export');
    setStatus(null);
    try {
      const res = await window.shisoPlatform.backupToFile();
      if (res.ok) setStatus({ tone: 'ok', text: `Backup saved to ${res.path}` });
      else if (res.error) setStatus({ tone: 'error', text: res.error });
    } finally {
      setBusy(null);
    }
  };

  const doImport = async () => {
    if (!confirm('Restoring a backup replaces ALL current data in Shiso. Continue?')) return;
    setBusy('import');
    setStatus(null);
    try {
      const res = await window.shisoPlatform.restoreFromFile();
      if (res.ok) {
        await qc.invalidateQueries();
        setStatus({ tone: 'ok', text: `Restored from ${res.path}` });
      } else if (res.error) {
        setStatus({ tone: 'error', text: `Import failed: ${res.error}` });
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="p-6">
      <PageHeader title="Settings" subtitle="Appearance and data" />

      <div className="grid max-w-2xl grid-cols-1 gap-6">
        <Card title="Appearance">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium">Theme</div>
              <div className="text-xs text-slate-500">
                Currently showing {resolvedTheme}
                {theme === 'system' ? ' (following your system)' : ''}.
              </div>
            </div>
            <div
              className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
              role="group"
              aria-label="Theme"
            >
              {THEME_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  data-testid={`theme-${o.value}`}
                  onClick={() => setTheme(o.value)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                    theme === o.value
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span aria-hidden className="mr-1">
                    {o.icon}
                  </span>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </Card>

        <ModulesCard />

        <Card title="Notifications">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium">Desktop notifications</div>
              <div className="text-xs text-slate-500">
                Pop a native notification when a new alert appears (overdue bill, over budget, low
                balance) while Shiso is open. In-app alerts always show under{' '}
                <span className="font-medium">Alerts</span>.
              </div>
            </div>
            <button
              role="switch"
              aria-checked={notifications}
              data-testid="notifications-toggle"
              onClick={toggleNotifications}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                notifications ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  notifications ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </Card>

        <Card title="Reward-readiness alerts">
          <p className="mb-4 text-xs text-slate-500">
            These local thresholds control when Shiso surfaces an input to review. They do not
            recommend a financial action or change reward calculations.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-500">
                Election lead days
              </span>
              <input
                className={inputClass}
                type="number"
                min="0"
                max="366"
                value={alertForm.electionDays}
                onChange={(event) =>
                  setAlertForm((current) => ({ ...current, electionDays: event.target.value }))
                }
                aria-label="Reward election alert lead days"
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-500">
                Cap-near threshold (%)
              </span>
              <input
                className={inputClass}
                type="number"
                min="1"
                max="100"
                value={alertForm.capFraction}
                onChange={(event) =>
                  setAlertForm((current) => ({ ...current, capFraction: event.target.value }))
                }
                aria-label="Reward cap near threshold percent"
              />
            </label>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Button
              testId="save-reward-alert-preferences"
              disabled={saveAlertPreferences.isPending || alertPreferences.isLoading}
              onClick={() => saveAlertPreferences.mutate()}
            >
              {saveAlertPreferences.isPending ? 'Saving…' : 'Save alert thresholds'}
            </Button>
            {saveAlertPreferences.isError && (
              <span className="text-xs text-rose-600">{String(saveAlertPreferences.error)}</span>
            )}
          </div>
        </Card>

        <MarketDataCard />

        <Card title="Data">
          <p className="mb-3 text-sm text-slate-500">
            Shiso stores everything locally in a single SQLite file. Export a portable JSON backup,
            or restore one on a new machine. It also keeps the latest seven daily backups in a{' '}
            <span className="font-medium">backups</span>
            folder beside the data file. Restoring <span className="font-medium">replaces</span> the
            current data only after the backup passes validation.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={doExport} disabled={busy !== null} testId="data-export">
              {busy === 'export' ? 'Exporting…' : 'Export backup…'}
            </Button>
            <Button
              variant="ghost"
              onClick={doImport}
              disabled={busy !== null}
              testId="data-import"
            >
              {busy === 'import' ? 'Importing…' : 'Import backup…'}
            </Button>
            <button
              onClick={() => window.shisoPlatform.revealDataFile()}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Reveal data file…
            </button>
          </div>
          {status && (
            <p
              className={`mt-3 break-words text-sm ${status.tone === 'ok' ? 'text-emerald-600' : 'text-rose-600'}`}
              data-testid="data-status"
            >
              {status.text}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

/**
 * Feature modules. Every non-core view is an optional module the user can show or
 * hide, keeping the nav free of features they don't use. Seeded by the first-run
 * wizard; toggled here anytime. "Set up again" re-opens that wizard.
 */
function ModulesCard() {
  const modules = useAppStore((s) => s.modules);
  const toggleModule = useAppStore((s) => s.toggleModule);
  // "Set up again" re-opens the first-run wizard (App shows it while !onboarded).
  const rerunSetup = () => useAppStore.setState({ onboarded: false });
  const enabledOf = (id: string) => modules.find((m) => m.id === id)?.enabled ?? true;

  return (
    <Card title="Features">
      <div className="mb-3 flex items-start justify-between gap-3">
        <p className="text-sm text-slate-500">
          Show only the tabs you use. Hidden features are turned off in the sidebar but keep their
          data — turn them back on anytime. Core tabs (Dashboard, Transactions, Accounts, Import,
          Settings) always stay.
        </p>
        <button
          onClick={rerunSetup}
          data-testid="modules-rerun-setup"
          className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Set up again
        </button>
      </div>

      <div className="space-y-4">
        {MODULE_GROUPS.map((group) => {
          const mods = MODULE_CATALOG.filter((m) => m.group === group.id);
          if (mods.length === 0) return null;
          return (
            <div key={group.id}>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                {group.label}
              </div>
              <div className="space-y-1.5">
                {mods.map((m) => {
                  const on = enabledOf(m.id);
                  return (
                    <div key={m.id} className="flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <span aria-hidden className="mt-0.5">
                          {m.icon}
                        </span>
                        <div>
                          <div className="text-sm font-medium">{m.label}</div>
                          <div className="text-xs text-slate-500">{m.blurb}</div>
                        </div>
                      </div>
                      <button
                        role="switch"
                        aria-checked={on}
                        aria-label={`Toggle ${m.label}`}
                        data-testid={`module-toggle-${m.id}`}
                        onClick={() => toggleModule(m.id)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                          on ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            on ? 'translate-x-5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/**
 * BYOK (bring-your-own-key) market data. Shiso stays fully offline until the user
 * pastes their own provider API key and opts in; the key is stored locally next to
 * the SQLite file and never leaves the machine (it is excluded from backups).
 */
function MarketDataCard() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ['priceConfig'], queryFn: () => api.getPriceConfig() });

  const [enabled, setEnabled] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [saved, setSaved] = useState(false);

  // Seed the form once the stored config loads.
  useEffect(() => {
    if (config.data) {
      setEnabled(config.data.enabled);
      setApiKey(config.data.apiKey);
    }
  }, [config.data]);

  const save = useMutation({
    mutationFn: () =>
      api.setPriceConfig({ enabled, provider: 'twelvedata', apiKey: apiKey.trim() }),
    onSuccess: () => {
      setSaved(true);
      qc.invalidateQueries({ queryKey: ['priceConfig'] });
      qc.invalidateQueries({ queryKey: ['investmentReport'] });
      setTimeout(() => setSaved(false), 2500);
    },
  });

  return (
    <Card title="Market data (live prices)">
      <p className="mb-3 text-sm text-slate-500">
        Optional. Shiso values investments <span className="font-medium">offline</span> from your
        imported history. Add your own <span className="font-medium">Twelve Data</span> API key to
        also fetch end-of-day prices and see current market value and unrealized gains. The key is
        stored locally and is never included in a backup.
      </p>

      <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>
          Create a free account at{' '}
          <a
            href="https://twelvedata.com/pricing"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-emerald-600 hover:underline"
          >
            twelvedata.com
          </a>{' '}
          (the free “Basic” plan is 800 requests/day — plenty for a daily refresh).
        </li>
        <li>Confirm your email and sign in to open the dashboard.</li>
        <li>
          Copy your key from the dashboard’s <span className="font-medium">API Keys</span> section.
        </li>
        <li>Paste it below, turn on live prices, and save.</li>
      </ol>

      <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="text-sm font-medium">Enable live prices</div>
        <button
          role="switch"
          aria-checked={enabled}
          data-testid="prices-toggle"
          onClick={() => setEnabled((v) => !v)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
            enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
              enabled ? 'translate-x-5' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      <label className="mt-3 block text-sm">
        <span className="mb-1 block font-medium">Twelve Data API key</span>
        <input
          type="password"
          className={inputClass}
          data-testid="prices-apikey"
          placeholder="paste your key"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
      </label>

      <div className="mt-3 flex items-center gap-3">
        <Button onClick={() => save.mutate()} disabled={save.isPending} testId="prices-save">
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        {saved && <span className="text-sm text-emerald-600">Saved</span>}
        {enabled && !apiKey.trim() && (
          <span className="text-sm text-amber-600">Add a key to fetch prices.</span>
        )}
      </div>
    </Card>
  );
}
