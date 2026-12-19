import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clapperboard, PackageMinus, PackagePlus, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogError } from '@/components/DialogError';
import {
  API_CONFIG, getRemotionLatest, getRemotionStatus, RemotionLatest, RemotionStatus, streamSSE, uninstallRemotion,
} from '@/config/apiConfig';
import { Section, Spinner } from './parts';

/** Codes de couleur des programmes en ligne de commande, illisibles ici. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** Remotion : le programme qui fabrique la vidéo sur le serveur. */
export function EngineTab({ status, onStatus }: { status: RemotionStatus; onStatus: (s: RemotionStatus) => void }) {
  // `following` : cette page a lancé l'installation et en suit le journal.
  const [following, setFollowing] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [latest, setLatest] = useState<RemotionLatest | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const incomplete = Boolean(status.missing?.length);
  const installing = following || Boolean(status.installing);
  const newer = status.installed && latest && latest.version !== status.version ? latest.version : null;
  const upToDate = status.installed && !incomplete && Boolean(latest) && !newer;

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [logs]);

  useEffect(() => {
    getRemotionStatus().then(onStatus).catch(() => { /* l'état déjà lu reste affiché */ });
    getRemotionLatest().then(setLatest).catch(() => { /* sans réponse de npm, la mise à jour reste proposée */ });
  }, [onStatus]);

  // Installation lancée avant d'ouvrir cette page : elle continue sur le serveur, on attend sa fin.
  useEffect(() => {
    if (following || !status.installing) return;
    const timer = setInterval(() => { getRemotionStatus().then(onStatus).catch(() => {}); }, 5000);
    return () => clearInterval(timer);
  }, [following, status.installing, onStatus]);

  const install = async () => {
    setFollowing(true);
    setLogs([]);
    setError(null);
    try {
      await streamSSE(API_CONFIG.remotionInstallUrl, data => {
        if (data.log) setLogs(prev => [...prev, String(data.log).replace(ANSI, '').replace(/\n+$/, '')]);
        if (data.error) setError(data.error);
        if (data.done) setLogs(prev => [...prev, '✓ Terminé.']);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Installation impossible');
    } finally {
      await getRemotionStatus().then(onStatus).catch(() => {});
      setFollowing(false);
    }
  };

  const uninstall = async () => {
    if (!window.confirm('Désinstaller le moteur ? Les vidéos déjà créées restent disponibles.')) return;
    setError(null);
    try {
      await uninstallRemotion();
      onStatus({ installed: false, version: null });
      setLogs([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Désinstallation impossible');
    }
  };

  const label = installing ? (status.installed ? 'Mise à jour…' : 'Installation…')
    : !status.installed ? 'Installer le moteur'
      : upToDate ? 'À jour'
        : newer ? `Mettre à jour vers la ${newer}` : 'Mettre à jour';

  return (
    <Section
      title="Moteur vidéo (Remotion)"
      icon={<Clapperboard className="h-5 w-5 text-muted-foreground" />}
      help="Le programme qui fabrique les vidéos sur votre serveur (environ 600 Mo, le double pendant une mise à jour). Il est rangé avec vos données : il reste en place quand ClearDoc est mis à jour."
      aside={status.installed
        ? <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />{incomplete ? 'À mettre à jour' : 'Installé'}{status.version ? ` (v${status.version})` : ''}</Badge>
        : <Badge variant="secondary" className="gap-1"><XCircle className="h-3.5 w-3.5" />Non installé</Badge>}
    >
      {incomplete && <p className="mb-3 text-sm text-amber-800 dark:text-amber-300">À mettre à jour avant de créer une vidéo : {status.missing?.join(', ')}.</p>}
      {newer && !incomplete && <p className="mb-3 text-sm">La version {newer} est disponible. Vous pouvez continuer avec la vôtre.</p>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={install} disabled={installing || upToDate} className="gap-2">
          {installing ? <Spinner /> : <PackagePlus className="h-4 w-4" />}{label}
        </Button>
        <Button onClick={uninstall} disabled={installing || !status.installed} variant="outline" className="gap-2"><PackageMinus className="h-4 w-4" />Désinstaller</Button>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Une nouvelle version est installée à côté puis essayée avec une petite vidéo. Si l’essai échoue, l’ancienne reste en service. Comptez quelques minutes.
        {latest?.next && ` Remotion ${latest.next} existe, mais ClearDoc reste sur la version ${latest.version.split('.')[0]}, pour laquelle ses vidéos sont faites.`}
      </p>
      <div className="mt-3 empty:hidden"><DialogError message={error} /></div>
      {(installing || logs.length > 0) && (
        <div ref={logRef} className="mt-4 h-48 overflow-y-auto rounded-xl bg-slate-950 text-slate-200 font-mono text-xs p-3 whitespace-pre-wrap" aria-label="Journal d’installation">
          {logs.map((line, i) => <div key={i}>{line}</div>)}
          {installing && <div className="animate-pulse">{following ? '…' : 'Installation en cours sur le serveur…'}</div>}
        </div>
      )}
    </Section>
  );
}
