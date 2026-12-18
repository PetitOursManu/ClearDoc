import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { useAuth } from '@/contexts/AuthContext';
import { getLoginLogs, LoginLog } from '@/config/apiConfig';

/** Journal des connexions (réussies et refusées), comptes admin seulement. */
export function LoginJournal() {
  const { isFullAdmin } = useAuth();
  const [logs, setLogs] = useState<LoginLog[]>([]);
  const [total, setTotal] = useState(0);
  const [failuresLastDay, setFailuresLastDay] = useState(0);
  const [onlyFailures, setOnlyFailures] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (offset: number, failures: boolean) => {
    setLoading(true);
    try {
      const r = await getLoginLogs(offset, failures);
      setLogs(prev => (offset === 0 ? r.logs : [...prev, ...r.logs]));
      setTotal(r.total);
      setFailuresLastDay(r.failuresLastDay);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement impossible');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (isFullAdmin) load(0, onlyFailures); }, [isFullAdmin, onlyFailures, load]);

  if (!isFullAdmin) return <Navigate to="/admin" replace />;

  return (
    <div className="px-4 py-8 max-w-5xl mx-auto">
      <AdminPageHeader
        title="Journal de connexion"
        description={`Toutes les tentatives de connexion à l’administration. ${failuresLastDay} échec(s) ces dernières 24 heures.`}
      />
      <div className="flex items-center gap-2 mb-4">
        <Switch id="only-failures" checked={onlyFailures} onCheckedChange={setOnlyFailures} />
        <Label htmlFor="only-failures">Seulement les échecs</Label>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden">
        <ul className="divide-y dark:divide-slate-800">
          {logs.map(l => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              {l.success
                ? <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" aria-label="réussie" />
                : <XCircle className="h-4 w-4 text-red-600 shrink-0" aria-label="refusée" />}
              <span className="font-medium min-w-[8rem] break-all">{l.username}</span>
              <span className="text-muted-foreground font-mono text-xs">{l.ip ?? '—'}</span>
              <span className="text-muted-foreground ml-auto text-xs">{new Date(`${l.logged_at}Z`).toLocaleString('fr-FR')}</span>
            </li>
          ))}
          {!loading && logs.length === 0 && <li className="px-4 py-10 text-center text-muted-foreground">Aucune connexion.</li>}
        </ul>
      </div>
      <div className="flex justify-center mt-4">
        {loading
          ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          : logs.length < total && <Button variant="outline" onClick={() => load(logs.length, onlyFailures)}>Afficher plus</Button>}
      </div>
    </div>
  );
}
