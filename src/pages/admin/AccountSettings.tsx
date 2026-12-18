import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Shield } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';
import { closeOtherSessions, getMySessions, MySession } from '@/config/apiConfig';

/** Appareil lisible à partir du navigateur déclaré. */
function deviceOf(ua: string | null) {
  if (!ua) return 'Appareil inconnu';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone / iPad' : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Autre';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  return `${browser} · ${os}`;
}

/** Sessions ouvertes du compte, et déconnexion des autres appareils. */
function SessionsCard() {
  const [sessions, setSessions] = useState<MySession[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const load = () => getMySessions().then(r => setSessions(r.sessions)).catch(() => setSessions([]));
  useEffect(() => { load(); }, []);
  const closeOthers = async () => {
    const r = await closeOtherSessions();
    setMessage(r.closed ? `${r.closed} autre(s) session(s) fermée(s).` : 'Aucune autre session ouverte.');
    load();
  };
  return (
    <section className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800 p-5 space-y-3">
      <h2 className="font-semibold">Mes sessions ouvertes</h2>
      <ul className="divide-y dark:divide-slate-800 text-sm">
        {sessions.map((s, i) => (
          <li key={i} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">{deviceOf(s.userAgent)}</span>
            {s.current && <span className="text-xs rounded-full bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 px-2 py-0.5">cet appareil</span>}
            <span className="text-xs text-muted-foreground font-mono">{s.ip ?? ''}</span>
            <span className="text-xs text-muted-foreground ml-auto">Actif le {new Date(s.lastSeenAt).toLocaleString('fr-FR')}</span>
          </li>
        ))}
      </ul>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      <Button variant="outline" onClick={closeOthers} disabled={sessions.length < 2}>Déconnecter mes autres appareils</Button>
    </section>
  );
}

const SECTION = 'bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800 p-5';
const PASSWORD_MIN_LENGTH = 10;

/** Mon compte : changement du mot de passe (coupe les autres sessions ouvertes). */
export function AccountSettings() {
  const navigate = useNavigate();
  const { isAdmin, username, role, hasPassword, loading: authLoading } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !isAdmin) navigate('/admin/login');
  }, [authLoading, isAdmin, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword.length < PASSWORD_MIN_LENGTH) {
      setError(`Le nouveau mot de passe doit faire au moins ${PASSWORD_MIN_LENGTH} caractères.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossible de changer le mot de passe');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Mot de passe changé. Vos autres sessions ouvertes ont été déconnectées.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de changer le mot de passe');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || !isAdmin) {
    return (
      <div className="py-24 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="w-full">

      <main className="px-4 py-8 max-w-xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Mon compte</h1>
          <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5" />
            {username} · {role === 'structure_admin' ? 'Administrateur de structure' : 'Administrateur principal'}
          </p>
        </div>

        {!hasPassword ? (
          <div className={`${SECTION} text-sm text-muted-foreground`}>
            Ce compte a été créé par Kosmy Board : il n'a pas de mot de passe et se connecte uniquement par le Board.
          </div>
        ) : (
        <form onSubmit={handleSubmit} className={`${SECTION} space-y-4`}>
          <h2 className="font-semibold flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            Changer mon mot de passe
          </h2>

          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-start gap-2 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
              {notice}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="current-password">Mot de passe actuel</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-password">Nouveau mot de passe</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">Au moins {PASSWORD_MIN_LENGTH} caractères. Une phrase facile à retenir est idéale.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-password">Confirmer le nouveau mot de passe</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <Button type="submit" disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            Changer le mot de passe
          </Button>
        </form>
        )}
        <SessionsCard />
      </main>
    </div>
  );
}
