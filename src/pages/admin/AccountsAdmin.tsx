import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, AlertCircle, Building2, CheckCircle2, KeyRound, Loader2, Pencil, Plus, Shield, Trash2, UserCog, Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ThemeToggle } from '@/components/ThemeToggle';
import { KosmyBoardMark } from '@/components/KosmyBoardMark';
import { useAuth } from '@/contexts/AuthContext';
import {
  AdminAccount, AdminRole, Structure, createAccount, deleteAccount, getAccounts, getAdminCompanies,
  resetAccountPassword, updateAccount,
} from '@/config/apiConfig';

const SECTION = 'bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800';
const PASSWORD_MIN_LENGTH = 10;

const ROLE_LABEL: Record<AdminRole, string> = {
  admin: 'Administrateur (tous les droits)',
  structure_admin: 'Admin de structure',
};

/** Mot de passe lisible, à transmettre à la personne (elle le changera dans « Mon compte »). */
function generatePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = new Uint32Array(14);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
}

function StructureChecklist({ structures, value, onChange }: {
  structures: Structure[]; value: string[]; onChange: (ids: string[]) => void;
}) {
  if (structures.length === 0) {
    return <p className="text-sm text-muted-foreground">Créez d'abord une structure (Gérer les documents).</p>;
  }
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
      {structures.map(s => (
        <label key={s.id} className="flex items-center gap-2 p-2 rounded-md hover:bg-muted cursor-pointer">
          <input
            type="checkbox"
            checked={value.includes(s.id)}
            onChange={() => toggle(s.id)}
            className="h-4 w-4 accent-blue-600 shrink-0"
          />
          <span className="text-sm truncate">{s.name}</span>
        </label>
      ))}
    </div>
  );
}

