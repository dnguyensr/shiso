import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, formatCurrency } from '../api';
import { Button, Card, Field, PageHeader, Empty, inputClass } from '../components/ui';

const ACCOUNT_TYPES = ['checking', 'savings', 'credit_card', 'cash', 'investment', 'loan', 'other'];

export default function Accounts() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.listAccounts() });
  const adapters = useQuery({ queryKey: ['adapters'], queryFn: () => api.listAdapters() });

  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [type, setType] = useState('checking');
  const [adapterId, setAdapterId] = useState('generic');
  const [startingBalance, setStartingBalance] = useState('0');

  const create = useMutation({
    mutationFn: () =>
      api.createAccount({
        name,
        institution,
        type,
        adapterId,
        startingBalance: Math.round(Number.parseFloat(startingBalance || '0') * 100),
      }),
    onSuccess: () => {
      setName('');
      setInstitution('');
      setStartingBalance('0');
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteAccount(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  });

  return (
    <div className="p-6">
      <PageHeader title="Accounts" subtitle="Each account maps to an institution CSV format (adapter)." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Add account" className="lg:col-span-1">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate();
            }}
          >
            <Field label="Name">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Everyday Checking" />
            </Field>
            <Field label="Institution">
              <input className={inputClass} value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="Chase" />
            </Field>
            <Field label="Type">
              <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="CSV adapter">
              <select className={inputClass} value={adapterId} onChange={(e) => setAdapterId(e.target.value)}>
                {(adapters.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Starting balance">
              <input className={inputClass} value={startingBalance} onChange={(e) => setStartingBalance(e.target.value)} />
            </Field>
            <Button type="submit" disabled={create.isPending || !name.trim()}>
              {create.isPending ? 'Adding…' : 'Add account'}
            </Button>
          </form>
        </Card>

        <Card title="Your accounts" className="lg:col-span-2">
          {(accounts.data?.length ?? 0) === 0 ? (
            <Empty title="No accounts yet" hint="Add your first account to start importing." />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-400">
                  <th className="py-2">Name</th>
                  <th>Institution</th>
                  <th>Type</th>
                  <th className="text-right">Starting</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {accounts.data!.map((a) => (
                  <tr key={a.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 font-medium">{a.name}</td>
                    <td className="text-slate-500">{a.institution || '—'}</td>
                    <td className="text-slate-500">{a.type.replace('_', ' ')}</td>
                    <td className="text-right">{formatCurrency(a.startingBalance)}</td>
                    <td className="text-right">
                      <button
                        className="text-xs text-rose-500 hover:underline"
                        onClick={() => remove.mutate(a.id)}
                      >
                        delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
