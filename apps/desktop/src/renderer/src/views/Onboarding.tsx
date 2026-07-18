import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Button } from '../components/ui';
import { useAppStore } from '../store';
import {
  ACCOUNT_TYPE_META,
  MODULE_CATALOG,
  MODULE_GROUPS,
  seedModules,
  type AccountType,
  type ModuleId,
} from '../modules';

/**
 * First-run setup wizard (FreeTaxUSA-style). Two steps: (1) which account types
 * the user has, which (2) seeds a pre-checked set of feature modules they can
 * override. Finishing writes the chosen modules and flips `onboarded` so the
 * wizard never reappears. Shown as a full-screen overlay from `App` while
 * `onboarded` is false; existing users are grandfathered past it (see store).
 */
export default function Onboarding() {
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);
  const dismissOnboarding = useAppStore((s) => s.dismissOnboarding);

  // Prefill account types from any accounts the user already created (a returning
  // user who reset onboarding, or one who added accounts before finishing setup).
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const heldTypes = useMemo(
    () => new Set((accounts.data ?? []).map((a) => a.type as AccountType)),
    [accounts.data],
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [types, setTypes] = useState<Set<AccountType>>(new Set());
  const [enabled, setEnabled] = useState<Set<ModuleId>>(new Set());
  const [prefilled, setPrefilled] = useState(false);

  // Seed the account-type selection once existing accounts load (don't clobber an
  // in-progress manual selection).
  useEffect(() => {
    if (!prefilled && accounts.data && heldTypes.size > 0) {
      setTypes(new Set(heldTypes));
      setPrefilled(true);
    }
  }, [accounts.data, heldTypes, prefilled]);

  const toggleType = (t: AccountType) =>
    setTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  const toggleModule = (id: ModuleId) =>
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Advancing to step 2 (re)seeds the module defaults from the chosen account types.
  const goToModules = () => {
    setEnabled(seedModules(types));
    setStep(2);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-6 py-5 dark:border-slate-800">
          <div className="text-xl font-semibold tracking-tight">🌿 Welcome to Shiso</div>
          <p className="mt-1 text-sm text-slate-500">
            {step === 1
              ? 'Tell us what you have so we can tailor Shiso to you. You can change everything later in Settings.'
              : 'Pick what you want to track. We pre-selected a few based on your accounts — turn anything on or off.'}
          </p>
          <div className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-400">
            <span className={step === 1 ? 'text-emerald-600' : ''}>1 · Accounts</span>
            <span aria-hidden>→</span>
            <span className={step === 2 ? 'text-emerald-600' : ''}>2 · Features</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 1 ? (
            <fieldset>
              <legend className="mb-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                Which accounts do you have?
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ACCOUNT_TYPE_META.map((t) => (
                  <label
                    key={t.id}
                    data-testid={`onboard-type-${t.id}`}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
                      types.has(t.id)
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-emerald-600"
                      checked={types.has(t.id)}
                      onChange={() => toggleType(t.id)}
                    />
                    <span aria-hidden>{t.icon}</span>
                    <span className="font-medium">{t.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <div className="space-y-5">
              {MODULE_GROUPS.map((group) => {
                const mods = MODULE_CATALOG.filter((m) => m.group === group.id);
                if (mods.length === 0) return null;
                return (
                  <fieldset key={group.id}>
                    <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                      {group.label}
                    </legend>
                    <div className="grid grid-cols-1 gap-2">
                      {mods.map((m) => (
                        <label
                          key={m.id}
                          data-testid={`onboard-module-${m.id}`}
                          className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
                            enabled.has(m.id)
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30'
                              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 accent-emerald-600"
                            checked={enabled.has(m.id)}
                            onChange={() => toggleModule(m.id)}
                          />
                          <span aria-hidden className="mt-0.5">
                            {m.icon}
                          </span>
                          <span>
                            <span className="font-medium">{m.label}</span>
                            <span className="block text-xs text-slate-500">{m.blurb}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4 dark:border-slate-800">
          <button
            onClick={dismissOnboarding}
            data-testid="onboard-skip"
            className="text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          >
            Skip — show everything
          </button>
          <div className="flex gap-2">
            {step === 2 && (
              <Button variant="ghost" onClick={() => setStep(1)} testId="onboard-back">
                Back
              </Button>
            )}
            {step === 1 ? (
              <Button onClick={goToModules} testId="onboard-next">
                Continue
              </Button>
            ) : (
              <Button onClick={() => completeOnboarding([...enabled])} testId="onboard-finish">
                Get started
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