export function AccountsAdmin() {
  const navigate = useNavigate();
  const { isAdmin, isFullAdmin, loading: authLoading, username: me } = useAuth();
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Création
  const [creating, setCreating] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('structure_admin');
  const [newStructures, setNewStructures] = useState<string[]>([]);

  // Modification
  const [editing, setEditing] = useState<AdminAccount | null>(null);
  const [editRole, setEditRole] = useState<AdminRole>('structure_admin');
  const [editStructures, setEditStructures] = useState<string[]>([]);
  const [editActive, setEditActive] = useState(true);
  const [editVideos, setEditVideos] = useState(true);

  // Mot de passe
  const [resetting, setResetting] = useState<AdminAccount | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, c] = await Promise.all([getAccounts(), getAdminCompanies()]);
      setAccounts(a.accounts);
      setStructures(c.companies);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les comptes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!isAdmin) { navigate('/admin/login'); return; }
    if (!isFullAdmin) { navigate('/'); return; }
    load();
  }, [authLoading, isAdmin, isFullAdmin, navigate, load]);

  const structureName = (id: string) => structures.find(s => s.id === id)?.name ?? '—';

  const run = async (fn: () => Promise<void>, done?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openCreate = () => {
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword(generatePassword());
    setNewRole('structure_admin');
    setNewStructures([]);
    setCreating(true);
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run(async () => {
      await createAccount({
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || undefined,
        password: newPassword,
        role: newRole,
        structureIds: newRole === 'structure_admin' ? newStructures : [],
      });
    }, `Compte « ${newUsername.trim()} » créé. Transmettez-lui son mot de passe : ${newPassword}`);
    if (ok) setCreating(false);
  };

  const openEdit = (a: AdminAccount) => {
    setEditing(a);
    setEditRole(a.role);
    setEditStructures(a.structureIds);
    setEditActive(a.active);
    setEditVideos(a.canGenerateVideos);
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const ok = await run(async () => {
      await updateAccount(editing.id, {
        role: editRole,
        structureIds: editStructures,
        active: editActive,
        canGenerateVideos: editVideos,
      });
    }, `Compte « ${editing.username} » mis à jour.`);
    if (ok) setEditing(null);
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetting) return;
    const password = resetPassword;
    const ok = await run(async () => { await resetAccountPassword(resetting.id, password); },
      `Nouveau mot de passe de « ${resetting.username} » : ${password}. Ses sessions ouvertes sont fermées.`);
    if (ok) setResetting(null);
  };

  const remove = async (a: AdminAccount) => {
    if (!window.confirm(`Supprimer le compte « ${a.username} » ? Cette action est irréversible.`)) return;
    await run(async () => { await deleteAccount(a.id); }, `Compte « ${a.username} » supprimé.`);
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <header className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border-b dark:border-slate-800 sticky top-0 z-10 shadow-sm">
        <div className="px-4 py-4 max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')} title="Retour">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <button onClick={() => navigate('/')} className="flex items-center gap-2 hover:opacity-80 transition-opacity">
              <div className="bg-white rounded-lg p-2 shadow-sm">
                <img src="https://i.postimg.cc/YCNJPVd6/Clear-Doc.png" alt="ClearDoc Logo" className="h-6 w-6 object-contain" />
              </div>
              <span className="text-xl font-bold text-gray-900 dark:text-gray-100">ClearDoc</span>
            </button>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="px-4 py-8 max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">Comptes administrateurs</h1>
            <p className="text-muted-foreground mt-1">
              Un admin de structure gère seulement le contenu de ses structures : ses explications, ses fiches de paie, ses documents et son code d'accès.
            </p>
          </div>
          <Button onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" />
            Nouveau compte
          </Button>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="flex items-start gap-2 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="break-all">{notice}</span>
          </div>
        )}

        <ul className="space-y-3">
          {accounts.map(a => (
            <li key={a.id} className={`${SECTION} p-4 flex flex-col md:flex-row md:items-center gap-3`}>
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold truncate">{a.displayName || a.username}</span>
                  {a.displayName && <span className="text-sm text-muted-foreground">({a.username})</span>}
                  {a.username === me && <Badge variant="secondary">vous</Badge>}
                  <Badge variant={a.role === 'admin' ? 'default' : 'outline'} className="gap-1">
                    {a.role === 'admin' ? <Shield className="h-3 w-3" /> : <UserCog className="h-3 w-3" />}
                    {a.role === 'admin' ? 'Administrateur' : 'Admin de structure'}
                  </Badge>
                  {!a.active && <Badge variant="destructive">Désactivé</Badge>}
                  {a.kosmyLinked && (
                    <Badge variant="outline" className="gap-1">
                      <KosmyBoardMark className="h-3 w-3" />
                      Kosmy Board
                    </Badge>
                  )}
                </div>
                {a.role === 'structure_admin' && (
                  <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5" />
                    {a.structureIds.length ? a.structureIds.map(structureName).join(', ') : 'Aucune structure'}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {a.hasPassword ? 'Mot de passe' : 'Connexion par Kosmy Board seulement'}
                  {' · '}
                  {a.lastLoginAt ? `Dernière connexion : ${new Date(`${a.lastLoginAt}Z`).toLocaleString('fr-FR')}` : 'Jamais connecté'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <Button variant="outline" size="sm" onClick={() => openEdit(a)} className="gap-1.5">
                  <Pencil className="h-3.5 w-3.5" />
                  Modifier
                </Button>
                {a.username !== me && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setResetting(a); setResetPassword(generatePassword()); }}
                      className="gap-1.5"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Mot de passe
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => remove(a)}
                      className="gap-1.5 text-red-600 hover:text-red-700 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Supprimer
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </main>

      {/* Création */}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <form onSubmit={submitCreate} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Nouveau compte</DialogTitle>
              <DialogDescription>La personne pourra changer son mot de passe dans « Mon compte ».</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="new-username">Identifiant</Label>
              <Input id="new-username" value={newUsername} onChange={e => setNewUsername(e.target.value)} required autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-display">Nom affiché (facultatif)</Label>
              <Input id="new-display" value={newDisplayName} onChange={e => setNewDisplayName(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">Mot de passe provisoire</Label>
              <div className="flex gap-2">
                <Input
                  id="new-password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  minLength={PASSWORD_MIN_LENGTH}
                  required
                  autoComplete="off"
                  className="font-mono"
                />
                <Button type="button" variant="outline" size="icon" onClick={() => setNewPassword(generatePassword())} title="Générer">
                  <Wand2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-role">Rôle</Label>
              <Select value={newRole} onValueChange={v => setNewRole(v as AdminRole)}>
                <SelectTrigger id="new-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="structure_admin">{ROLE_LABEL.structure_admin}</SelectItem>
                  <SelectItem value="admin">{ROLE_LABEL.admin}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {newRole === 'structure_admin' && (
              <div className="space-y-1.5">
                <Label>Structures gérées</Label>
                <StructureChecklist structures={structures} value={newStructures} onChange={setNewStructures} />
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Annuler</Button>
              <Button type="submit" disabled={busy} className="gap-2">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Créer le compte
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modification */}
      <Dialog open={Boolean(editing)} onOpenChange={open => { if (!open) setEditing(null); }}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <form onSubmit={submitEdit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Modifier « {editing?.username} »</DialogTitle>
              {editing?.kosmyLinked && (
                <DialogDescription>
                  Ce compte est relié à Kosmy Board : le Board peut aussi changer son rôle et sa structure.
                </DialogDescription>
              )}
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="edit-role">Rôle</Label>
              <Select value={editRole} onValueChange={v => setEditRole(v as AdminRole)} disabled={editing?.username === me}>
                <SelectTrigger id="edit-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="structure_admin">{ROLE_LABEL.structure_admin}</SelectItem>
                  <SelectItem value="admin">{ROLE_LABEL.admin}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {editRole === 'structure_admin' && (
              <div className="space-y-1.5">
                <Label>Structures gérées</Label>
                <StructureChecklist structures={structures} value={editStructures} onChange={setEditStructures} />
              </div>
            )}
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="edit-active">Compte actif</Label>
              <Switch id="edit-active" checked={editActive} onCheckedChange={setEditActive} disabled={editing?.username === me} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="edit-videos">Peut générer des vidéos</Label>
              <Switch id="edit-videos" checked={editVideos} onCheckedChange={setEditVideos} />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>Annuler</Button>
              <Button type="submit" disabled={busy} className="gap-2">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Nouveau mot de passe */}
      <Dialog open={Boolean(resetting)} onOpenChange={open => { if (!open) setResetting(null); }}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submitReset} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Nouveau mot de passe pour « {resetting?.username} »</DialogTitle>
              <DialogDescription>Ses sessions ouvertes seront fermées. Transmettez-lui ce mot de passe.</DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input
                value={resetPassword}
                onChange={e => setResetPassword(e.target.value)}
                minLength={PASSWORD_MIN_LENGTH}
                required
                autoComplete="off"
                className="font-mono"
                aria-label="Nouveau mot de passe"
              />
              <Button type="button" variant="outline" size="icon" onClick={() => setResetPassword(generatePassword())} title="Générer">
                <Wand2 className="h-4 w-4" />
              </Button>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setResetting(null)}>Annuler</Button>
              <Button type="submit" disabled={busy}>Changer le mot de passe</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
