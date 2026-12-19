import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Download, Loader2, Save, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { useAuth } from '@/contexts/AuthContext';
import {
  applyImport, cancelImport, createBackup, deleteBackup, exportUrl, getBackups, uploadImportArchive,
  BackupFile, ImportPreview,
} from '@/config/apiConfig';

const SECTION = 'bg-card rounded-2xl shadow-sm border border-border p-5 space-y-4';

const TABLE_LABELS: Record<string, string> = {
  documents: 'Explications', categories: 'Catégories', companies: 'Structures', pdf_files: 'Documents PDF',
  company_pdfs: 'Assignations de PDF', payslip_models: 'Fiches de paie', payslip_zones: 'Zones des fiches',
  info_blocks: 'Blocs d’informations', settings: 'Réglages', admin_users: 'Comptes admin',
  admin_structures: 'Structures des comptes', descriptions: 'Anciennes descriptions', payslip_settings: 'Ancienne fiche',
};

const size = (n: number) => (n > 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);

/** Export et import de toutes les données de ClearDoc (comptes admin). */
export function BackupPage() {
  const { isFullAdmin } = useAuth();
  const [accounts, setAccounts] = useState(false);
  const [secrets, setSecrets] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [backingUp, setBackingUp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadBackups = useCallback(() => getBackups().then(r => setBackups(r.backups)).catch(() => setBackups([])), []);
  useEffect(() => { if (isFullAdmin) loadBackups(); }, [isFullAdmin, loadBackups]);

  if (!isFullAdmin) return <Navigate to="/admin" replace />;

  const send = async () => {
    if (!file) return;
    setError(null);
    setNotice(null);
    setProgress(0);
    try {
      setPreview(await uploadImportArchive(file, setProgress));
      setConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Archive refusée');
    } finally {
      setProgress(null);
    }
  };

  const reset = async () => {
    if (preview) await cancelImport(preview.importId).catch(() => undefined);
    setPreview(null);
    setFile(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const apply = async () => {
    if (!preview) return;
    setApplying(true);
    setError(null);
    try {
      const r = await applyImport(preview.importId);
      setNotice(`Import terminé : ${Object.values(r.imported).reduce((a, b) => a + b, 0)} éléments et ${r.files} fichiers. Sauvegarde d’avant import : ${r.backup}.`
        + (r.accountsReplaced ? ' Les comptes ont été remplacés : reconnectez-vous avec un compte de l’archive.' : ''));
      setPreview(null);
      setFile(null);
      if (r.accountsReplaced) setTimeout(() => { window.location.href = '/admin/login'; }, 4000);
      else loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import impossible');
    } finally {
      setApplying(false);
    }
  };

  const backupNow = async () => {
    setBackingUp(true);
    try {
      const r = await createBackup();
      setNotice(`Sauvegarde créée : ${r.name}`);
      loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sauvegarde impossible');
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="px-4 py-8 max-w-4xl mx-auto">
      <AdminPageHeader
        title="Export et import"
        description="Toutes les données de ClearDoc dans une archive .zip : pour garder une copie, ou pour tout remettre sur un nouveau ClearDoc."
      />
      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />{error}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 flex items-start gap-2 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" /><span className="break-all">{notice}</span>
        </div>
      )}

      <div className="space-y-6">
        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Exporter</h2>
          <p className="text-sm text-muted-foreground">
            Explications, catégories, structures (et leurs codes), fiches de paie et zones, informations, documents PDF, images, vidéos, filigrane et réglages.
          </p>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="exp-accounts">Inclure les comptes admin</Label>
              <p className="text-xs text-muted-foreground">Identifiants, mots de passe chiffrés, rôles et structures.</p>
            </div>
            <Switch id="exp-accounts" checked={accounts} onCheckedChange={setAccounts} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="exp-secrets">Inclure les clés d’API et secrets</Label>
              <p className="text-xs text-muted-foreground">Clés d’IA, de voix, secret Kosmy Board : gardez alors l’archive en lieu sûr.</p>
            </div>
            <Switch id="exp-secrets" checked={secrets} onCheckedChange={setSecrets} />
          </div>
          <Button asChild className="gap-2">
            <a href={exportUrl({ accounts, secrets })} download><Download className="h-4 w-4" />Télécharger l’archive</a>
          </Button>
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Importer</h2>
          <p className="text-sm text-muted-foreground">
            Remplace le contenu de ce ClearDoc par celui d’une archive. Une sauvegarde complète est faite juste avant. Sans comptes dans l’archive, les comptes d’ici sont gardés ; sans clés, les clés d’ici aussi, avec leur service d’IA et la connexion Kosmy Board. Une grosse archive peut prendre plusieurs minutes : laissez cette page ouverte.
          </p>
          {!preview ? (
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
              <input
                ref={inputRef}
                type="file"
                accept=".zip,application/zip"
                onChange={e => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm text-muted-foreground file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-sm file:font-medium file:bg-muted file:text-foreground"
                aria-label="Archive ClearDoc"
              />
              <Button onClick={send} disabled={!file || progress !== null} className="gap-2 shrink-0">
                {progress !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Vérifier l’archive
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm">
                Archive {preview.exportedAt ? `du ${new Date(preview.exportedAt).toLocaleString('fr-FR')}` : ''} :
                {preview.accounts ? ' avec les comptes' : ' sans les comptes'}, {preview.secrets ? 'avec les clés' : 'sans les clés'}, {preview.files} fichier(s).
              </p>
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                {Object.entries(preview.counts).filter(([, n]) => n > 0).map(([t, n]) => (
                  <li key={t} className="flex justify-between border-b border-dashed py-1"><span>{TABLE_LABELS[t] ?? t}</span><strong>{n}</strong></li>
                ))}
              </ul>
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>
                  Tout le contenu actuel de ce ClearDoc sera remplacé.
                  {preview.accounts && ' Les comptes aussi : vous serez déconnecté et devrez vous reconnecter avec un compte de l’archive.'}
                </span>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="h-4 w-4 accent-[#B94E33]" />
                J’ai compris : remplacer le contenu de ce ClearDoc.
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={reset} disabled={applying}>Annuler</Button>
                <Button variant="destructive" onClick={apply} disabled={!confirmed || applying} className="gap-2">
                  {applying && <Loader2 className="h-4 w-4 animate-spin" />}Remplacer par l’archive
                </Button>
              </div>
            </div>
          )}
          {progress !== null && <Progress value={Math.round(progress * 100)} aria-label="Envoi de l’archive" />}
        </section>

        <section className={SECTION}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-lg">Sauvegardes sur le serveur</h2>
            <Button variant="outline" size="sm" onClick={backupNow} disabled={backingUp} className="gap-2">
              {backingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Sauvegarder maintenant
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">Complètes (comptes et clés compris). Une est faite automatiquement avant chaque import.</p>
          {backups.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune sauvegarde.</p>
          ) : (
            <ul className="divide-y">
              {backups.map(b => (
                <li key={b.name} className="py-2 flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-mono break-all flex-1 min-w-0">{b.name}</span>
                  <span className="text-muted-foreground">{size(b.size)}</span>
                  <Button variant="ghost" size="icon" asChild><a href={`/api/admin/backups/${encodeURIComponent(b.name)}`} download aria-label="Télécharger"><Download className="h-4 w-4" /></a></Button>
                  <Button variant="ghost" size="icon" className="text-red-600" aria-label="Supprimer"
                    onClick={async () => { if (window.confirm(`Supprimer ${b.name} ?`)) { await deleteBackup(b.name); loadBackups(); } }}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
